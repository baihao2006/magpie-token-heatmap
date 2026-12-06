import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createScheduler } from "../src/scheduler.mjs";
import { startServiceServer } from "../src/server.mjs";

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("scheduler deduplicates unchanged data hashes and allows force bypass", async () => {
  const dir = makeTempDir("magpie-hm-sched-");
  let publishCount = 0;
  let tokens = 1000;
  let clockMs = Date.parse("2026-12-07T02:00:00Z");

  const scheduler = createScheduler({
    magpieConfigDir: dir,
    stateDir: path.join(dir, "token-heatmap"),
    now: () => new Date(clockMs),
    collectUsage: async (add) => {
      add({ time: "2026-12-07T01:00:00Z", input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
      return { sourceMode: "magpie-cli", totalRows: 1, skippedRows: 0, acceptedRows: 1, cliError: null };
    },
    publishBundle: async (_cfg, files) => {
      publishCount++;
      return {
        commitSha: `sha_${publishCount}abcdef`,
        branchCreated: publishCount === 1,
        mode: "orphan",
        authSource: "secret",
        files: [...files.keys()],
      };
    },
  });

  try {
    scheduler.updateConfig({ repo: "alice/alice", branch: "magpie-heatmap" });

    const r1 = await scheduler.sync({ reason: "test-1", force: false });
    assert.equal(r1.ok, true);
    assert.equal(r1.status, "synced");
    assert.equal(publishCount, 1);

    // Advance wall-clock time without changing tokens -> deduped
    clockMs += 30 * 60_000;
    const r2 = await scheduler.sync({ reason: "test-2", force: false });
    assert.equal(r2.ok, true);
    assert.equal(r2.skipped, true);
    assert.equal(r2.status, "unchanged");
    assert.equal(publishCount, 1);

    // Force push bypasses hash dedup
    const r3 = await scheduler.sync({ reason: "test-3", force: true });
    assert.equal(r3.ok, true);
    assert.equal(r3.status, "synced");
    assert.equal(publishCount, 2);

    // New tokens trigger real push
    tokens = 2500;
    const r4 = await scheduler.sync({ reason: "test-4", force: false });
    assert.equal(r4.ok, true);
    assert.equal(r4.status, "synced");
    assert.equal(publishCount, 3);
  } finally {
    scheduler.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("scheduler blocks degraded jsonl-fallback publish unless explicitly allowed", async () => {
  const dir = makeTempDir("magpie-hm-fb-");
  let publishCount = 0;

  const scheduler = createScheduler({
    magpieConfigDir: dir,
    stateDir: path.join(dir, "token-heatmap"),
    collectUsage: async (add) => {
      add({ time: "2026-12-07T01:00:00Z", input: 500, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
      return {
        sourceMode: "jsonl-fallback",
        totalRows: 1,
        skippedRows: 0,
        acceptedRows: 1,
        cliError: "spawn ENOENT",
      };
    },
    publishBundle: async (_cfg, files) => {
      publishCount++;
      return {
        commitSha: "fb_sha_1234567",
        branchCreated: false,
        mode: "orphan",
        authSource: "env",
        files: [...files.keys()],
      };
    },
  });

  try {
    scheduler.updateConfig({ repo: "alice/alice", branch: "magpie-heatmap", allowFallbackPublish: false });

    const blocked = await scheduler.sync({ reason: "auto", force: false });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, "degraded-skipped");
    assert.equal(publishCount, 0);

    // Local SVG preview files were still written
    assert.ok(fs.existsSync(path.join(dir, "token-heatmap", "out", "heatmap-dark.svg")));

    const allowed = await scheduler.sync({ reason: "manual", force: true, allowFallback: true });
    assert.equal(allowed.ok, true);
    assert.equal(allowed.status, "synced");
    assert.equal(publishCount, 1);
  } finally {
    scheduler.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("scheduler enforces single-flight sync lock without dropping concurrent requests", async () => {
  const dir = makeTempDir("magpie-hm-lock-");
  let releaseFirst;
  const firstGate = new Promise((r) => {
    releaseFirst = r;
  });
  let collectCalls = 0;

  const scheduler = createScheduler({
    magpieConfigDir: dir,
    stateDir: path.join(dir, "token-heatmap"),
    collectUsage: async (add) => {
      collectCalls++;
      if (collectCalls === 1) await firstGate;
      add({ time: "2026-12-07T01:00:00Z", input: 100 * collectCalls, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
      return { sourceMode: "magpie-cli", totalRows: 1, skippedRows: 0, acceptedRows: 1, cliError: null };
    },
    publishBundle: async (_cfg, files) => ({
      commitSha: `lock_sha_${collectCalls}`,
      branchCreated: false,
      mode: "orphan",
      authSource: "secret",
      files: [...files.keys()],
    }),
  });

  try {
    scheduler.updateConfig({ repo: "alice/alice", branch: "magpie-heatmap", minIntervalMinutes: 15 });
    const p1 = scheduler.sync({ reason: "first", force: true });
    const p2 = scheduler.sync({ reason: "second", force: false });
    assert.equal(p1, p2);
    releaseFirst();
    await p1;
    assert.equal(collectCalls, 1);
    // Second activity was queued respectfully onto the cooldown timer
    assert.ok(scheduler.getScheduledForMs() > 0);
  } finally {
    scheduler.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("server enforces CSRF on POST, accepts opaque Origin: null with text/plain JSON, masks PAT, serves SVG", async () => {
  const dir = makeTempDir("magpie-hm-srv-");
  const scheduler = createScheduler({
    magpieConfigDir: dir,
    stateDir: path.join(dir, "token-heatmap"),
    collectUsage: async (add) => {
      add({ time: "2026-12-07T01:00:00Z", input: 12345, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
      return { sourceMode: "magpie-cli", totalRows: 1, skippedRows: 0, acceptedRows: 1, cliError: null };
    },
    ghTokenFn: async () => "",
    env: {},
  });

  const srv = await startServiceServer(scheduler, { port: 0, retries: 0 });
  const base = `http://127.0.0.1:${srv.port}`;

  try {
    // GET / embeds CSRF meta and omits ACAO header
    const pageRes = await fetch(`${base}/`);
    assert.equal(pageRes.status, 200);
    assert.equal(pageRes.headers.get("access-control-allow-origin"), null);
    assert.ok(pageRes.headers.get("content-security-policy")?.includes("connect-src 'self'"));
    const html = await pageRes.text();
    const m = html.match(/name="hm-csrf" content="([^"]+)"/);
    assert.ok(m && m[1].length > 10);
    const csrf = m[1];

    // POST without CSRF -> 403
    const badPost = await fetch(`${base}/api/config`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ repo: "evil/repo" }),
    });
    assert.equal(badPost.status, 403);

    // POST with evil Origin -> 403
    const evilOrigin = await fetch(`${base}/api/config`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8", Origin: "https://evil.example" },
      body: JSON.stringify({ _csrf: csrf, repo: "evil/repo" }),
    });
    assert.equal(evilOrigin.status, 403);

    // Valid POST from sandboxed opaque Origin: null with text/plain simple request
    const okPost = await fetch(`${base}/api/config`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8", Origin: "null" },
      body: JSON.stringify({ _csrf: csrf, repo: "alice/alice", preset: "magpie" }),
    });
    assert.equal(okPost.status, 200);
    assert.equal(okPost.headers.get("access-control-allow-origin"), "null");
    const cfgData = await okPost.json();
    assert.equal(cfgData.config.repo, "alice/alice");
    assert.equal(cfgData.config.preset, "magpie");

    // Saving token never echoes raw token back
    const tokSecret = "github_pat_super_secret_token_9876";
    const tokRes = await fetch(`${base}/api/token`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8", Origin: "null" },
      body: JSON.stringify({ _csrf: csrf, action: "set", token: tokSecret }),
    });
    assert.equal(tokRes.status, 200);
    const tokText = await tokRes.text();
    assert.ok(!tokText.includes(tokSecret));
    assert.ok(tokText.includes("9876"));

    const stRes = await fetch(`${base}/api/status`);
    const stText = await stRes.text();
    assert.ok(!stText.includes(tokSecret));

    // Preview SVG endpoint returns valid image/svg+xml
    const svgRes = await fetch(`${base}/api/preview?theme=dark&preset=bento&metric=tokens`);
    assert.equal(svgRes.status, 200);
    assert.ok(svgRes.headers.get("content-type")?.includes("image/svg+xml"));
    const svg = await svgRes.text();
    assert.ok(svg.startsWith("<svg "));
    assert.ok(svg.includes("12.3K"));
  } finally {
    scheduler.stop();
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
