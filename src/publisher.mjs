import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  maskToken,
  normalizeDir,
  readSavedToken,
  redactSecrets,
  validateConfigForPublish,
} from "./config.mjs";
import { KNOWN_SVG_FILES } from "./renderer.mjs";

const GH_API_BASE = "https://api.github.com";
const REQUEST_TIMEOUT_MS = 20_000;
const GH_TOKEN_CACHE_TTL_MS = 10 * 60_000;

let cachedGhToken = { value: "", expiresAt: 0 };

export function resetGhTokenCache() {
  cachedGhToken = { value: "", expiresAt: 0 };
}

function isFileSafe(p) {
  if (!p) return false;
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * Locate the GitHub CLI binary even when GUI desktop apps launch with a minimal PATH.
 */
export function findGhBinary(env = process.env) {
  const isWin = process.platform === "win32";
  const pathEnv = env.PATH || env.Path || "";
  const names = isWin ? ["gh.exe", "gh.cmd", "gh"] : ["gh"];

  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const full = path.join(dir, name);
      if (isFileSafe(full)) return full;
    }
  }

  const home = os.homedir();
  const common = isWin
    ? [
        path.join(env.ProgramFiles || "C:\\Program Files", "GitHub CLI", "gh.exe"),
        path.join(env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "GitHub CLI", "gh.exe"),
        path.join(env.LOCALAPPDATA || "", "Programs", "GitHub CLI", "gh.exe"),
        path.join(home, "scoop", "shims", "gh.exe"),
        "C:\\ProgramData\\chocolatey\\bin\\gh.exe",
      ]
    : process.platform === "darwin"
      ? [
          "/opt/homebrew/bin/gh",
          "/usr/local/bin/gh",
          "/usr/bin/gh",
          path.join(home, ".local", "bin", "gh"),
        ]
      : [
          "/usr/bin/gh",
          "/usr/local/bin/gh",
          "/home/linuxbrew/.linuxbrew/bin/gh",
          path.join(home, ".local", "bin", "gh"),
        ];

  for (const full of common) {
    if (isFileSafe(full)) return full;
  }
  return "gh";
}

export function runGhAuthToken(timeoutMs = 8_000) {
  const bin = findGhBinary();
  return new Promise((resolve) => {
    execFile(
      bin,
      ["auth", "token"],
      { timeout: timeoutMs, windowsHide: true, encoding: "utf8" },
      (err, stdout) => {
        if (err || !stdout) {
          resolve("");
          return;
        }
        resolve(stdout.trim().split(/\r?\n/)[0].trim());
      }
    );
  });
}

/**
 * Resolve GitHub auth token with priority:
 * 1. Saved PAT in secret.json
 * 2. Environment variable GITHUB_TOKEN / GH_TOKEN
 * 3. `gh auth token` subprocess (cached 10 minutes)
 */
export async function resolveAuthToken(paths, opts = {}) {
  const saved = paths ? readSavedToken(paths) : "";
  if (saved) {
    return { token: saved, source: "secret", hint: maskToken(saved) };
  }

  const env = opts.env || process.env;
  const envToken = (env.GITHUB_TOKEN || env.GH_TOKEN || "").trim();
  if (envToken) {
    return { token: envToken, source: "env", hint: maskToken(envToken) };
  }

  const now = Date.now();
  if (!opts.skipCache && cachedGhToken.value && cachedGhToken.expiresAt > now) {
    return { token: cachedGhToken.value, source: "gh", hint: maskToken(cachedGhToken.value) };
  }

  const ghFn = opts.ghTokenFn || runGhAuthToken;
  const ghTok = await ghFn();
  if (ghTok) {
    cachedGhToken = { value: ghTok, expiresAt: now + GH_TOKEN_CACHE_TTL_MS };
    return { token: ghTok, source: "gh", hint: maskToken(ghTok) };
  }

  return { token: "", source: "none", hint: "" };
}

export async function getAuthStatus(paths, opts = {}) {
  const info = await resolveAuthToken(paths, opts);
  return {
    configured: Boolean(info.token),
    source: info.source,
    hint: info.hint,
  };
}

class GitHubApiError extends Error {
  constructor(status, message, body = "") {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.body = body;
  }
}

function encodeRefPath(branch) {
  return branch.split("/").map(encodeURIComponent).join("/");
}

async function ghRequest(fetchImpl, token, apiBase, method, urlPath, body) {
  const url = `${apiBase}${urlPath}`;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "magpie-token-heatmap/1.0.0",
  };
  const init = {
    method,
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json; charset=utf-8";
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetchImpl(url, init);
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : String(err), [token]);
    throw new GitHubApiError(0, `GitHub API network error (${method} ${urlPath}): ${msg}`);
  }

  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const rawDetail = (json && json.message) || text.slice(0, 300) || res.statusText;
    const safeDetail = redactSecrets(rawDetail, [token]);
    throw new GitHubApiError(
      res.status,
      `GitHub API ${res.status} on ${method} ${urlPath}: ${safeDetail}`,
      redactSecrets(text.slice(0, 500), [token])
    );
  }

  return json;
}

async function createBlobs(fetchImpl, token, apiBase, repo, files) {
  const entries = [];
  for (const [filePath, content] of files.entries()) {
    const blob = await ghRequest(fetchImpl, token, apiBase, "POST", `/repos/${repo}/git/blobs`, {
      content: Buffer.from(content, "utf8").toString("base64"),
      encoding: "base64",
    });
    entries.push({
      path: filePath,
      mode: "100644",
      type: "blob",
      sha: blob.sha,
    });
  }
  return entries;
}

async function upsertBranchRef(fetchImpl, token, apiBase, repo, branch, commitSha, force) {
  const refPath = encodeRefPath(branch);
  try {
    await ghRequest(
      fetchImpl,
      token,
      apiBase,
      "PATCH",
      `/repos/${repo}/git/refs/heads/${refPath}`,
      { sha: commitSha, force: Boolean(force) }
    );
    return { created: false };
  } catch (err) {
    if (err instanceof GitHubApiError && (err.status === 404 || err.status === 422)) {
      // Check if ref didn't exist yet -> create it
      try {
        await ghRequest(fetchImpl, token, apiBase, "POST", `/repos/${repo}/git/refs`, {
          ref: `refs/heads/${branch}`,
          sha: commitSha,
        });
        return { created: true };
      } catch (createErr) {
        // Surface the original non-fast-forward 422 if ref already existed
        if (createErr instanceof GitHubApiError && createErr.status === 422) {
          throw err;
        }
        throw createErr;
      }
    }
    throw err;
  }
}

async function publishOnce(fetchImpl, token, apiBase, cfg, files, commitMessage) {
  const repo = cfg.repo;
  const branch = cfg.branch;
  const dir = normalizeDir(cfg.dir);
  const prefix = dir ? `${dir}/` : "";

  if (cfg.forceOrphan) {
    // Dedicated orphan branch: single commit, clean tree, zero history bloat
    const treeEntries = await createBlobs(fetchImpl, token, apiBase, repo, files);
    const tree = await ghRequest(fetchImpl, token, apiBase, "POST", `/repos/${repo}/git/trees`, {
      tree: treeEntries,
    });
    const commit = await ghRequest(
      fetchImpl,
      token,
      apiBase,
      "POST",
      `/repos/${repo}/git/commits`,
      {
        message: commitMessage,
        tree: tree.sha,
        parents: [],
      }
    );
    const refRes = await upsertBranchRef(fetchImpl, token, apiBase, repo, branch, commit.sha, true);
    return {
      commitSha: commit.sha,
      treeSha: tree.sha,
      branchCreated: refRes.created,
      mode: "orphan",
      files: [...files.keys()],
    };
  }

  // Shared / preserve-history mode: fetch current head + tree and update only plugin-owned paths
  const refPath = encodeRefPath(branch);
  let headSha = null;
  let headTreeSha = null;
  try {
    const ref = await ghRequest(
      fetchImpl,
      token,
      apiBase,
      "GET",
      `/repos/${repo}/git/ref/heads/${refPath}`
    );
    headSha = ref?.object?.sha || null;
    if (headSha) {
      const headCommit = await ghRequest(
        fetchImpl,
        token,
        apiBase,
        "GET",
        `/repos/${repo}/git/commits/${headSha}`
      );
      headTreeSha = headCommit?.tree?.sha || null;
    }
  } catch (err) {
    if (!(err instanceof GitHubApiError && err.status === 404)) {
      throw err;
    }
  }

  const treeEntries = await createBlobs(fetchImpl, token, apiBase, repo, files);

  if (headTreeSha) {
    // Only prune stale *known* plugin-owned heatmap-*.svg files inside prefix
    const knownOwned = new Set(KNOWN_SVG_FILES.map((name) => `${prefix}${name}`));
    try {
      const existingTree = await ghRequest(
        fetchImpl,
        token,
        apiBase,
        "GET",
        `/repos/${repo}/git/trees/${headTreeSha}?recursive=1`
      );
      const list = Array.isArray(existingTree?.tree) ? existingTree.tree : [];
      for (const item of list) {
        if (item.type === "blob" && knownOwned.has(item.path) && !files.has(item.path)) {
          treeEntries.push({
            path: item.path,
            mode: "100644",
            type: "blob",
            sha: null,
          });
        }
      }
    } catch {
      // Non-fatal: skip pruning if recursive tree listing fails on huge repo
    }
  }

  const treePayload = headTreeSha
    ? { base_tree: headTreeSha, tree: treeEntries }
    : { tree: treeEntries };
  const tree = await ghRequest(
    fetchImpl,
    token,
    apiBase,
    "POST",
    `/repos/${repo}/git/trees`,
    treePayload
  );
  const commit = await ghRequest(
    fetchImpl,
    token,
    apiBase,
    "POST",
    `/repos/${repo}/git/commits`,
    {
      message: commitMessage,
      tree: tree.sha,
      parents: headSha ? [headSha] : [],
    }
  );
  const refRes = await upsertBranchRef(fetchImpl, token, apiBase, repo, branch, commit.sha, false);
  return {
    commitSha: commit.sha,
    treeSha: tree.sha,
    branchCreated: refRes.created,
    mode: "incremental",
    files: [...files.keys()],
  };
}

/**
 * Bootstrap a brand-new empty GitHub repository (which rejects /git/blobs with 409)
 * by creating the first file via the Contents API.
 */
async function bootstrapEmptyRepo(fetchImpl, token, apiBase, cfg, files) {
  const first = files.entries().next().value;
  if (!first) return;
  const [filePath, content] = first;
  const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
  await ghRequest(
    fetchImpl,
    token,
    apiBase,
    "PUT",
    `/repos/${cfg.repo}/contents/${encodedPath}`,
    {
      message: "chore: initialize magpie heatmap branch",
      content: Buffer.from(content, "utf8").toString("base64"),
      branch: cfg.branch,
    }
  );
}

/**
 * Publish rendered files map (`Map<relativePath, utf8Content>`) atomically to GitHub.
 */
export async function publishBundle(cfg, files, paths, opts = {}) {
  const configErrors = validateConfigForPublish(cfg);
  if (configErrors.length > 0) {
    throw new Error(configErrors.join(" "));
  }
  if (!(files instanceof Map) || files.size === 0) {
    throw new Error("No files to publish.");
  }

  const fetchImpl = opts.fetch || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch() is unavailable in this runtime (Node.js 18+ or Bun required).");
  }
  const apiBase = (opts.apiBase || GH_API_BASE).replace(/\/+$/, "");
  const commitMessage = opts.commitMessage || "chore: update magpie usage heatmap";

  let auth = opts.token
    ? { token: opts.token, source: "explicit", hint: maskToken(opts.token) }
    : await resolveAuthToken(paths, opts);

  if (!auth.token) {
    throw new Error(
      "No GitHub token available. Save a Fine-grained PAT (Contents: Write) in the plugin UI, set GITHUB_TOKEN, or sign in with `gh auth login`."
    );
  }

  const attempt = async (tok) => {
    try {
      return await publishOnce(fetchImpl, tok, apiBase, cfg, files, commitMessage);
    } catch (err) {
      if (err instanceof GitHubApiError && err.status === 409 && /empty/i.test(err.message + err.body)) {
        await bootstrapEmptyRepo(fetchImpl, tok, apiBase, cfg, files);
        return await publishOnce(fetchImpl, tok, apiBase, cfg, files, commitMessage);
      }
      throw err;
    }
  };

  try {
    const result = await attempt(auth.token);
    return { ...result, authSource: auth.source };
  } catch (err) {
    // If cached `gh auth token` expired (401), refresh once and retry
    if (err instanceof GitHubApiError && err.status === 401 && auth.source === "gh" && !opts.token) {
      resetGhTokenCache();
      auth = await resolveAuthToken(paths, { ...opts, skipCache: true });
      if (auth.token) {
        const result = await attempt(auth.token);
        return { ...result, authSource: auth.source };
      }
    }
    throw err;
  }
}
