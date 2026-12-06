import { buildMarkdownSnippet, buildRawBaseUrl, normalizeDir } from "./config.mjs";

export const CARD_WIDTH = 880;
export const KNOWN_SVG_FILES = [
  "heatmap-dark.svg",
  "heatmap-light.svg",
  "heatmap-calls-dark.svg",
  "heatmap-calls-light.svg",
  "heatmap-cost-dark.svg",
  "heatmap-cost-light.svg",
];

const FONT_SANS =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans SC', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";
const FONT_MONO =
  "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace";

const WEIGHTS = [0, 0.22, 0.45, 0.7, 1];

export function mixSrgbHex(accentHex, weight, baseHex) {
  if (weight <= 0) return baseHex.toLowerCase();
  if (weight >= 1) return accentHex.toLowerCase();
  const parse = (h) => {
    const clean = h.replace(/^#/, "");
    return [
      Number.parseInt(clean.slice(0, 2), 16),
      Number.parseInt(clean.slice(2, 4), 16),
      Number.parseInt(clean.slice(4, 6), 16),
    ];
  };
  const [ar, ag, ab] = parse(accentHex);
  const [br, bg, bb] = parse(baseHex);
  const mix = (a, b) => Math.round(a * weight + b * (1 - weight));
  const hex = (n) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, "0");
  return `#${hex(mix(ar, br))}${hex(mix(ag, bg))}${hex(mix(ab, bb))}`;
}

export function buildRamp(accentHex, emptyHex) {
  return WEIGHTS.map((w) => mixSrgbHex(accentHex, w, emptyHex));
}

export const PALETTES = {
  bento: {
    dark: {
      cardBg: "#0f131a",
      border: "#262c36",
      sheen: "#ffffff",
      sheenOpacity: 0.05,
      divider: "#21262d",
      textStrong: "#f0f6fc",
      muted: "#8b949e",
      faint: "#656d76",
      pillBg: "#171d27",
      pillBorder: "#262c36",
      pillActiveBg: "#212836",
      empty: "#1b212c",
      accent: "#a5b4fc",
      cellStroke: "rgba(255,255,255,0.03)",
      levels: buildRamp("#a5b4fc", "#1b212c"),
    },
    light: {
      cardBg: "#ffffff",
      border: "#d8dee4",
      sheen: "#ffffff",
      sheenOpacity: 0,
      divider: "#eaeef2",
      textStrong: "#111827",
      muted: "#57606a",
      faint: "#8c959f",
      pillBg: "#f3f4f6",
      pillBorder: "#d8dee4",
      pillActiveBg: "#ffffff",
      empty: "#ebedf0",
      accent: "#4f46e5",
      cellStroke: "rgba(27,31,36,0.04)",
      levels: buildRamp("#4f46e5", "#ebedf0"),
    },
  },
  magpie: {
    dark: {
      cardBg: "#232327",
      border: "#333339",
      sheen: "#ffffff",
      sheenOpacity: 0.03,
      divider: "#2c2c32",
      textStrong: "#ededf1",
      muted: "#9c9ca6",
      faint: "#787882",
      pillBg: "#1c1c20",
      pillBorder: "#333339",
      pillActiveBg: "#2d2d33",
      empty: "#2d2d33",
      accent: "#a5b4fc",
      cellStroke: "none",
      levels: buildRamp("#a5b4fc", "#2d2d33"),
    },
    light: {
      cardBg: "#ffffff",
      border: "#e3e3e8",
      sheen: "#ffffff",
      sheenOpacity: 0,
      divider: "#ececf0",
      textStrong: "#1c1c21",
      muted: "#85858d",
      faint: "#9a9aa3",
      pillBg: "#f4f4f6",
      pillBorder: "#e3e3e8",
      pillActiveBg: "#ffffff",
      empty: "#ebebf0",
      accent: "#4f46e5",
      cellStroke: "none",
      levels: buildRamp("#4f46e5", "#ebebf0"),
    },
  },
};

const I18N = {
  zh: {
    titles: {
      tokens: { bento: "Token 用量热力图", magpie: "用量热力图" },
      calls: { bento: "请求活跃热力图", magpie: "请求热力图" },
      cost: { bento: "用量费用热力图", magpie: "费用热力图" },
    },
    subtitle: (w, m) =>
      m === "calls"
        ? `最近 ${w} 周的每日请求`
        : m === "cost"
          ? `最近 ${w} 周的每日费用`
          : `最近 ${w} 周的每日用量`,
    metricLabel: { tokens: "Token", calls: "请求", cost: "费用" },
    weekdays: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
    months: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
    less: "少",
    more: "多",
    activeDays: (n) => `${n} 天活跃`,
    peak: (v) => `峰值 ${v}`,
    updated: (t) => `Magpie · 更新于 ${t}`,
    brandOnly: "Powered by Magpie",
    noData: "无用量",
    levelWord: (lv) => (lv === 0 ? "无用量" : `活跃度 L${lv}`),
    unitTokens: "tokens",
    unitCalls: "次请求",
  },
  en: {
    titles: {
      tokens: { bento: "Token Usage Heatmap", magpie: "Usage Heatmap" },
      calls: { bento: "Request Activity Heatmap", magpie: "Request Heatmap" },
      cost: { bento: "Usage Cost Heatmap", magpie: "Cost Heatmap" },
    },
    subtitle: (w, m) =>
      m === "calls"
        ? `Daily requests over the last ${w} weeks`
        : m === "cost"
          ? `Daily cost over the last ${w} weeks`
          : `Daily usage over the last ${w} weeks`,
    metricLabel: { tokens: "Tokens", calls: "Requests", cost: "Cost" },
    weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    less: "Less",
    more: "More",
    activeDays: (n) => `${n} active days`,
    peak: (v) => `Peak ${v}`,
    updated: (t) => `Magpie · Updated ${t}`,
    brandOnly: "Powered by Magpie",
    noData: "No usage",
    levelWord: (lv) => (lv === 0 ? "No activity" : `Level ${lv}`),
    unitTokens: "tokens",
    unitCalls: "requests",
  },
};

export function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatCompactNumber(n) {
  const num = Number(n) || 0;
  if (num < 1000) return String(Math.round(num));
  const units = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [div, suffix] of units) {
    if (num >= div) {
      const scaled = num / div;
      const formatted = scaled >= 100 ? scaled.toFixed(0) : scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
      return `${formatted.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1")}${suffix}`;
    }
  }
  return String(Math.round(num));
}

export function formatMetricValue(metric, value) {
  if (metric === "cost") {
    const v = Number(value) || 0;
    if (v === 0) return "$0";
    if (v < 0.01) return `$${v.toFixed(4)}`;
    if (v < 100) return `$${v.toFixed(2)}`;
    return `$${formatCompactNumber(v)}`;
  }
  return formatCompactNumber(value);
}

export function formatTooltip(day, level, metric, tr, showExact) {
  if (!showExact) {
    return `${day.date} · ${tr.levelWord(level)}`;
  }
  const val = day[metric] || 0;
  if (val <= 0) return `${day.date} · ${tr.noData}`;
  if (metric === "cost") {
    return `${day.date} · $${val.toFixed(val < 0.01 ? 4 : 2)}`;
  }
  if (metric === "calls") {
    return `${day.date} · ${Math.round(val).toLocaleString("en-US")} ${tr.unitCalls}`;
  }
  return `${day.date} · ${formatCompactNumber(val)} ${tr.unitTokens}`;
}

/**
 * Approximate text display width (px) for CJK + Latin strings so badge placement stays crisp.
 */
function estimateTextWidth(str, fontSize) {
  let w = 0;
  for (const ch of String(str)) {
    const code = ch.codePointAt(0) || 0;
    if (code >= 0x2e80 && code <= 0x9fff) {
      w += fontSize * 1.02;
    } else if (ch === " ") {
      w += fontSize * 0.34;
    } else if (/[A-Z]/.test(ch)) {
      w += fontSize * 0.68;
    } else {
      w += fontSize * 0.57;
    }
  }
  return w;
}

/**
 * Exact month label selection rule from yetone/magpie plugins/usage/page.js:
 * place a label over the first Monday starting a new month when at least 3 weeks
 * after the previous label, skipping week 0 if day > 14 and skipping the last week.
 */
export function computeMonthLabels(days, totalWeeks, monthNames) {
  const labels = [];
  let prevMonth = -1;
  for (let i = 0; i < days.length; i++) {
    const w = Math.floor(i / 7);
    const wd = i % 7;
    if (wd !== 0) continue;
    const d = days[i];
    if (d.month !== prevMonth) {
      prevMonth = d.month;
      const farEnough = !labels.length || w - labels[labels.length - 1].week >= 3;
      const skipFirstPartial = w === 0 && d.dayOfMonth > 14;
      const skipLast = w >= totalWeeks - 1;
      if (farEnough && !skipFirstPartial && !skipLast) {
        labels.push({ week: w, label: monthNames[d.month] });
      }
    }
  }
  return labels;
}

export function svgFilename(metric, theme) {
  const base = metric === "tokens" ? "heatmap" : `heatmap-${metric}`;
  return `${base}-${theme}.svg`;
}

export function renderHeatmapSvg(heatmap, opts = {}) {
  const preset = opts.preset === "magpie" ? "magpie" : "bento";
  const theme = opts.theme === "light" ? "light" : "dark";
  const lang = opts.lang === "en" ? "en" : "zh";
  const metric = opts.metric === "calls" || opts.metric === "cost" ? opts.metric : "tokens";
  const showSummary = opts.showSummary !== false;
  const showUpdated = opts.showUpdated !== false;
  const showLegend = opts.showLegend !== false;

  const p = PALETTES[preset][theme];
  const tr = I18N[lang];
  const stats = heatmap.statsByMetric[metric] || heatmap.statsByMetric.tokens;
  const weeks = Math.max(1, heatmap.weeks || Math.ceil(heatmap.days.length / 7));

  const padX = 22;
  const labelRailW = 30;
  const labelGap = 6;
  const gridX = padX + labelRailW + labelGap; // 58
  const rightEdge = CARD_WIDTH - padX; // 858
  const availW = rightEdge - gridX; // 800

  // Compute square cell + gap to fill availW cleanly for 53 weeks (cap cell size for short ranges)
  const rawGap = weeks > 60 ? 2.0 : weeks >= 40 ? 2.85 : 3.4;
  const cell = Math.min(18, Math.max(4.5, (availW - (weeks - 1) * rawGap) / weeks));
  const gap = rawGap;
  const step = cell + gap;
  const gridW = weeks * cell + (weeks - 1) * gap;
  // Right-align short ranges or keep flush at gridX when spanning full width
  const effectiveGridX = gridW < availW - 1 ? gridX : gridX;
  const gridH = 7 * cell + 6 * gap;
  const cellRx = Math.min(3, Math.max(1.2, cell * 0.23));

  const isBento = preset === "bento";
  const headerBottom = isBento ? 46 : 48;
  const monthY = headerBottom + 19;
  const gridY = monthY + 8;
  const hasFooter = showUpdated || showLegend;
  const footerY = gridY + gridH + (hasFooter ? 20 : 0);
  const cardH = Math.round(gridY + gridH + (hasFooter ? 33 : 18));

  const titleText =
    opts.title && opts.title.trim()
      ? opts.title.trim()
      : tr.titles[metric][preset];
  const subtitleText =
    opts.subtitle && opts.subtitle.trim()
      ? opts.subtitle.trim()
      : tr.subtitle(weeks, metric);

  const fmt = (n) => Number(n.toFixed(2));

  // Header markup
  let headerSvg = "";
  const buildSummaryTspans = () => {
    const totalStr = formatMetricValue(metric, stats.total);
    const totalUnit =
      metric === "tokens"
        ? " Tokens"
        : metric === "calls"
          ? lang === "zh"
            ? " 次请求"
            : " reqs"
          : "";
    const parts = [];
    parts.push(
      `<tspan font-family="${FONT_MONO}" font-weight="600" fill="${p.textStrong}">${escapeXml(totalStr)}</tspan>` +
        (totalUnit
          ? `<tspan font-family="${FONT_SANS}" fill="${p.muted}">${escapeXml(totalUnit)}</tspan>`
          : "")
    );
    parts.push(
      `<tspan font-family="${FONT_MONO}" font-weight="600" fill="${p.textStrong}">${escapeXml(String(stats.activeDays))}</tspan>` +
        `<tspan font-family="${FONT_SANS}" fill="${p.muted}">${escapeXml(lang === "zh" ? " 天活跃" : " active days")}</tspan>`
    );
    if (stats.peakValue > 0) {
      const peakStr = formatMetricValue(metric, stats.peakValue);
      parts.push(
        `<tspan font-family="${FONT_SANS}" fill="${p.muted}">${escapeXml(lang === "zh" ? "峰值 " : "Peak ")}</tspan>` +
          `<tspan font-family="${FONT_MONO}" font-weight="600" fill="${p.textStrong}">${escapeXml(peakStr)}</tspan>`
      );
    }
    const sep = `<tspan fill="${p.faint}">  ·  </tspan>`;
    return parts.join(sep);
  };

  if (isBento) {
    const badgeX = fmt(33 + estimateTextWidth(titleText, 13.5) + 9);
    const summaryEl = showSummary
      ? `  <text x="${rightEdge}" y="28.5" text-anchor="end" font-size="11" letter-spacing="-0.1">${buildSummaryTspans()}</text>`
      : `  <rect x="${rightEdge - 56}" y="14.5" width="56" height="19" rx="6" fill="${p.pillBg}" stroke="${p.pillBorder}" stroke-width="1"/>
  <text x="${rightEdge - 28}" y="27.5" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" font-weight="600" fill="${p.textStrong}">${escapeXml(tr.metricLabel[metric])}</text>`;

    headerSvg = `  <rect x="${padX}" y="16.5" width="3" height="14" rx="1.5" fill="${p.accent}"/>
  <text x="33" y="28.2" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${p.textStrong}">${escapeXml(titleText)}</text>
  <text x="${badgeX}" y="28" font-family="${FONT_MONO}" font-size="10.5" fill="${p.faint}">${weeks}W</text>
${summaryEl}
  <line x1="${padX}" y1="${headerBottom}" x2="${rightEdge}" y2="${headerBottom}" stroke="${p.divider}" stroke-width="1"/>`;
  } else {
    // Authentic Magpie card header: title + subtitle on left; subtle metric badge + optional summary on right
    const badgeW = Math.max(46, Math.round(estimateTextWidth(tr.metricLabel[metric], 11) + 22));
    const badgeX = rightEdge - badgeW;
    const summaryEl = showSummary
      ? `  <text x="${badgeX - 14}" y="30.5" text-anchor="end" font-size="11" letter-spacing="-0.1">${buildSummaryTspans()}</text>\n`
      : "";
    headerSvg = `  <text x="${padX}" y="25.5" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${p.textStrong}">${escapeXml(titleText)}</text>
  <text x="${padX}" y="41" font-family="${FONT_SANS}" font-size="11" fill="${p.muted}">${escapeXml(subtitleText)}</text>
${summaryEl}  <rect x="${badgeX}" y="15.5" width="${badgeW}" height="22" rx="7" fill="${p.pillActiveBg}" stroke="${p.pillBorder}" stroke-width="1"/>
  <text x="${fmt(badgeX + badgeW / 2)}" y="30" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="600" fill="${p.textStrong}">${escapeXml(tr.metricLabel[metric])}</text>`;
  }

  // Top hairline sheen for dark cards (matches Linear Bento cards)
  const sheenSvg =
    p.sheenOpacity > 0
      ? `  <line x1="12.5" y1="1.25" x2="${CARD_WIDTH - 12.5}" y2="1.25" stroke="${p.sheen}" stroke-opacity="${p.sheenOpacity}" stroke-width="1"/>`
      : "";

  // Month labels
  const monthLabels = computeMonthLabels(heatmap.days, weeks, tr.months);
  const monthsSvg = monthLabels
    .map((m) => {
      const x = fmt(effectiveGridX + m.week * step);
      return `    <text x="${x}" y="${fmt(monthY)}">${escapeXml(m.label)}</text>`;
    })
    .join("\n");

  // Weekday labels on rows 0, 2, 4, 6 (Mon, Wed, Fri, Sun) matching Magpie
  const weekdaysSvg = [0, 2, 4, 6]
    .map((row) => {
      const cy = fmt(gridY + row * step + cell / 2 + 3.4);
      return `    <text x="${padX}" y="${cy}">${escapeXml(tr.weekdays[row])}</text>`;
    })
    .join("\n");

  // Heatmap day cells
  const strokeAttr = p.cellStroke !== "none" ? ` stroke="${p.cellStroke}" stroke-width="0.6"` : "";
  const cellSizeStr = String(fmt(cell));
  const rxStr = String(fmt(cellRx));
  const cellsLines = [];
  for (let i = 0; i < heatmap.days.length; i++) {
    const day = heatmap.days[i];
    const w = Math.floor(i / 7);
    const wd = i % 7;
    const lv = stats.levels[i] ?? 0;
    const fill = p.levels[lv] || p.empty;
    const x = fmt(effectiveGridX + w * step);
    const y = fmt(gridY + wd * step);
    const tip = formatTooltip(day, lv, metric, tr, showSummary);
    cellsLines.push(
      `    <rect x="${x}" y="${y}" width="${cellSizeStr}" height="${cellSizeStr}" rx="${rxStr}" fill="${fill}"${lv === 0 ? strokeAttr : ""}><title>${escapeXml(tip)}</title></rect>`
    );
  }

  // Footer: updated label (left) + legend (right)
  let footerSvg = "";
  if (hasFooter) {
    const parts = [];
    if (showUpdated) {
      const updatedText = heatmap.updatedLabel
        ? tr.updated(heatmap.updatedLabel)
        : tr.brandOnly;
      parts.push(
        `  <text x="${effectiveGridX}" y="${fmt(footerY)}" font-family="${FONT_MONO}" font-size="9.8" fill="${p.faint}">${escapeXml(updatedText)}</text>`
      );
    }
    if (showLegend) {
      const sw = 9.5;
      const sg = 2.8;
      const moreW = Math.ceil(estimateTextWidth(tr.more, 10));
      const moreX = rightEdge;
      const boxEndX = moreX - moreW - 6;
      const boxesTotalW = 5 * sw + 4 * sg;
      const boxStartX = boxEndX - boxesTotalW;
      const lessX = boxStartX - 6;
      const boxY = fmt(footerY - sw + 1.3);
      const swatches = p.levels
        .map((hex, i) => {
          const sx = fmt(boxStartX + i * (sw + sg));
          return `    <rect x="${sx}" y="${boxY}" width="${sw}" height="${sw}" rx="2.2" fill="${hex}"${i === 0 ? strokeAttr : ""}/>`;
        })
        .join("\n");
      parts.push(`  <g font-family="${FONT_SANS}" font-size="10" fill="${p.faint}">
    <text x="${fmt(lessX)}" y="${fmt(footerY)}" text-anchor="end">${escapeXml(tr.less)}</text>
${swatches}
    <text x="${moreX}" y="${fmt(footerY)}" text-anchor="end">${escapeXml(tr.more)}</text>
  </g>`);
    }
    footerSvg = parts.join("\n");
  }

  const ariaLabel = `${titleText} (${heatmap.from} - ${heatmap.to})`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${cardH}" viewBox="0 0 ${CARD_WIDTH} ${cardH}" fill="none" role="img" aria-label="${escapeXml(ariaLabel)}">`,
    `  <title>${escapeXml(ariaLabel)}</title>`,
    `  <rect x="0.5" y="0.5" width="${CARD_WIDTH - 1}" height="${cardH - 1}" rx="12" fill="${p.cardBg}" stroke="${p.border}" stroke-width="1"/>`,
    sheenSvg,
    headerSvg,
    `  <g font-family="${FONT_SANS}" font-size="10" fill="${p.muted}">`,
    monthsSvg,
    `  </g>`,
    `  <g font-family="${FONT_SANS}" font-size="10" fill="${p.muted}">`,
    weekdaysSvg,
    `  </g>`,
    `  <g>`,
    cellsLines.join("\n"),
    `  </g>`,
    footerSvg,
    `</svg>`,
    "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export function renderBranchReadme(cfg, metrics, generatedAt) {
  const snippetBlocks = metrics
    .map((m) => {
      const label = m === "tokens" ? "Token Usage" : m === "calls" ? "Request Count" : "Usage Cost";
      const snippet = buildMarkdownSnippet(cfg, m);
      const base = buildRawBaseUrl(cfg);
      const fileBase = m === "tokens" ? "heatmap" : `heatmap-${m}`;
      return [
        `### ${label}`,
        "",
        `<picture>`,
        `  <source media="(prefers-color-scheme: dark)" srcset="./${fileBase}-dark.svg">`,
        `  <source media="(prefers-color-scheme: light)" srcset="./${fileBase}-light.svg">`,
        `  <img alt="Magpie ${m} heatmap" src="./${fileBase}-dark.svg" width="98%">`,
        `</picture>`,
        "",
        "```html",
        snippet || `<img src="${base}${fileBase}-dark.svg" alt="Magpie ${m} heatmap" width="98%">`,
        "```",
      ].join("\n");
    })
    .join("\n\n");

  return [
    "# Magpie Usage Heatmap Assets",
    "",
    "> Auto-generated by [magpie-token-heatmap](https://github.com/baihao2006/magpie-token-heatmap). Do not edit manually; this branch is updated automatically.",
    "",
    `- Last synced: \`${generatedAt}\``,
    `- Preset: \`${cfg.preset}\` · Weeks: \`${cfg.weeks}\` · Language: \`${cfg.lang}\``,
    "",
    snippetBlocks,
    "",
  ].join("\n");
}

/**
 * Render the complete map of relative file paths -> UTF-8 contents to publish for `cfg`.
 */
export function renderArtifactBundle(heatmap, cfg) {
  const metrics = Array.isArray(cfg.metrics) && cfg.metrics.length ? cfg.metrics : ["tokens"];
  const dir = normalizeDir(cfg.dir);
  const prefix = dir ? `${dir}/` : "";
  const files = new Map();

  for (const metric of metrics) {
    for (const theme of ["dark", "light"]) {
      const name = svgFilename(metric, theme);
      const svg = renderHeatmapSvg(heatmap, {
        preset: cfg.preset,
        theme,
        lang: cfg.lang,
        metric,
        title: metrics.length === 1 ? cfg.title : "",
        subtitle: metrics.length === 1 ? cfg.subtitle : "",
        showSummary: cfg.showSummary,
        showUpdated: cfg.showUpdated,
        showLegend: cfg.showLegend,
      });
      files.set(`${prefix}${name}`, svg);
    }
  }

  // Only write README.md into a dedicated orphan branch or into a non-empty `dir`
  // so we never clobber an existing repository root README.md on a shared branch.
  const canWriteReadme = cfg.writeBranchReadme && (cfg.forceOrphan || dir.length > 0);
  if (canWriteReadme) {
    files.set(`${prefix}README.md`, renderBranchReadme(cfg, metrics, heatmap.generatedAt));
  }

  return files;
}
