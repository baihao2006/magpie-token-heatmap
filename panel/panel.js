(async () => {
  const $ = (id) => document.getElementById(id);
  const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
  let lang = "zh";
  let currentOpts = {};
  let msgTimer = null;

  const T = {
    zh: {
      todayTokens: "今日 Token",
      todayCalls: "今日请求",
      target: "同步目标",
      unset: "未在插件选项设置",
      hint: "在侧边栏「Token 热力图」可实时预览与一键同步",
      save: "保存",
      copy: "复制 MD",
      saved: "已保存到 Magpie 插件选项（重新加载后自动生效）。",
      badRepo: "仓库格式应为 owner/repo。",
      copied: "Markdown 代码已复制。",
      copyFail: "复制失败，请手动选中上方代码。",
      unsetNote: "若你仅在侧边栏页面保存过配置，请打开侧边栏「Token 热力图」查看完整状态与引用代码。",
    },
    en: {
      todayTokens: "Tokens Today",
      todayCalls: "Calls Today",
      target: "Sync Target",
      unset: "Not set in options",
      hint: "Open sidebar “Token Heatmap” for live preview & Sync Now",
      save: "Save",
      copy: "Copy MD",
      saved: "Saved to Magpie plugin options.",
      badRepo: "Repository must be owner/repo.",
      copied: "Markdown snippet copied.",
      copyFail: "Copy failed; select snippet manually.",
      unsetNote: "If configured directly inside the sidebar page, open “Token Heatmap” for full status and snippet.",
    },
  };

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

  function showMsg(text) {
    const el = $("msg");
    el.textContent = text;
    el.hidden = false;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => {
      el.hidden = true;
    }, 3800);
  }

  function applyLang(raw) {
    lang = String(raw || "zh").toLowerCase().startsWith("en") ? "en" : "zh";
    const tr = T[lang];
    $("lblTodayTokens").textContent = tr.todayTokens;
    $("lblTodayCalls").textContent = tr.todayCalls;
    $("lblTarget").textContent = tr.target;
    $("sidebarHint").textContent = tr.hint;
    $("btnSave").textContent = tr.save;
    $("btnCopy").textContent = tr.copy;
  }

  function renderSnippet(repo, branch, dir) {
    const tr = T[lang];
    const cleanRepo = String(repo || "").trim();
    const cleanBranch = String(branch || "magpie-heatmap").trim() || "magpie-heatmap";
    const cleanDir = String(dir || "").trim().replace(/^\/+|\/+$/g, "");
    if (!cleanRepo || !REPO_RE.test(cleanRepo)) {
      $("valTarget").textContent = tr.unset;
      $("snippet").hidden = true;
      $("btnCopy").hidden = true;
      $("msg").textContent = tr.unsetNote;
      $("msg").hidden = false;
      return;
    }
    const prefix = cleanDir ? `${cleanDir.split("/").map(encodeURIComponent).join("/")}/` : "";
    const encBranch = cleanBranch.split("/").map(encodeURIComponent).join("/");
    const base = `https://raw.githubusercontent.com/${cleanRepo}/${encBranch}/${prefix}`;
    $("valTarget").textContent = `${cleanRepo}@${cleanBranch}`;
    $("snippet").textContent = [
      `<p align="center">`,
      `  <picture>`,
      `    <source media="(prefers-color-scheme: dark)" srcset="${base}heatmap-dark.svg">`,
      `    <source media="(prefers-color-scheme: light)" srcset="${base}heatmap-light.svg">`,
      `    <img alt="Magpie token usage heatmap" src="${base}heatmap-dark.svg" width="98%">`,
      `  </picture>`,
      `</p>`,
    ].join("\n");
    $("snippet").hidden = false;
    $("btnCopy").hidden = false;
  }

  await magpie.ready;
  applyLang(magpie.theme?.lang);
  magpie.onTheme?.((th) => applyLang(th?.lang));

  try {
    const summary = await magpie.read("usage:summary", { period: "today" });
    const totalTok = (summary?.input || 0) + (summary?.output || 0) + (summary?.cacheRead || 0);
    $("valTokens").textContent = fmtCompact(totalTok);
    $("valCalls").textContent = String(summary?.calls ?? 0);
  } catch {
    $("valTokens").textContent = "-";
    $("valCalls").textContent = "-";
  }

  try {
    currentOpts = (await magpie.options.get()) || {};
  } catch {
    currentOpts = {};
  }

  $("inRepo").value = currentOpts.repo || "";
  $("inBranch").value = currentOpts.branch || "magpie-heatmap";
  $("inPreset").value = currentOpts.preset === "magpie" ? "magpie" : "bento";
  renderSnippet(currentOpts.repo, currentOpts.branch, currentOpts.dir);

  $("btnSave").onclick = async () => {
    const tr = T[lang];
    const repo = $("inRepo").value.trim();
    const branch = $("inBranch").value.trim() || "magpie-heatmap";
    const preset = $("inPreset").value === "magpie" ? "magpie" : "bento";
    if (repo && !REPO_RE.test(repo)) {
      showMsg(tr.badRepo);
      return;
    }
    $("btnSave").disabled = true;
    try {
      const next = { ...currentOpts, repo, branch, preset };
      currentOpts = (await magpie.options.set(next)) || next;
      renderSnippet(currentOpts.repo, currentOpts.branch, currentOpts.dir);
      showMsg(tr.saved);
    } catch (err) {
      showMsg(err instanceof Error ? err.message : String(err));
    } finally {
      $("btnSave").disabled = false;
    }
  };

  $("btnCopy").onclick = async () => {
    const tr = T[lang];
    const text = $("snippet").textContent || "";
    try {
      await navigator.clipboard.writeText(text);
      showMsg(tr.copied);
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
        showMsg(tr.copied);
      } catch {
        showMsg(tr.copyFail);
      }
    }
  };
})();
