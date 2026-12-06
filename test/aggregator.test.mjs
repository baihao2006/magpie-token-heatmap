import assert from "node:assert/strict";
import test from "node:test";
import {
  computeDataHash,
  computeHeatmapRange,
  computeLevelClassifier,
  createDayAccumulator,
  parseIsoDate,
} from "../src/aggregator.mjs";
import { DEFAULT_CONFIG } from "../src/config.mjs";

test("computeHeatmapRange starts on Monday (weeks - 1) full weeks before current week", () => {
  // 2026-12-07 is a Monday
  const mon = computeHeatmapRange("2026-12-07", 53);
  assert.equal(mon.to, "2026-12-07");
  assert.equal(parseIsoDate(mon.from).getUTCDay(), 1); // Monday
  const daysMon = Math.round((mon.endDate - mon.startDate) / 86_400_000) + 1;
  assert.equal(daysMon, 52 * 7 + 1); // 365 days

  // 2026-12-13 is a Sunday (end of 53rd week)
  const sun = computeHeatmapRange("2026-12-13", 53);
  assert.equal(sun.from, mon.from);
  const daysSun = Math.round((sun.endDate - sun.startDate) / 86_400_000) + 1;
  assert.equal(daysSun, 53 * 7); // 371 days
});

test("computeLevelClassifier matches Magpie sessLevels for empty, <8, and >=8 active days", () => {
  const empty = computeLevelClassifier([0, 0, 0]);
  assert.deepEqual([empty(0), empty(10)], [0, 0]);

  // < 8 non-zero days: proportional ceil(4 * v / most - 1e-9)
  const sparse = computeLevelClassifier([0, 100, 250, 500, 1000]);
  assert.equal(sparse(0), 0);
  assert.equal(sparse(100), 1);
  assert.equal(sparse(250), 1);
  assert.equal(sparse(251), 2);
  assert.equal(sparse(500), 2);
  assert.equal(sparse(750), 3);
  assert.equal(sparse(1000), 4);

  // >= 8 non-zero days: quartiles q(0.25), q(0.5), q(0.75) with top = max
  const vals = [10, 20, 30, 40, 50, 60, 70, 80];
  const dense = computeLevelClassifier(vals);
  // floor(0.25*8)=2 -> 30, floor(0.5*8)=4 -> 50, floor(0.75*8)=6 -> 70, top=80
  assert.equal(dense(0), 0);
  assert.equal(dense(10), 1);
  assert.equal(dense(30), 1);
  assert.equal(dense(40), 2);
  assert.equal(dense(50), 2);
  assert.equal(dense(60), 3);
  assert.equal(dense(70), 3);
  assert.equal(dense(80), 4);

  // Tied non-zero values: v >= top maps to level 4 (matches Magpie usage/page.js verbatim)
  const tied = computeLevelClassifier([50, 50, 50, 50, 50, 50, 50, 50]);
  assert.equal(tied(50), 4);
});

test("createDayAccumulator respects includeCache toggle, timezone, streaks, and out-of-range rows", () => {
  const now = new Date("2026-12-07T02:00:00+08:00");
  const accWith = createDayAccumulator({ weeks: 4, includeCache: true, timezone: "Asia/Shanghai", now });
  const accWithout = createDayAccumulator({ weeks: 4, includeCache: false, timezone: "Asia/Shanghai", now });

  const sample = [
    // In Asia/Shanghai this is 2026-12-07 00:30 (even though UTC is 2026-12-06 16:30)
    { time: "2026-12-06T16:30:00Z", input: 100, output: 50, cacheRead: 1000, cacheWrite: 200, cost: 0.12 },
    { time: "2026-12-06T10:00:00+08:00", input: 500, output: 100, cacheRead: 0, cacheWrite: 0, cost: 0.25 },
    { time: "2020-01-01T00:00:00Z", input: 999999, output: 0, cacheRead: 0, cacheWrite: 0, cost: 99 },
  ];
  for (const r of sample) {
    accWith.add(r);
    accWithout.add(r);
  }

  const hWith = accWith.finalize();
  const hWithout = accWithout.finalize();

  assert.equal(hWith.statsByMetric.tokens.total, 1950);
  assert.equal(hWith.statsByMetric.tokens.activeDays, 2);
  assert.equal(hWith.statsByMetric.tokens.currentStreak, 2);
  assert.equal(hWith.statsByMetric.tokens.peakDate, "2026-12-07");
  assert.equal(hWith.statsByMetric.calls.total, 2);
  assert.equal(hWith.statsByMetric.cost.total, 0.37);

  assert.equal(hWithout.statsByMetric.tokens.total, 750);
  assert.equal(hWithout.statsByMetric.tokens.peakDate, "2026-12-06");
});

test("computeDataHash ignores wall-clock generatedAt/updatedLabel but reflects data or preset changes", () => {
  const build = (timeLabel, tokens) => {
    const acc = createDayAccumulator({
      weeks: 4,
      timezone: "UTC",
      now: new Date(`2026-12-07T${timeLabel}Z`),
    });
    acc.add({ time: "2026-12-07T01:00:00Z", input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
    return acc.finalize();
  };

  const h1 = build("02:00:00", 1000);
  const h2 = build("09:45:00", 1000);
  const h3 = build("09:45:00", 1001);

  assert.equal(computeDataHash(h1, DEFAULT_CONFIG), computeDataHash(h2, DEFAULT_CONFIG));
  assert.notEqual(computeDataHash(h1, DEFAULT_CONFIG), computeDataHash(h3, DEFAULT_CONFIG));
  assert.notEqual(
    computeDataHash(h1, { ...DEFAULT_CONFIG, preset: "bento" }),
    computeDataHash(h1, { ...DEFAULT_CONFIG, preset: "magpie" })
  );
});
