// Pull recent runs from Garmin Connect -> data/runs.json
// Run: npm run sync   (reads GARMIN_EMAIL / GARMIN_PASSWORD from .env.local)

import { GarminConnect } from "garmin-connect";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";

const { GARMIN_EMAIL, GARMIN_PASSWORD } = process.env;
if (!GARMIN_EMAIL || !GARMIN_PASSWORD) {
  console.error("Set GARMIN_EMAIL and GARMIN_PASSWORD in .env.local");
  process.exit(1);
}

const TOKEN_DIR = "./.garmin-token";
const client = new GarminConnect({ username: GARMIN_EMAIL, password: GARMIN_PASSWORD });

async function freshLogin() {
  await client.login();
  mkdirSync(TOKEN_DIR, { recursive: true });
  client.exportTokenToFile(TOKEN_DIR); // cache token -> avoids re-login & repeated MFA
}

// Reuse cached token; fall back to login if missing/corrupt.
if (existsSync(TOKEN_DIR)) {
  try { client.loadTokenByFile(TOKEN_DIR); } catch { await freshLogin(); }
} else {
  await freshLogin();
}

// Fetch; if the cached token is stale the call 401s -> re-login once and retry.
let raw;
try {
  raw = await client.getActivities(0, 100);
} catch {
  await freshLogin();
  raw = await client.getActivities(0, 100);
}

const runs = raw
  .filter((a) => a.activityType?.typeKey?.includes("running"))
  .map((a) => ({
    id: a.activityId,
    name: a.activityName,
    date: a.startTimeLocal.slice(0, 10),
    durationMin: a.duration / 60,
    distanceKm: a.distance / 1000,
    avgHr: a.averageHR,
    maxHr: a.maxHR,
    vo2max: a.vO2MaxValue, // Garmin's own fitness estimate -> our VDOT input
    aerobicTE: a.aerobicTrainingEffect,
    gct: a.avgGroundContactTime,
    vertOsc: a.avgVerticalOscillation,
    strideLen: a.avgStrideLength,
  }));

mkdirSync("./data", { recursive: true });
writeFileSync("./data/runs.json", JSON.stringify(runs, null, 2));
console.log(`Saved ${runs.length} runs -> data/runs.json (${runs.at(-1)?.date} … ${runs[0]?.date})`);
