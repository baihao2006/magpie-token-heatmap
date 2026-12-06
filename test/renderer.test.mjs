import assert from "node:assert/strict";
import test from "node:test";
import { createDayAccumulator } from "../src/aggregator.mjs";
import { DEFAULT_CONFIG } from "../src/config.mjs";
import {
  formatCompactNumber,
  mixSrgbHex,
  PALETTES,
  renderArtifactBundle,
  renderHeatmapSvg,
} from "../src/renderer.mjs";

function makeSampleHeatmap() {
  const acc = createDayAccumulator({
    weeks: 53,
    timezone: "Asia/Shanghai",
    now: new Date("2026-12-07T02:00:00+08:00"),
  });
  const dates = [
    ["2026-06-22", 12_000, 0.5],
    ["2026-07-27", 45_000, 1.2],
    ["2026-09-18", 90_000, 2.3],
    ["2026-10-12", 500_000, 8.9],
    ["2026-10-19", 1_500_000, 14.5],
    ["2026-11-02", 4_200_000, 22.0],
    ["2026-11-20", 12_000_000, 44.12],
    ["2026-12-07", 25_000_000, 88.88],
  ];
  for (const [d, tok, cost] of dates) {
    acc.add({ time: `${d}T12:00:00+08:00`, input: tok, output: 0, cacheRead: 0, cacheWrite: 0, cost });
  }
  return acc.finalize();
}

test("mixSrgbHex matches CSS color-mix(in srgb, accent P%, base)", () => {
  assert.equal(mixSrgbHex("#a5b4fc", 0, "#2d2d33"), "#2d2d33");
  assert.equal(mixSrgbHex("#a5b4fc", 0.22, "#2d2d33"), "#474b5f");
  assert.equal(mixSrgbHex("#a5b4fc", 1, "#2d2d33"), "#a5b4fc");
  assert.equal(PALETTES.magpie.dark.levels[1], "#474b5f");
  assert.equal(PALETTES.bento.dark.cardBg, "#0f131a");
  assert.equal(PALETTES.bento.light.cardBg, "#ffffff");
});

test("formatCompactNumber formats K/M/B/T cleanly", () => {
  assert.equal(formatCompactNumber(0), "0");
  assert.equal(formatCompactNumber(999), "999");
  assert.equal(formatCompactNumber(1500), "1.5K");
  assert.equal(formatCompactNumber(12_340_000), "12.3M");
  assert.equal(formatCompactNumber(125_000_000), "125M");
  assert.equal(formatCompactNumber(1_250_000_000), "1.25B");
});

test("renderHeatmapSvg emits valid SVG without CSS color-mix, respects privacy and XML escaping", () => {
  const hm = makeSampleHeatmap();
  const darkBento = renderHeatmapSvg(hm, {
    preset: "bento",
    theme: "dark",
    lang: "zh",
    metric: "tokens",
    title: 'My <Tokens> & "AI"',
    showSummary: true,
    showUpdated: true,
    showLegend: true,
  });

  assert.ok(darkBento.startsWith("<svg "));
  assert.ok(darkBento.trim().endsWith("</svg>"));
  assert.ok(darkBento.includes('width="880"'));
  assert.ok(!darkBento.includes("color-mix("));
  assert.ok(!darkBento.includes("<script"));
  assert.ok(darkBento.includes("My &lt;Tokens&gt; &amp; &quot;AI&quot;"));
  // Never expose dollar cost on a tokens card
  assert.ok(!darkBento.includes("$"));
  assert.ok(!darkBento.includes("88.88"));
  assert.ok(darkBento.includes("周一"));
  assert.ok(darkBento.includes("少"));
  assert.ok(darkBento.includes("多"));
  assert.ok(darkBento.includes("43.3M"));

  // Minimal privacy mode: hide exact numbers even inside <title> tooltips
  const minimal = renderHeatmapSvg(hm, {
    preset: "magpie",
    theme: "light",
    lang: "en",
    metric: "tokens",
    showSummary: false,
    showUpdated: false,
    showLegend: true,
  });
  assert.ok(!minimal.includes("25M"));
  assert.ok(!minimal.includes("43.3M"));
  assert.ok(minimal.includes("2026-12-07 · Level 4"));
  assert.ok(minimal.includes("Less"));
  assert.ok(minimal.includes("More"));
  assert.ok(minimal.includes("Mon"));
});

test("renderArtifactBundle respects dir prefix and never overwrites root README on non-orphan shared branch", () => {
  const hm = makeSampleHeatmap();

  const orphanRoot = renderArtifactBundle(hm, {
    ...DEFAULT_CONFIG,
    repo: "u/r",
    forceOrphan: true,
    dir: "",
    writeBranchReadme: true,
  });
  assert.deepEqual([...orphanRoot.keys()].sort(), ["README.md", "heatmap-dark.svg", "heatmap-light.svg"]);

  const sharedRoot = renderArtifactBundle(hm, {
    ...DEFAULT_CONFIG,
    repo: "u/r",
    branch: "main",
    forceOrphan: false,
    dir: "",
    writeBranchReadme: true,
  });
  assert.deepEqual([...sharedRoot.keys()].sort(), ["heatmap-dark.svg", "heatmap-light.svg"]);

  const sharedSubdir = renderArtifactBundle(hm, {
    ...DEFAULT_CONFIG,
    repo: "u/r",
    branch: "main",
    forceOrphan: false,
    dir: "assets/heatmap",
    metrics: ["tokens", "calls"],
    writeBranchReadme: true,
  });
  assert.deepEqual([...sharedSubdir.keys()].sort(), [
    "assets/heatmap/README.md",
    "assets/heatmap/heatmap-calls-dark.svg",
    "assets/heatmap/heatmap-calls-light.svg",
    "assets/heatmap/heatmap-dark.svg",
    "assets/heatmap/heatmap-light.svg",
  ]);
});
