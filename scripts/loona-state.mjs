import { pathToFileURL } from "node:url";

// Passive diagnostic only. Never wake, renew, open media or refresh the robot.
export async function readLoona(name) {
  if (!["status", "reservation", "capabilities"].includes(name))
    throw new Error("Niedozwolony odczyt");
  const response = await fetch("http://localhost:3300/api/loona/v1/" + name, {
    method: "GET",
    signal: AbortSignal.timeout(5000),
    redirect: "error",
    cache: "no-store",
  });
  if (!response.ok) throw new Error(name + " HTTP " + response.status);
  return response.json();
}

export function inspectReadings(readings, now = Date.now()) {
  const age = readings?.age_seconds;
  const timestamp = Date.parse(readings?.time);
  // 60 s classifies the diagnostic snapshot only. It never grants control.
  const recent = (seconds) => Number.isFinite(seconds) && seconds >= 0 && seconds <= 60;
  const recentState = recent(age) && recent((now - timestamp) / 1000);
  const battery = readings?.battery;
  return {
    recentState,
    ageSeconds: age ?? null,
    reportedBattery: Number.isInteger(battery) && battery >= 0 && battery <= 100
      ? battery : null,
    batteryAgeSeconds: readings?.battery_age_seconds ?? null,
    recentBattery: recentState && Number.isInteger(battery) && battery >= 0 &&
      battery <= 100 && recent(readings?.battery_age_seconds),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3 || process.argv[2] !== "--read-only")
    throw new Error("Wymagana opcja --read-only");
  const [s, r, c] = await Promise.all(
    ["status", "reservation", "capabilities"].map(readLoona),
  );
  const summary = inspectReadings(s.readings);
  console.log(JSON.stringify({
    ...summary, phase: s.phase, drive: s.drive_state, reserved: r.phase,
    generation: r.generation, media: !!s.media, video: c.media?.video,
    movements: c.movements, head: c.pose?.head,
  }, null, 2));
  if (!summary.recentState) process.exitCode = 1;
}
