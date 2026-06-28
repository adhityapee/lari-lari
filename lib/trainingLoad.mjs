// Core training-load math — our own version of Strava's paid Fitness/Fatigue/Form.
// Pure functions, zero deps. Self-check: `node lib/trainingLoad.mjs`
//
// Model: per-run Banister TRIMP -> daily load -> CTL/ATL/TSB exponential averages
// (the same TrainingPeaks-style model Strava paywalls as "Fitness & Freshness").

import { pathToFileURL } from "node:url";

// ponytail: HRmax/HRrest are calibration knobs, not constants — real hearts vary.
// Defaults are rough (220-age ish); override per athlete via opts.
export const DEFAULT_HRMAX = 190;
export const DEFAULT_HRREST = 60;

// Banister TRIMP for one activity. Needs minutes + average HR.
// Men: factor 0.64, exp 1.92.  Women: 0.86, 1.67.
export function trimp({ durationMin, avgHr }, { hrMax = DEFAULT_HRMAX, hrRest = DEFAULT_HRREST, sex = "M" } = {}) {
  if (!durationMin || !avgHr) return 0;
  const hrr = Math.min(1, Math.max(0, (avgHr - hrRest) / (hrMax - hrRest)));
  const k = sex === "F" ? { a: 0.86, b: 1.67 } : { a: 0.64, b: 1.92 };
  return durationMin * hrr * k.a * Math.exp(k.b * hrr);
}

// Exponentially weighted average over a daily series (TrainingPeaks impulse-response).
export function ewmaSeries(dailyLoads, timeConstantDays) {
  const alpha = 1 - Math.exp(-1 / timeConstantDays);
  let prev = 0;
  return dailyLoads.map((load) => (prev = prev + alpha * (load - prev)));
}

// Fitness (CTL, 42d), Fatigue (ATL, 7d), Form (TSB = yesterday's fitness − fatigue).
export function trainingLoad(dailyLoads) {
  const ctl = ewmaSeries(dailyLoads, 42);
  const atl = ewmaSeries(dailyLoads, 7);
  const tsb = dailyLoads.map((_, i) => (i === 0 ? 0 : ctl[i - 1] - atl[i - 1]));
  return { ctl, atl, tsb };
}

// Build a continuous daily-load array from activities, filling rest days with 0.
// activities: [{ date: 'YYYY-MM-DD', durationMin, avgHr }]
export function dailyLoadsFromActivities(activities, opts) {
  if (activities.length === 0) return { days: [], loads: [] };
  const byDay = new Map();
  for (const a of activities) byDay.set(a.date, (byDay.get(a.date) || 0) + trimp(a, opts));
  const sorted = [...byDay.keys()].sort();
  const end = new Date(sorted[sorted.length - 1]);
  const days = [];
  const loads = [];
  for (let d = new Date(sorted[0]); d <= end; d.setDate(d.getDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    days.push(key);
    loads.push(byDay.get(key) || 0);
  }
  return { days, loads };
}

// --- self-check ---
function demo() {
  const approx = (a, b, tol = 0.1) => Math.abs(a - b) <= tol;

  // TRIMP rises with effort
  console.assert(trimp({ durationMin: 30, avgHr: 170 }) > trimp({ durationMin: 30, avgHr: 120 }), "TRIMP must rise with HR");

  // Steady load: fitness ≈ fatigue ≈ load, form ≈ 0
  const { ctl, atl, tsb } = trainingLoad(Array(400).fill(50));
  console.assert(approx(ctl.at(-1), 50), `CTL converge, got ${ctl.at(-1)}`);
  console.assert(approx(atl.at(-1), 50), `ATL converge, got ${atl.at(-1)}`);
  console.assert(Math.abs(tsb.at(-1)) < 0.1, `TSB ~0 steady, got ${tsb.at(-1)}`);

  // Taper (train then rest): fatigue drops below fitness -> form positive (fresh)
  const t = trainingLoad([...Array(60).fill(80), ...Array(14).fill(0)]);
  console.assert(t.tsb.at(-1) > 0 && t.atl.at(-1) < t.ctl.at(-1), `taper -> positive form, got ${t.tsb.at(-1)}`);

  // Overload block: ramp up -> fatigue above fitness -> form negative (buried)
  const b = trainingLoad([...Array(42).fill(40), ...Array(10).fill(120)]);
  console.assert(b.tsb.at(-1) < 0, `overload -> negative form, got ${b.tsb.at(-1)}`);

  // Rest days get filled with 0 load
  const { loads } = dailyLoadsFromActivities([
    { date: "2026-06-01", durationMin: 40, avgHr: 150 },
    { date: "2026-06-03", durationMin: 30, avgHr: 140 },
  ]);
  console.assert(loads.length === 3 && loads[1] === 0, "rest day must fill with 0");

  console.log("trainingLoad self-check passed");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) demo();
