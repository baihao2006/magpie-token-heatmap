import fs from "node:fs";
import path from "node:path";
import { computeDataHash, createDayAccumulator } from "./aggregator.mjs";
import { collectUsage, findMagpieBinary } from "./collector.mjs";
import {
  appendLog,
  atomicWriteFileSync,
  buildMarkdownSnippet,
  getStorePaths,
  loadConfig,
  loadState,
  redactSecrets,
  saveConfig,
  saveState,
  validateConfigForPublish,
} from "./config.mjs";
import { getAuthStatus, publishBundle } from "./publisher.mjs";
import { renderArtifactBundle, renderHeatmapSvg, svgFilename } from "./renderer.mjs";

const GLOBAL_KEY = "__magpieTokenHeatmapRuntime";
const PREVIEW_CACHE_TTL_MS = 15_000;

export function createScheduler(opts = {}) {
  const collectFn = opts.collectUsage || collectUsage;
  const publishFn = opts.publishBundle || publishBundle;
  const nowFn = opts.now || (() => new Date());
  const hostOptions = opts.hostOptions || null;

  const resolvePaths = (explicitBin = "") => {
    const bin = opts.magpieConfigDir ? "" : findMagpieBinary(explicitBin);
    return getStorePaths({
      magpieConfigDir: opts.magpieConfigDir,
      stateDir: opts.stateDir,
      magpieBin: bin || undefined,
    });
  };

  let paths = resolvePaths(hostOptions?.magpieBin || "");
  let config = loadConfig(paths, hostOptions);
  if (config.magpieBin && !opts.magpieConfigDir) {
    paths = resolvePaths(config.magpieBin);
  }
  let state = loadState(paths);

  let runningPromise = null;
  let pendingAfterCurrent = false;
  let debounceTimer = null;
  let cooldownTimer = null;
  let startupTimer = null;
  let fallbackTimer = null;
  let scheduledForMs = 0;
  let started = false;
  let serverInfo = { port: null, requestedPort: config.port, fallback: false };
  let previewCache = { heatmap: null, meta: null, key: "", expiresAt: 0 };

  const persistState = () => {
    state = saveState(paths, state);
  };

  const clearScheduledTimers = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (cooldownTimer) {
      clearTimeout(cooldownTimer);
      cooldownTimer = null;
    }
    scheduledForMs = 0;
  };

  const restartFallbackTimer = () => {
    if (fallbackTimer) {
      clearInterval(fallbackTimer);
      fallbackTimer = null;
    }
    if (!started || !config.enabled) return;
    const ms = Math.max(5, config.fallbackIntervalMinutes) * 60_000;
    fallbackTimer = setInterval(() => {
      if (!config.enabled || !config.repo) return;
      void sync({ reason: "fallback-timer", force: false });
    }, ms);
    fallbackTimer.unref?.();
  };

  const collectAndAggregate = async (overrideCfg = null, options = {}) => {
    const cfg = overrideCfg || config;
    const now = nowFn();
    const cacheKey = `${cfg.weeks}|${cfg.includeCache}|${cfg.timezone}|${cfg.magpieBin}`;
    if (
      options.useCache &&
      previewCache.heatmap &&
      previewCache.key === cacheKey &&
      now.getTime() < previewCache.expiresAt
    ) {
      return { heatmap: previewCache.heatmap, meta: previewCache.meta, cached: true };
    }

    const acc = createDayAccumulator({
      weeks: cfg.weeks,
      includeCache: cfg.includeCache,
      timezone: cfg.timezone,
      now,
    });

    const meta = await collectFn(acc.add, {
      magpieBin: cfg.magpieBin,
      magpieConfigDir: paths.magpieConfigDir,
      usageJsonlPath: paths.usageJsonlPath,
      onReset: acc.reset,
    });
    const heatmap = acc.finalize();

    previewCache = {
      heatmap,
      meta,
      key: cacheKey,
      expiresAt: now.getTime() + PREVIEW_CACHE_TTL_MS,
    };

    return { heatmap, meta, cached: false };
  };

  const writeLocalArtifacts = (bundle, outDir = paths.outDir) => {
    fs.mkdirSync(outDir, { recursive: true });
    const written = [];
    for (const [relPath, content] of bundle.entries()) {
      const dest = path.join(outDir, ...relPath.split("/"));
      atomicWriteFileSync(dest, content);
      written.push(dest);
    }
    return written;
  };

  const renderLocal = async (options = {}) => {
    const cfg = options.config || config;
    const { heatmap, meta } = await collectAndAggregate(cfg, { useCache: false });
    const bundle = renderArtifactBundle(heatmap, cfg);
    const outDir = options.outDir || paths.outDir;
    const written = options.writeFiles === false ? [] : writeLocalArtifacts(bundle, outDir);
    const dataHash = computeDataHash(heatmap, cfg);
    return { heatmap, meta, bundle, written, dataHash };
  };

  const renderPreviewSvg = async (params = {}) => {
    const theme = params.theme === "light" ? "light" : "dark";
    const metric =
      params.metric === "calls" || params.metric === "cost" ? params.metric : "tokens";
    const preset = params.preset === "magpie" || params.preset === "bento" ? params.preset : config.preset;
    const lang = params.lang === "en" || params.lang === "zh" ? params.lang : config.lang;
    const showSummary =
      params.showSummary !== undefined ? Boolean(params.showSummary) : config.showSummary;
    const showUpdated =
      params.showUpdated !== undefined ? Boolean(params.showUpdated) : config.showUpdated;
    const showLegend =
      params.showLegend !== undefined ? Boolean(params.showLegend) : config.showLegend;

    const { heatmap, meta } = await collectAndAggregate(config, {
      useCache: !params.refresh,
    });
    const svg = renderHeatmapSvg(heatmap, {
      preset,
      theme,
      lang,
      metric,
      title: config.metrics.length === 1 ? config.title : "",
      subtitle: config.metrics.length === 1 ? config.subtitle : "",
      showSummary,
      showUpdated,
      showLegend,
    });
    return { svg, heatmap, meta, filename: svgFilename(metric, theme) };
  };

  const runSyncInternal = async (syncOpts = {}) => {
    const reason = syncOpts.reason || "manual";
    const force = Boolean(syncOpts.force);
    const allowFallback = Boolean(syncOpts.allowFallback || config.allowFallbackPublish);
    const now = nowFn();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();

    state = loadState(paths);
    const configErrors = validateConfigForPublish(config);
    if (configErrors.length > 0) {
      const msg = configErrors.join(" ");
      state.lastAttemptAt = nowIso;
      state.lastAttemptMs = nowMs;
      state.lastStatus = config.repo ? "error" : "unconfigured";
      state.lastError = msg;
      if (force || config.repo) {
        appendLog(state, config.repo ? "error" : "warn", `[${reason}] ${msg}`);
      }
      persistState();
      return { ok: false, skipped: !config.repo, status: state.lastStatus, error: msg };
    }

    state.lastAttemptAt = nowIso;
    state.lastAttemptMs = nowMs;
    state.lastStatus = "syncing";
    state.lastError = null;
    persistState();

    try {
      const { heatmap, meta } = await collectAndAggregate(config, { useCache: false });
      const dataHash = computeDataHash(heatmap, config);
      const tokenStats = heatmap.statsByMetric.tokens;
      state.lastSourceMode = meta.sourceMode;
      state.lastSummary = {
        from: heatmap.from,
        to: heatmap.to,
        totalTokens: tokenStats.total,
        totalCalls: heatmap.statsByMetric.calls.total,
        activeDays: tokenStats.activeDays,
        peakTokens: tokenStats.peakValue,
        peakDate: tokenStats.peakDate,
        currentStreak: tokenStats.currentStreak,
        longestStreak: tokenStats.longestStreak,
        acceptedRows: meta.acceptedRows,
        skippedRows: meta.skippedRows,
      };

      // Always write fresh local preview bundle
      const bundle = renderArtifactBundle(heatmap, config);
      writeLocalArtifacts(bundle, paths.outDir);

      // Degraded publish gate: never auto-overwrite a live heatmap with gateway-only jsonl-fallback
      if (meta.sourceMode === "jsonl-fallback" && !allowFallback) {
        const msg = `Aborted publish on degraded jsonl-fallback (CLI error: ${meta.cliError || "unavailable"}). Enable allowFallbackPublish or pass --allow-fallback to override.`;
        state.lastStatus = "degraded-skipped";
        state.lastError = msg;
        appendLog(state, "warn", `[${reason}] ${msg}`);
        persistState();
        return {
          ok: false,
          skipped: true,
          status: "degraded-skipped",
          sourceMode: meta.sourceMode,
          error: msg,
        };
      }

      // Hash dedup check (bypassed when force === true so manual Sync Now / settings test always pushes)
      if (!force && state.lastDataHash && state.lastDataHash === dataHash) {
        state.lastStatus = "unchanged";
        state.lastError = null;
        appendLog(state, "info", `[${reason}] No usage or style change detected; skipped push.`);
        persistState();
        return {
          ok: true,
          skipped: true,
          status: "unchanged",
          dataHash,
          sourceMode: meta.sourceMode,
          summary: state.lastSummary,
        };
      }

      const pubRes = await publishFn(config, bundle, paths, {
        token: syncOpts.token,
        commitMessage: syncOpts.commitMessage,
      });

      state.lastSyncAt = nowFn().toISOString();
      state.lastCommitSha = pubRes.commitSha;
      state.lastDataHash = dataHash;
      state.lastStatus = "synced";
      state.lastError = null;
      state.lastFiles = pubRes.files;
      appendLog(
        state,
        "info",
        `[${reason}] Synced ${pubRes.files.length} file(s) to ${config.repo}@${config.branch} (${pubRes.commitSha.slice(0, 7)}, ${pubRes.mode}, ${meta.sourceMode}).`
      );
      persistState();

      return {
        ok: true,
        skipped: false,
        status: "synced",
        commitSha: pubRes.commitSha,
        branchCreated: pubRes.branchCreated,
        mode: pubRes.mode,
        authSource: pubRes.authSource,
        sourceMode: meta.sourceMode,
        dataHash,
        files: pubRes.files,
        summary: state.lastSummary,
      };
    } catch (err) {
      const msg = redactSecrets(err instanceof Error ? err.message : String(err));
      state.lastStatus = "error";
      state.lastError = msg;
      appendLog(state, "error", `[${reason}] ${msg}`);
      persistState();
      return { ok: false, skipped: false, status: "error", error: msg };
    }
  };

  const sync = (syncOpts = {}) => {
    if (runningPromise) {
      pendingAfterCurrent = true;
      return runningPromise;
    }
    const p = (async () => {
      try {
        return await runSyncInternal(syncOpts);
      } finally {
        runningPromise = null;
        if (pendingAfterCurrent) {
          pendingAfterCurrent = false;
          // Schedule follow-up respectfully through cooldown
          scheduleRespectingCooldown("queued-activity");
        }
      }
    })();
    runningPromise = p;
    return p;
  };

  const scheduleRespectingCooldown = (reason) => {
    if (!config.enabled || !config.repo) return;
    const nowMs = nowFn().getTime();
    const minMs = Math.max(1, config.minIntervalMinutes) * 60_000;
    const lastMs = state.lastAttemptMs || 0;
    const remaining = lastMs > 0 ? minMs - (nowMs - lastMs) : 0;

    if (remaining <= 0) {
      scheduledForMs = 0;
      void sync({ reason, force: false });
      return;
    }
    if (cooldownTimer) return; // already scheduled at the cooldown boundary
    scheduledForMs = nowMs + remaining;
    cooldownTimer = setTimeout(() => {
      cooldownTimer = null;
      scheduledForMs = 0;
      void sync({ reason, force: false });
    }, remaining);
    cooldownTimer.unref?.();
  };

  /**
   * Non-blocking notification called synchronously from `onResponse` hook.
   */
  const notifyActivity = () => {
    if (!config.enabled || !config.repo) return false;
    const debounceMs = Math.max(5, config.debounceSeconds) * 1000;
    if (debounceTimer) clearTimeout(debounceTimer);
    const targetMs = nowFn().getTime() + debounceMs;
    if (!cooldownTimer || targetMs < scheduledForMs) {
      scheduledForMs = targetMs;
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      scheduleRespectingCooldown("hook-activity");
    }, debounceMs);
    debounceTimer.unref?.();
    return true;
  };

  const start = (startOpts = {}) => {
    if (started) return;
    started = true;
    restartFallbackTimer();

    const startupDelayMs =
      typeof startOpts.startupDelayMs === "number" ? startOpts.startupDelayMs : 5_000;
    if (config.enabled && config.syncOnStart && config.repo && startupDelayMs >= 0) {
      startupTimer = setTimeout(() => {
        startupTimer = null;
        void sync({ reason: "startup", force: false });
      }, startupDelayMs);
      startupTimer.unref?.();
    }
  };

  const stop = () => {
    started = false;
    clearScheduledTimers();
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    if (fallbackTimer) {
      clearInterval(fallbackTimer);
      fallbackTimer = null;
    }
  };

  const getConfig = () => ({ ...config, metrics: [...config.metrics] });

  const updateConfig = (patch) => {
    const prevBin = config.magpieBin;
    config = saveConfig(paths, { ...config, ...patch });
    if (config.magpieBin !== prevBin && !opts.magpieConfigDir) {
      paths = resolvePaths(config.magpieBin);
      state = loadState(paths);
    }
    // Invalidate preview cache when data-affecting options change
    previewCache.expiresAt = 0;
    restartFallbackTimer();
    return getConfig();
  };

  const setServerInfo = (info) => {
    serverInfo = { ...serverInfo, ...info };
  };

  const getStatus = async () => {
    state = loadState(paths);
    const auth = await getAuthStatus(paths, opts);
    const snippets = {};
    for (const m of config.metrics) {
      snippets[m] = buildMarkdownSnippet(config, m);
    }
    return {
      running: Boolean(runningPromise),
      scheduledAt: scheduledForMs > 0 ? new Date(scheduledForMs).toISOString() : null,
      auth,
      server: serverInfo,
      configDir: paths.magpieConfigDir,
      stateDir: paths.stateDir,
      outDir: paths.outDir,
      snippets,
      state,
      config: getConfig(),
    };
  };

  return {
    paths: () => paths,
    getConfig,
    updateConfig,
    getStatus,
    setServerInfo,
    notifyActivity,
    sync,
    renderLocal,
    renderPreviewSvg,
    start,
    stop,
    isRunning: () => Boolean(runningPromise),
    getScheduledForMs: () => scheduledForMs,
  };
}

export function getSharedRuntime(hostOptions = null) {
  let rt = globalThis[GLOBAL_KEY];
  if (!rt) {
    const scheduler = createScheduler({ hostOptions });
    rt = { scheduler, server: null };
    globalThis[GLOBAL_KEY] = rt;
  } else if (hostOptions && typeof hostOptions === "object") {
    // Merge any updated non-port host options from Magpie load call without overwriting saved port
    const { port: _ephemeralPort, ...nonPort } = hostOptions;
    if (Object.keys(nonPort).length > 0) {
      const loaded = loadConfig(rt.scheduler.paths(), nonPort);
      rt.scheduler.updateConfig(loaded);
    }
  }
  return rt;
}

export function resetSharedRuntime() {
  const rt = globalThis[GLOBAL_KEY];
  if (rt) {
    rt.scheduler?.stop?.();
    rt.server?.close?.();
    delete globalThis[GLOBAL_KEY];
  }
}
