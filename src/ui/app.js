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
      appSub: "将 Magpie 53 周用量热力图实时同步到 GitHub 主页",
      refreshPreview: "刷新预览",
      syncNow: "立即同步",
      syncing: "同步中…",
      statTotalTokens: "53 周总 Token",
      statActiveDays: "活跃天数",
      statPeak: "单日峰值",
      statLastSync: "最近同步",
      previewTitle: "实时预览",
      viewBoth: "双主题",
      viewDark: "暗色",
      viewLight: "亮色",
      metricCalls: "请求",
      metricCost: "费用",
      snippetTitle: "GitHub README 引用代码",
      snippetHint: "复制到你的 <username>/<username> 仓库 README.md 中即可自动适配明暗模式",
      copySnippet: "复制代码",
      copied: "已复制到剪贴板",
      copyFailed: "复制失败，请手动选中代码框复制",
      targetTitle: "GitHub 推送目标与鉴权",
      lblRepo: "目标仓库 (owner/repo)",
      lblBranch: "数据分支",
      lblDir: "子目录（可选）",
      lblEnabled: "启用后台自动同步（随请求防抖 + 定时兜底）",
      lblForceOrphan: "单 Commit 孤儿分支模式（推荐，分支体积永不膨胀）",
      lblWriteReadme: "在数据分支生成说明 README.md",
      lblPat: "GitHub Fine-grained PAT（仅需目标仓库 Contents: Write）",
      savePat: "保存",
      clearPat: "清除",
      patHint: "密钥仅保存在本机 secret.json，永不提交到仓库，也不会明文回显。",
      styleTitle: "卡片样式与同步节奏",
      saveConfig: "保存配置",
      lblPreset: "底色预设",
      lblLang: "卡片语言",
      lblWeeks: "展示周数",
      lblTitle: "自定义标题（可选）",
      lblSubtitle: "副标题（Magpie 预设）",
      lblMetrics: "导出维度（默认仅 Token，隐藏费用）",
      lblCache: "计入缓存 Token",
      lblSummary: "显示摘要数字",
      lblUpdated: "显示更新时间",
      lblLegend: "显示 少…多 图例",
      lblSyncStart: "启动时检查同步",
      lblFallback: "允许降级推送",
      lblDebounce: "防抖 (秒)",
      lblMinInt: "最短间隔 (分)",
      lblFallbackInt: "兜底轮询 (分)",
      lblTz: "时区",
      lblBin: "Magpie 路径（可选）",
      logsTitle: "最近同步日志",
      noLogs: "暂无同步记录。",
      needRepo: "<!-- 请先在下方填写目标仓库 (owner/repo) 并保存配置 -->",
      statusMap: {
        idle: "待同步",
        synced: "已同步",
        unchanged: "无变化",
        syncing: "同步中…",
        unconfigured: "未配置仓库",
        "degraded-skipped": "已拦截降级",
        error: "同步失败",
      },
      authNone: "未鉴权",
      branchWarn: (b) => `已拦截保护分支 "${b}" 的孤儿强推，请改用独立分支（如 magpie-heatmap）或取消勾选孤儿分支模式。`,
      savedOk: "配置已保存并立即生效。",
      patSaved: "PAT 已加密权限保存到本机 secret.json。",
      patCleared: "已清除本地 PAT。",
      syncOk: (sha) => `同步成功！Commit ${sha.slice(0, 7)}`,
      syncSkip: "数据与样式无变化，已跳过推送。",
      never: "从未",
      daysUnit: "天",
    },
    en: {
      appTitle: "Token Heatmap",
      appSub: "Auto-sync your 53-week Magpie AI usage heatmap to your GitHub profile README",
      refreshPreview: "Refresh",
      syncNow: "Sync Now",
      syncing: "Syncing…",
      statTotalTokens: "53W Tokens",
      statActiveDays: "Active Days",
      statPeak: "Peak Day",
      statLastSync: "Last Synced",
      previewTitle: "Live Preview",
      viewBoth: "Both",
      viewDark: "Dark",
      viewLight: "Light",
      metricCalls: "Requests",
      metricCost: "Cost",
      snippetTitle: "GitHub README Markdown Snippet",
      snippetHint: "Paste into your <username>/<username> README.md for automatic dark/light switching",
      copySnippet: "Copy",
      copied: "Copied to clipboard",
      copyFailed: "Copy failed; please select and copy manually",
      targetTitle: "GitHub Target & Auth",
      lblRepo: "Target Repository (owner/repo)",
      lblBranch: "Data Branch",
      lblDir: "Subdirectory (optional)",
      lblEnabled: "Enable automatic background sync (hook debounce + timer)",
      lblForceOrphan: "Single-commit orphan branch (recommended, zero bloat)",
      lblWriteReadme: "Write explanatory README.md on data branch",
      lblPat: "GitHub Fine-grained PAT (Contents: Write on target repo)",
      savePat: "Save",
      clearPat: "Clear",
      patHint: "Stored strictly in local secret.json. Never committed or echoed back.",
      styleTitle: "Card Style & Sync Cadence",
      saveConfig: "Save Config",
      lblPreset: "Card Preset",
      lblLang: "Card Language",
      lblWeeks: "Weeks",
      lblTitle: "Custom Title (optional)",
      lblSubtitle: "Subtitle (Magpie preset)",
      lblMetrics: "Exported Metrics (default: Tokens only, hides cost)",
      lblCache: "Include cache tokens",
      lblSummary: "Show summary stats",
      lblUpdated: "Show updated time",
      lblLegend: "Show Less…More legend",
      lblSyncStart: "Check on startup",
      lblFallback: "Allow fallback push",
      lblDebounce: "Debounce (sec)",
      lblMinInt: "Min interval (min)",
      lblFallbackInt: "Fallback poll (min)",
      lblTz: "Timezone",
      lblBin: "Magpie binary (optional)",
      logsTitle: "Recent Sync Logs",
      noLogs: "No sync logs yet.",
      needRepo: "<!-- Set Target Repository (owner/repo) below and save first -->",
      statusMap: {
        idle: "Idle",
        synced: "Synced",
        unchanged: "Up to date",
        syncing: "Syncing…",
        unconfigured: "Not configured",
        "degraded-skipped": "Fallback held",
        error: "Error",
      },
      authNone: "No token",
      branchWarn: (b) => `Orphan force-push is blocked on protected branch "${b}". Use a dedicated branch (e.g. magpie-heatmap) or turn off orphan mode.`,
      savedOk: "Configuration saved.",
      patSaved: "PAT saved to local secret.json.",
      patCleared: "Cleared saved PAT.",
      syncOk: (sha) => `Synced! Commit ${sha.slice(0, 7)}`,
      syncSkip: "No usage or style change; skipped push.",
      never: "Never",
      daysUnit: "d",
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
    }, 4500);
  }

  function fmtCompact(n) {
    const num = Number(n) || 0;
    if (num < 1000) return String(Math.round(num));
    for (const [d, s] of [
      [1e12, "T"],
      [1e9, "B"],
      [1e6, "M"],
      [1e3, "K"],
    ]) {
      if (num >= d) {
        const v = num / d;
        const txt = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
        return txt.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1") + s;
      }
    }
    return String(Math.round(num));
  }

  function fmtTimeShort(iso) {
    if (!iso) return t().never;
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return iso;
    const pad = (x) => String(x).padStart(2, "0");
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // Use text/plain simple CORS request so sandbox="allow-scripts" opaque Origin: null triggers zero preflight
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
    const orphan = $("fForceOrphan").checked;
    const warn = $("branchWarn");
    if (orphan && PROTECTED.has(b)) {
      warn.textContent = t().branchWarn(b);
      warn.hidden = false;
    } else {
      warn.hidden = true;
    }
  }

  function buildLocalSnippet() {
    const repo = $("fRepo").value.trim();
    const branch = $("fBranch").value.trim() || "magpie-heatmap";
    const dir = $("fDir").value.trim().replace(/^\/+|\/+$/g, "");
    if (!repo) return t().needRepo;
    const prefix = dir ? `${dir.split("/").map(encodeURIComponent).join("/")}/` : "";
    const base = `https://raw.githubusercontent.com/${repo}/${branch.split("/").map(encodeURIComponent).join("/")}/${prefix}`;
    const fb = previewMetric === "tokens" ? "heatmap" : `heatmap-${previewMetric}`;
    return [
      `<p align="center">`,
      `  <picture>`,
      `    <source media="(prefers-color-scheme: dark)" srcset="${base}${fb}-dark.svg">`,
      `    <source media="(prefers-color-scheme: light)" srcset="${base}${fb}-light.svg">`,
      `    <img alt="Magpie ${previewMetric} heatmap" src="${base}${fb}-dark.svg" width="98%">`,
      `  </picture>`,
      `</p>`,
    ].join("\n");
  }

  function updatePreview(refresh = false) {
    const preset = $("fPreset").value || "bento";
    const lang = $("fLang").value || "zh";
    const showSummary = $("fShowSummary").checked ? "1" : "0";
    const showUpdated = $("fShowUpdated").checked ? "1" : "0";
    const showLegend = $("fShowLegend").checked ? "1" : "0";
    const stamp = Date.now();
    const common = `metric=${encodeURIComponent(previewMetric)}&preset=${encodeURIComponent(preset)}&lang=${encodeURIComponent(lang)}&showSummary=${showSummary}&showUpdated=${showUpdated}&showLegend=${showLegend}${refresh ? "&refresh=1" : ""}&_=${stamp}`;

    $("previewDarkWrap").hidden = previewTheme === "light";
    $("previewLightWrap").hidden = previewTheme === "dark";

    if (previewTheme !== "light") {
      $("previewDark").src = `./api/preview?theme=dark&${common}`;
    }
    if (previewTheme !== "dark") {
      $("previewLight").src = `./api/preview?theme=light&${common}`;
    }
    $("previewMeta").textContent = `${preset.toUpperCase()} · ${previewMetric} · ${lang.toUpperCase()}`;
    $("snippetCode").textContent = buildLocalSnippet();
  }

  function renderStatus(st) {
    currentStatus = st;
    const dict = t();
    const s = st.state || {};
    const statusKey = st.running ? "syncing" : s.lastStatus || "idle";
    const badge = $("statusBadge");
    badge.textContent = dict.statusMap[statusKey] || statusKey;
    badge.className = "badge " + (
      statusKey === "synced" || statusKey === "unchanged"
        ? "badge-ok"
        : statusKey === "syncing"
          ? "badge-sync"
          : statusKey === "error"
            ? "badge-err"
            : statusKey === "degraded-skipped" || statusKey === "unconfigured"
              ? "badge-warn"
              : "badge-idle"
    );

    const auth = st.auth || {};
    const ab = $("authBadge");
    if (auth.configured) {
      ab.textContent = `${auth.source}: ${auth.hint}`;
      ab.className = "badge badge-ok";
    } else {
      ab.textContent = dict.authNone;
      ab.className = "badge badge-warn";
    }

    if (s.lastSummary) {
      $("statsRow").hidden = false;
      $("statTokens").textContent = fmtCompact(s.lastSummary.totalTokens);
      $("statActive").textContent = `${s.lastSummary.activeDays} ${dict.daysUnit}`;
      $("statPeak").textContent = fmtCompact(s.lastSummary.peakTokens);
      $("statSync").textContent = fmtTimeShort(s.lastSyncAt);
    }

    $("statePathHint").textContent = st.stateDir || "";
    $("snippetCode").textContent = buildLocalSnippet();

    const logsEl = $("logsList");
    logsEl.replaceChildren();
    const logs = Array.isArray(s.logs) ? s.logs : [];
    if (!logs.length) {
      const empty = document.createElement("div");
      empty.className = "muted";
      empty.textContent = dict.noLogs;
      logsEl.append(empty);
    } else {
      for (const item of logs) {
        const row = document.createElement("div");
        row.className = "log-row";
        const ts = document.createElement("span");
        ts.className = "muted";
        ts.textContent = (item.at || "").replace("T", " ").slice(0, 19);
        const lv = document.createElement("span");
        lv.className = `log-lvl-${item.level || "info"}`;
        lv.textContent = String(item.level || "info").toUpperCase();
        const msg = document.createElement("span");
        msg.className = "log-msg";
        msg.textContent = item.message || "";
        row.append(ts, lv, msg);
        logsEl.append(row);
      }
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

  // Event bindings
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
      $("snippetCode").textContent = buildLocalSnippet();
    });
    $(id).addEventListener("change", () => {
      updateBranchWarning();
      $("snippetCode").textContent = buildLocalSnippet();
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
      const patch = readFormConfig();
      const { res, data } = await apiPost("./api/config", patch);
      if (!res.ok || !data.ok) {
        showToast(data.error || "Save failed", "err");
        return;
      }
      if (data.status) {
        fillForm(data.status.config);
        renderStatus(data.status);
      }
      updatePreview(true);
      showToast(t().savedOk, "ok");
    } finally {
      btn.disabled = false;
    }
  };

  $("saveTokenBtn").onclick = async () => {
    const tok = $("fToken").value.trim();
    if (!tok) return;
    const { res, data } = await apiPost("./api/token", { action: "set", token: tok });
    if (!res.ok || !data.ok) {
      showToast(data.error || "Failed to save token", "err");
      return;
    }
    $("fToken").value = "";
    if (currentStatus) {
      currentStatus.auth = data.auth;
      renderStatus(currentStatus);
    }
    showToast(t().patSaved, "ok");
  };

  $("clearTokenBtn").onclick = async () => {
    const { res, data } = await apiPost("./api/token", { action: "clear" });
    if (!res.ok || !data.ok) {
      showToast(data.error || "Failed to clear token", "err");
      return;
    }
    $("fToken").value = "";
    if (currentStatus) {
      currentStatus.auth = data.auth;
      renderStatus(currentStatus);
    }
    showToast(t().patCleared, "ok");
  };

  $("syncBtn").onclick = async () => {
    const btn = $("syncBtn");
    btn.disabled = true;
    btn.textContent = t().syncing;
    try {
      // Save any pending config edits before triggering manual sync
      const patch = readFormConfig();
      const saved = await apiPost("./api/config", patch);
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
      btn.textContent = t().syncNow;
    }
  };

  void init();
})();
