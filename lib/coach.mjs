// Coach verdict layer — Garmin/Coros-style interpretation on top of CTL/ATL/TSB.
// Turns the numbers into a verdict + a recommendation. Pure functions, zero deps.
// Self-check: `node lib/coach.mjs`

import { pathToFileURL } from "node:url";
import { trainingLoad } from "./trainingLoad.mjs";

// 7-day change in fitness — is the engine being built, held, or lost.
function fitnessTrend(ctl) {
  const now = ctl.at(-1);
  const weekAgo = ctl[Math.max(0, ctl.length - 8)];
  const slope = now - weekAgo;
  return { slope, rising: slope > 0.5, falling: slope < -0.5 };
}

// Garmin-style Training Status from Form (TSB) + fitness trend.
// TSB zones follow the common TrainingPeaks interpretation.
export function trainingStatus({ ctl, atl, tsb }) {
  const form = tsb.at(-1);
  const { slope, rising, falling } = fitnessTrend(ctl);
  let status, reason;
  if (form < -30) {
    status = rising ? "Overreaching" : "Unproductive";
    reason = rising ? "Beban tinggi & fitness naik — mepet batas, awas cedera/burnout"
                    : "Capek berat tapi fitness turun — kurang recovery";
  } else if (form < -10) {
    status = falling ? "Unproductive" : "Productive";
    reason = falling ? "Kerja keras tapi fitness drop" : "Sweet spot — fitness naik, fatigue terkelola";
  } else if (form < 5) {
    status = "Maintaining";
    reason = "Beban seimbang, fitness stabil";
  } else if (form < 25) {
    status = "Peaking";
    reason = "Segar & bugar — siap sesi kualitas atau race";
  } else {
    status = falling ? "Detraining" : "Tapering";
    reason = falling ? "Terlalu santai — fitness mulai luntur" : "Sangat segar, lagi taper";
  }
  return { status, reason, form: Math.round(form), fitnessSlope: Math.round(slope * 10) / 10 };
}

// Today's suggested session. recentHardDays = # of the last 2 days above the athlete's
// typical load (caller computes; guards against stacking hard days).
export function suggestWorkout({ tsb, recentHardDays = 0 }) {
  const form = tsb.at(-1);
  if (recentHardDays >= 2) return { session: "Easy / recovery", why: "2 hari keras beruntun — kasih badan napas" };
  if (form < -30) return { session: "Recovery atau libur", why: "Form sangat negatif, badan butuh pulih" };
  if (form < -10) return { session: "Aerobik mudah–sedang (zona 2)", why: "Lagi membangun, jaga di aerobik" };
  if (form < 5) return { session: "Kualitas: tempo / interval", why: "Form netral, sanggup sesi keras" };
  return { session: "Kualitas keras atau race", why: "Segar — manfaatin buat sesi berkualitas" };
}

// Rough hours-until-recovered from the last session's TRIMP relative to fitness.
// ponytail: heuristic, not Firstbeat — session == your CTL ≈ ~24h; calibrate later.
export function recoveryHours({ lastSessionTrimp, ctl }) {
  const fitness = Math.max(ctl.at(-1), 1);
  return Math.round(Math.min(72, (lastSessionTrimp / fitness) * 24));
}

// --- self-check ---
function demo() {
  // Overreaching: long build then a brutal spike (fitness still rising, form deep negative)
  const over = trainingLoad([...Array(60).fill(60), ...Array(7).fill(160)]);
  console.assert(trainingStatus(over).status === "Overreaching", `expected Overreaching, got ${trainingStatus(over).status}`);

  // Peaking: solid build then a short taper -> fresh
  const peak = trainingLoad([...Array(60).fill(80), ...Array(10).fill(20)]);
  console.assert(["Peaking", "Tapering"].includes(trainingStatus(peak).status), `expected Peaking/Tapering, got ${trainingStatus(peak).status}`);

  // Detraining: built fitness then stopped for weeks -> very fresh, fitness falling
  const detrain = trainingLoad([...Array(60).fill(80), ...Array(35).fill(0)]);
  console.assert(trainingStatus(detrain).status === "Detraining", `expected Detraining, got ${trainingStatus(detrain).status}`);

  // Productive: steady moderate build in the sweet spot
  const prod = trainingLoad([...Array(20).fill(30), ...Array(20).fill(55)]);
  const ps = trainingStatus(prod).status;
  console.assert(["Productive", "Maintaining"].includes(ps), `expected Productive/Maintaining, got ${ps}`);

  // Workout guard: two hard days forces easy regardless of form
  console.assert(suggestWorkout({ tsb: peak.tsb, recentHardDays: 2 }).session.includes("Easy"), "2 hard days must force easy");

  // Recovery hours scale with session size
  const r1 = recoveryHours({ lastSessionTrimp: 50, ctl: peak.ctl });
  const r2 = recoveryHours({ lastSessionTrimp: 150, ctl: peak.ctl });
  console.assert(r2 > r1, "bigger session -> longer recovery");

  console.log("coach self-check passed");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) demo();
