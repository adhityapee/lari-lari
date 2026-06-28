// Turn data/runs.json into the dashboard verdict + weekly pace menu, printed to console.
// Run: npm run report   (after npm run sync)

import { readFileSync } from "node:fs";
import { dailyLoadsFromActivities, trainingLoad, trimp } from "./lib/trainingLoad.mjs";
import { trainingStatus, suggestWorkout, recoveryHours } from "./lib/coach.mjs";
import { weeklyPlan } from "./lib/vdot.mjs";

let runs;
try {
  runs = JSON.parse(readFileSync("./data/runs.json", "utf8"));
} catch {
  console.log("No data/runs.json — run `npm run sync` first.");
  process.exit(0);
}
if (runs.length === 0) {
  console.log("No runs found. Run `npm run sync`.");
  process.exit(0);
}

runs.sort((a, b) => a.date.localeCompare(b.date)); // oldest -> newest

// --- Training load (Fitness / Fatigue / Form) ---
const { loads } = dailyLoadsFromActivities(runs);
const { ctl, atl, tsb } = trainingLoad(loads);

// --- Coach verdict ---
const status = trainingStatus({ ctl, atl, tsb });
const last = runs.at(-1);
const recovery = recoveryHours({ lastSessionTrimp: trimp(last), ctl });
const active = loads.filter(Boolean);
const avgLoad = active.length ? active.reduce((s, x) => s + x, 0) / active.length : 0;
const recentHardDays = loads.slice(-2).filter((l) => l > avgLoad * 1.3).length;
const suggestion = suggestWorkout({ tsb, recentHardDays });

// --- VDOT from Garmin's own VO2max (latest run that has one) ---
const vo2 = [...runs].reverse().find((r) => r.vo2max)?.vo2max;

const r1 = (n) => Math.round(n);
console.log(`\n=== LARI-LARI — ${runs.length} lari (${runs[0].date} … ${last.date}) ===\n`);
console.log(`Fitness (CTL): ${r1(ctl.at(-1))}   Fatigue (ATL): ${r1(atl.at(-1))}   Form (TSB): ${r1(tsb.at(-1))}`);
console.log(`Status: ${status.status} — ${status.reason}`);
console.log(`Recovery: ~${recovery} jam sampai segar`);
console.log(`Saran hari ini: ${suggestion.session}  (${suggestion.why})\n`);

if (vo2) {
  console.log(`VDOT (VO2max Garmin): ${vo2}`);
  console.log(`Menu mingguan:`);
  for (const [day, { pace }] of Object.entries(weeklyPlan(vo2))) {
    console.log(`  ${day.padEnd(8)} ${pace}`);
  }
} else {
  console.log("Belum ada VO2max di data Garmin (butuh lari outdoor pakai HR). Menu pace nyusul.");
}
console.log("");
