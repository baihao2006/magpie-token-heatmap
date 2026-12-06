(() => {
  const qs = new URLSearchParams(location.search);
  const csrf = document.querySelector('meta[name="hm-csrf"]')?.content || "";
  const PROTECTED = new Set(["main", "master", "output"]);

  let uiLang = qs.get("lang")?.toLowerCase().startsWith("en") ? "en" : "zh";
  let uiDark = qs.get("dark") !== "0";
  let previewTheme = "both";
  let previewMetric = "tokens";
  let currentStatus = null;
  let toastTimer = null;

  const TEXT = {
    zh: {
      appTitle: "Token 热力图",
      refresh: "刷新",
      sync: "同步",
      syncing: "同步中…",
      viewBoth: "双色",
      viewDark: "暗",
      viewLight: "亮",
      metricCalls: "请求",
      metricCost: "费用",
      settingsTitle: "设置",
      save: "保存",
      clear: "清除",
      copy: "复制",
      copied: "已复制",
      copyFailed: "复制失败",
      lblRepo: "仓库",
      lblBranch: "分支",
      lblPreset: "预设",
      lblLang: "语言",
      lblEnabled: "自动同步",
      lblSummary: "摘要",
      lblUpdated: "更新时间",
      lblLegend: "图例",
      advanced: "高级",
      lblDir: "目录",
      lblWeeks: "周数",
      lblTz: "时区",
      lblTitle: "标题",
      lblSubtitle: "副标题",
      lblDebounce: "防抖 (s)",
      lblMinInt: "冷却 (m)",
      lblFallbackInt: "轮询 (m)",
      lblBin: "CLI 路径",
      lblMetrics: "导出",
      lblCache: "含缓存",
      lblForceOrphan: "孤儿分支",
      lblWriteReadme: "分支 README",
      lblSyncStart: "启动同步",
      lblFallback: "允许降级",
      logs: "日志",
      noLogs: "无记录",
      authNone: "未配置",
      branchWarn: (b) => `已拦截保护分支 "${b}" 的孤儿强推`,
      saved: "已保存",
      cleared: "已清除",
      syncOk: (sha) => `已同步 ${sha.slice(0, 7)}`,
      syncSkip: "无变化",
      stSyncing: "同步中…",
      stUnconf: "未配置",
      stErr: "同步失败",
      stDegraded: "已拦截降级",
    },
    en: {
      appTitle: "Token Heatmap",
      refresh: "Refresh",
      sync: "Sync",
      syncing: "Syncing…",
      viewBoth: "Both",
      viewDark: "Dark",
      viewLight: "Light",
      metricCalls: "Calls",
      metricCost: "Cost",
      settingsTitle: "Settings",
      save: "Save",
      clear: "Clear",
      copy: "Copy",
      copied: "Copied",
      copyFailed: "Copy failed",
      lblRepo: "Repo",
      lblBranch: "Branch",
      lblPreset: "Preset",
      lblLang: "Lang",
      lblEnabled: "Auto sync",
      lblSummary: "Summary",
      lblUpdated: "Updated time",
      lblLegend: "Legend",
      advanced: "Advanced",
      lblDir: "Directory",
      lblWeeks: "Weeks",
      lblTz: "Timezone",
      lblTitle: "Title",
      lblSubtitle: "Subtitle",
      lblDebounce: "Debounce (s)",
      lblMinInt: "Cooldown (m)",
      lblFallbackInt: "Poll (m)",
      lblBin: "CLI path",
      lblMetrics: "Metrics",
      lblCache: "Cache tokens",
      lblForceOrphan: "Orphan branch",
      lblWriteReadme: "Branch README",
      lblSyncStart: "Sync on start",
      lblFallback: "Allow fallback",
      logs: "Logs",
      noLogs: "Empty",
      authNone: "None",
      branchWarn: (b) => `Orphan force-push blocked on "${b}"`,
      saved: "Saved",
      cleared: "Cleared",
      syncOk: (sha) => `Synced ${sha.slice(0, 7)}`,
      syncSkip: "Up to date",
      stSyncing: "Syncing…",
      stUnconf: "Unconfigured",
      stErr: "Sync failed",
      stDegraded: "Fallback held",
    },
  };

  const $ = (id) => document.getElementById(id);
  const t = () => TEXT[uiLang] || TEXT.zh;

  function applyThemeAndLang() {
    document.documentElement.dataset.theme = uiDark ? "dark" : "light";
    document.documentElement.lang = uiLang;
    $("uiThemeBtn").textContent = uiDark ? "☀" : "☾";
    $("uiLangBtn").textContent = uiLang === "zh" ? "EN" : "中";
    const dict = t();
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.getAttribute("data-i18n");
      if (typeof dict[k] === "string") el.textContent = dict[k];
    });
    if (currentStatus) renderStatus(currentStatus);
  }

  function showToast(msg, kind = "ok") {
    const el = $("toast");
    el.textContent = msg;
    el.className = `toast ${kind}`;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3500);
  }

  function fmtTimeShort(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return "";
    const pad = (x) => String(x).padStart(2, "0");
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // text/plain simple CORS request avoids preflight from sandbox="allow-scripts" Origin: null
  async function apiPost(path, payload = {}) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ _csrf: csrf, ...payload }),
    });
    const data = await res.json().catch(() => ({ ok: false, error: res.statusText }));
    return { res, data };
  }

  async function apiGet(path) {
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function readFormConfig() {
    const metrics = [];
    if ($("mTokens").checked) metrics.push("tokens");
    if ($("mCalls").checked) metrics.push("calls");
    if ($("mCost").checked) metrics.push("cost");
    if (!metrics.length) metrics.push("tokens");
    return {
      repo: $("fRepo").value.trim(),
      branch: $("fBranch").value.trim() || "magpie-heatmap",
      dir: $("fDir").value.trim(),
      enabled: $("fEnabled").checked,
      forceOrphan: $("fForceOrphan").checked,
      writeBranchReadme: $("fWriteReadme").checked,
      preset: $("fPreset").value,
      lang: $("fLang").value,
      weeks: Number($("fWeeks").value) || 53,
      title: $("fTitle").value.trim(),
      subtitle: $("fSubtitle").value.trim(),
      metrics,
      includeCache: $("fIncludeCache").checked,
      showSummary: $("fShowSummary").checked,
      showUpdated: $("fShowUpdated").checked,
      showLegend: $("fShowLegend").checked,
      syncOnStart: $("fSyncOnStart").checked,
      allowFallbackPublish: $("fAllowFallback").checked,
      debounceSeconds: Number($("fDebounce").value) || 120,
      minIntervalMinutes: Number($("fMinInt").value) || 15,
      fallbackIntervalMinutes: Number($("fFallbackInt").value) || 60,
      timezone: $("fTimezone").value.trim() || "local",
      magpieBin: $("fMagpieBin").value.trim(),
    };
  }

  function fillForm(cfg) {
    $("fRepo").value = cfg.repo || "";
    $("fBranch").value = cfg.branch || "magpie-heatmap";
    $("fDir").value = cfg.dir || "";
    $("fEnabled").checked = Boolean(cfg.enabled);
    $("fForceOrphan").checked = Boolean(cfg.forceOrphan);
    $("fWriteReadme").checked = Boolean(cfg.writeBranchReadme);
    $("fPreset").value = cfg.preset || "bento";
    $("fLang").value = cfg.lang || "zh";
    $("fWeeks").value = cfg.weeks || 53;
    $("fTitle").value = cfg.title || "";
    $("fSubtitle").value = cfg.subtitle || "";
    const ms = new Set(cfg.metrics || ["tokens"]);
    $("mTokens").checked = ms.has("tokens");
    $("mCalls").checked = ms.has("calls");
    $("mCost").checked = ms.has("cost");
    $("fIncludeCache").checked = Boolean(cfg.includeCache);
    $("fShowSummary").checked = Boolean(cfg.showSummary);
    $("fShowUpdated").checked = Boolean(cfg.showUpdated);
    $("fShowLegend").checked = Boolean(cfg.showLegend);
    $("fSyncOnStart").checked = Boolean(cfg.syncOnStart);
    $("fAllowFallback").checked = Boolean(cfg.allowFallbackPublish);
    $("fDebounce").value = cfg.debounceSeconds ?? 120;
    $("fMinInt").value = cfg.minIntervalMinutes ?? 15;
    $("fFallbackInt").value = cfg.fallbackIntervalMinutes ?? 60;
    $("fTimezone").value = cfg.timezone || "local";
    $("fMagpieBin").value = cfg.magpieBin || "";
    updateBranchWarning();
  }

  function updateBranchWarning() {
    const b = $("fBranch").value.trim();
    const warn = $("branchWarn");
    if ($("fForceOrphan").checked && PROTECTED.has(b)) {
      warn.textContent = t().branchWarn(b);
      warn.hidden = false;
    } else {
      warn.hidden = true;
    }
  }

  function updateSnippet() {
    const repo = $("fRepo").value.trim();
    const card = $("snippetCard");
    if (!repo) {
      card.hidden = true;
      return;
    }
    const branch = $("fBranch").value.trim() || "magpie-heatmap";
    const dir = $("fDir").value.trim().replace(/^\/+|\/+$/g, "");
    const prefix = dir ? `${dir.split("/").map(encodeURIComponent).join("/")}/` : "";
    const base = `https://raw.githubusercontent.com/${repo}/${branch.split("/").map(encodeURIComponent).join("/")}/${prefix}`;
    const fb = previewMetric === "tokens" ? "heatmap" : `heatmap-${previewMetric}`;
    $("snippetCode").textContent = [
      `<p align="center">`,
      `  <picture>`,
      `    <source media="(prefers-color-scheme: dark)" srcset="${base}${fb}-dark.svg">`,
      `    <source media="(prefers-color-scheme: light)" srcset="${base}${fb}-light.svg">`,
      `    <img alt="Magpie ${previewMetric} heatmap" src="${base}${fb}-dark.svg" width="98%">`,
      `  </picture>`,
      `</p>`,
    ].join("\n");
    card.hidden = false;
  }

  function updatePreview(refresh = false) {
    const preset = $("fPreset").value || "bento";
    const lang = $("fLang").value || "zh";
    const showSummary = $("fShowSummary").checked ? "1" : "0";
    const showUpdated = $("fShowUpdated").checked ? "1" : "0";
    const showLegend = $("fShowLegend").checked ? "1" : "0";
    const common = `metric=${encodeURIComponent(previewMetric)}&preset=${encodeURIComponent(preset)}&lang=${encodeURIComponent(lang)}&showSummary=${showSummary}&showUpdated=${showUpdated}&showLegend=${showLegend}${refresh ? "&refresh=1" : ""}&_=${Date.now()}`;

    $("previewDarkWrap").hidden = previewTheme === "light";
    $("previewLightWrap").hidden = previewTheme === "dark";
    if (previewTheme !== "light") $("previewDark").src = `./api/preview?theme=dark&${common}`;
    if (previewTheme !== "dark") $("previewLight").src = `./api/preview?theme=light&${common}`;
    updateSnippet();
  }

  function renderStatus(st) {
    currentStatus = st;
    const dict = t();
    const s = st.state || {};
    const key = st.running ? "syncing" : s.lastStatus || "idle";
    const box = $("statusText");
    const lbl = $("statusLabel");

    if (key === "syncing") {
      box.className = "status sync";
      lbl.textContent = dict.stSyncing;
      box.hidden = false;
    } else if (key === "error") {
      box.className = "status err";
      lbl.textContent = dict.stErr;
      box.title = s.lastError || "";
      box.hidden = false;
      $("logsFold").open = true;
    } else if (key === "degraded-skipped") {
      box.className = "status warn";
      lbl.textContent = dict.stDegraded;
      box.title = s.lastError || "";
      box.hidden = false;
    } else if (key === "unconfigured") {
      box.className = "status warn";
      lbl.textContent = dict.stUnconf;
      box.hidden = false;
    } else if (s.lastSyncAt) {
      box.className = "status ok mono";
      lbl.textContent = fmtTimeShort(s.lastSyncAt);
      box.title = s.lastCommitSha ? s.lastCommitSha.slice(0, 7) : "";
      box.hidden = false;
    } else {
      box.hidden = true;
    }

    const auth = st.auth || {};
    $("authState").textContent = auth.configured ? `${auth.source} · ${auth.hint}` : dict.authNone;
    updateSnippet();

    const logsEl = $("logsList");
    logsEl.replaceChildren();
    const logs = Array.isArray(s.logs) ? s.logs : [];
    if (!logs.length) {
      const empty = document.createElement("div");
      empty.className = "quiet";
      empty.textContent = dict.noLogs;
      logsEl.append(empty);
      return;
    }
    for (const item of logs) {
      const row = document.createElement("div");
      row.className = `log-row ${item.level || "info"}`;
      const ts = document.createElement("span");
      ts.className = "log-time";
      ts.textContent = (item.at || "").replace("T", " ").slice(0, 19);
      const msg = document.createElement("span");
      msg.className = "log-msg";
      msg.textContent = item.message || "";
      row.append(ts, msg);
      logsEl.append(row);
    }
  }

  async function init() {
    applyThemeAndLang();
    try {
      const st = await apiGet("./api/status");
      fillForm(st.config);
      renderStatus(st);
      updatePreview(false);
    } catch (err) {
      showToast(String(err.message || err), "err");
    }
  }

  $("uiThemeBtn").onclick = () => {
    uiDark = !uiDark;
    applyThemeAndLang();
  };
  $("uiLangBtn").onclick = () => {
    uiLang = uiLang === "zh" ? "en" : "zh";
    applyThemeAndLang();
  };
  $("refreshBtn").onclick = () => updatePreview(true);

  $("segTheme").onclick = (e) => {
    const btn = e.target.closest("button[data-val]");
    if (!btn) return;
    previewTheme = btn.dataset.val;
    $("segTheme").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
    updatePreview(false);
  };

  $("segMetric").onclick = (e) => {
    const btn = e.target.closest("button[data-val]");
    if (!btn) return;
    previewMetric = btn.dataset.val;
    $("segMetric").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
    updatePreview(false);
  };

  for (const id of ["fPreset", "fLang", "fShowSummary", "fShowUpdated", "fShowLegend"]) {
    $(id).addEventListener("change", () => updatePreview(false));
  }
  for (const id of ["fRepo", "fBranch", "fDir", "fForceOrphan"]) {
    $(id).addEventListener("input", () => {
      updateBranchWarning();
      updateSnippet();
    });
    $(id).addEventListener("change", () => {
      updateBranchWarning();
      updateSnippet();
    });
  }

  $("copySnippetBtn").onclick = async () => {
    const text = $("snippetCode").textContent || "";
    try {
      await navigator.clipboard.writeText(text);
      showToast(t().copied, "ok");
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.append(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        showToast(t().copied, "ok");
      } catch {
        showToast(t().copyFailed, "warn");
      }
    }
  };

  $("saveCfgBtn").onclick = async () => {
    const btn = $("saveCfgBtn");
    btn.disabled = true;
    try {
      const { res, data } = await apiPost("./api/config", readFormConfig());
      if (!res.ok || !data.ok) {
        showToast(data.error || "Save failed", "err");
        return;
      }
      if (data.status) {
        fillForm(data.status.config);
        renderStatus(data.status);
      }
      updatePreview(true);
      showToast(t().saved, "ok");
    } finally {
      btn.disabled = false;
    }
  };

  $("saveTokenBtn").onclick = async () => {
    const tok = $("fToken").value.trim();
    if (!tok) return;
    const { res, data } = await apiPost("./api/token", { action: "set", token: tok });
    if (!res.ok || !data.ok) {
      showToast(data.error || "Failed", "err");
      return;
    }
    $("fToken").value = "";
    if (currentStatus) {
      currentStatus.auth = data.auth;
      renderStatus(currentStatus);
    }
    showToast(t().saved, "ok");
  };

  $("clearTokenBtn").onclick = async () => {
    const { res, data } = await apiPost("./api/token", { action: "clear" });
    if (!res.ok || !data.ok) {
      showToast(data.error || "Failed", "err");
      return;
    }
    $("fToken").value = "";
    if (currentStatus) {
      currentStatus.auth = data.auth;
      renderStatus(currentStatus);
    }
    showToast(t().cleared, "ok");
  };

  $("syncBtn").onclick = async () => {
    const btn = $("syncBtn");
    btn.disabled = true;
    btn.textContent = t().syncing;
    try {
      const saved = await apiPost("./api/config", readFormConfig());
      if (!saved.res.ok || !saved.data.ok) {
        showToast(saved.data.error || "Invalid config", "err");
        return;
      }
      const { data } = await apiPost("./api/sync", { force: true });
      if (data.status) renderStatus(data.status);
      updatePreview(false);
      if (data.ok) {
        showToast(data.skipped ? t().syncSkip : t().syncOk(data.commitSha || ""), "ok");
      } else {
        showToast(data.error || "Sync failed", data.syncStatus === "degraded-skipped" ? "warn" : "err");
      }
    } catch (err) {
      showToast(String(err.message || err), "err");
    } finally {
      btn.disabled = false;
      btn.textContent = t().sync;
    }
  };

  void init();
})();
