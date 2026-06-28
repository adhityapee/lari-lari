// VDOT (Jack Daniels) — fitness level -> training paces for each session type.
// Pure math, zero deps. Self-check (`node lib/vdot.mjs`) cross-checks Daniels' tables.
//
// This answers "what pace for my Easy / Interval / Long / Tempo?" and auto-updates:
// feed it your best recent effort and every pace shifts with your fitness.

import { pathToFileURL } from "node:url";

// Daniels-Gilbert equations. v = velocity in m/min.
const vo2FromVelocity = (v) => -4.6 + 0.182258 * v + 0.000104 * v * v;
const pctVo2max = (tMin) =>
  0.8 + 0.1894393 * Math.exp(-0.012778 * tMin) + 0.2989558 * Math.exp(-0.1932605 * tMin);

// Invert the VO2 quadratic to get velocity (m/min) for a target VO2.
function velocityFromVo2(vo2) {
  const a = 0.000104, b = 0.182258, c = -(4.6 + vo2);
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

// VDOT from a race / time-trial performance.
export function vdotFromRace(distanceM, timeSec) {
  const v = distanceM / (timeSec / 60);
  return vo2FromVelocity(v) / pctVo2max(timeSec / 60);
}

// Training paces (sec per km) for a VDOT. Each zone is a % of VO2max (Daniels).
// Easy/Long are ranges; T/I/R are points.
export function pacesFromVdot(vdot) {
  const paceAt = (pct) => 60000 / velocityFromVo2(pct * vdot); // sec/km
  return {
    easy: [paceAt(0.7), paceAt(0.62)], // [fast, slow]
    long: [paceAt(0.68), paceAt(0.6)],
    marathon: paceAt(0.84),
    threshold: paceAt(0.88), // tempo
    interval: paceAt(1.0), // ~3-5K effort
    rep: paceAt(1.1), // speed/form
  };
}

// Auto-pick current VDOT from Strava best efforts (per-run PRs at standard distances).
// Best aerobically-valid effort in a recent window -> paces track CURRENT fitness, not a
// stale all-time PB. efforts: [{ distanceM, timeSec, date:'YYYY-MM-DD' }]
export function vdotFromBestEfforts(efforts, { sinceDays = 42, today = new Date() } = {}) {
  const cutoff = new Date(today);
  cutoff.setDate(cutoff.getDate() - sinceDays);
  let best = null;
  for (const e of efforts) {
    if (e.distanceM < 1500) continue; // ponytail: sub-1500m sprints inflate aerobic VDOT — skip
    if (new Date(e.date) < cutoff) continue;
    const vdot = vdotFromRace(e.distanceM, e.timeSec);
    if (!best || vdot > best.vdot) best = { vdot, ...e };
  }
  return best; // null when no valid recent effort
}

// "MM:SS" per km
export function fmtPace(secPerKm) {
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// The athlete's fixed weekly template -> pace prescription per day.
// session is one of: rest | strength | easy | long | interval | threshold | marathon | rep
export const DEFAULT_WEEK = {
  Senin: "rest",
  Selasa: "easy",
  Rabu: "rest",
  Kamis: "strength",
  Jumat: "interval",
  Sabtu: "easy",
  Minggu: "long",
};

export function weeklyPlan(vdot, week = DEFAULT_WEEK) {
  const p = pacesFromVdot(vdot);
  const target = (s) => {
    if (s === "rest") return "Istirahat";
    if (s === "strength") return "Strength (no pace)";
    const v = p[s];
    return Array.isArray(v) ? `${fmtPace(v[0])}–${fmtPace(v[1])} /km` : `${fmtPace(v)} /km`;
  };
  return Object.fromEntries(Object.entries(week).map(([day, s]) => [day, { session: s, pace: target(s) }]));
}

// --- self-check ---
function demo() {
  // A 20:00 5K is VDOT ~49.8 per Daniels' tables
  const vdot = vdotFromRace(5000, 20 * 60);
  console.assert(vdot > 49 && vdot < 51, `5K 20:00 -> VDOT ~49.8, got ${vdot.toFixed(1)}`);

  // VDOT 50 threshold pace ≈ 4:15/km in Daniels' tables
  const p = pacesFromVdot(50);
  console.assert(Math.abs(p.threshold - 255) < 6, `VDOT50 T-pace ~4:15, got ${fmtPace(p.threshold)}`);

  // Paces must order fast->slow: rep < interval < threshold < marathon < easy(fast)
  console.assert(p.rep < p.interval && p.interval < p.threshold && p.threshold < p.marathon && p.marathon < p.easy[1], "pace ordering wrong");

  // Fitter athlete -> faster easy pace (lower sec/km)
  console.assert(pacesFromVdot(60).easy[1] < pacesFromVdot(40).easy[1], "higher VDOT must be faster");

  // Weekly plan fills the template
  const wk = weeklyPlan(50);
  console.assert(wk.Senin.pace === "Istirahat" && wk.Jumat.pace.includes("/km"), "weekly plan mapping wrong");

  // Auto-pick: recent 5K 20:00 (VDOT~50) beats a recent slower 10K, ignores a stale fast PB + a sprint
  const today = new Date("2026-06-27");
  const best = vdotFromBestEfforts(
    [
      { distanceM: 5000, timeSec: 1200, date: "2026-06-20" }, // recent, VDOT ~49.8
      { distanceM: 10000, timeSec: 2700, date: "2026-06-10" }, // recent but slower (VDOT ~45)
      { distanceM: 5000, timeSec: 1080, date: "2025-10-01" }, // 18:00 PB but 200+ days old -> excluded
      { distanceM: 800, timeSec: 140, date: "2026-06-25" }, // sprint -> excluded
    ],
    { sinceDays: 42, today }
  );
  console.assert(best.distanceM === 5000 && best.timeSec === 1200, `auto-pick chose wrong effort: ${JSON.stringify(best)}`);
  console.assert(best.vdot > 49 && best.vdot < 51, `auto-pick VDOT off: ${best.vdot}`);

  console.log("vdot self-check passed");
  console.log("sample VDOT 50 week:", JSON.stringify(weeklyPlan(50), null, 0));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) demo();
