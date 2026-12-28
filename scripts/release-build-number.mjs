// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

const dayMilliseconds = 86_400_000;
const calendarEpoch = Date.UTC(2026, 0, 1);

// Numeric MDD (no leading zero), real Gregorian dates, 1–99 per day.
export function calendarVersion(value) {
  const match = /^([1-9]\d{3})\.([1-9]\d{2,3})\.([1-9]\d?)$/.exec(value);
  if (!match) return undefined;
  const [, yearText, dateText, sequenceText] = match;
  const year = Number(yearText);
  const monthDay = Number(dateText);
  const month = Math.floor(monthDay / 100);
  const day = monthDay % 100;
  const sequence = Number(sequenceText);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  if (
    year < 2026 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return undefined;
  return { year, monthDay, sequence, timestamp };
}

export function buildNumberForAppVersion(version) {
  const calendar = calendarVersion(version);
  if (calendar)
    return String(
      1_000_000 + ((calendar.timestamp - calendarEpoch) / dayMilliseconds) * 100 + calendar.sequence
    );
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/.test(version)) {
    throw new Error("Invalid stable release version");
  }
  const [major, minor, patch] = version.split(".").map(Number);
  // Years are reserved for CalVer; invalid calendar versions cannot fall back.
  if (major >= 2026) throw new Error("Invalid calendar release version");
  const build = major * 1_000_000 + minor * 10_000 + patch * 100;
  if (!Number.isSafeInteger(build) || build <= 0) throw new Error("Invalid release build number");
  return String(build);
}

function torontoCalendarPrefix(now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Toronto",
      year: "numeric",
      month: "numeric",
      day: "numeric"
    })
      .formatToParts(now)
      .map(({ type, value }) => [type, value])
  );
  return `${parts.year}.${Number(parts.month) * 100 + Number(parts.day)}`;
}

export function nextCalendarVersion(previous, now = new Date()) {
  const prefix = torontoCalendarPrefix(now);
  const first = calendarVersion(`${prefix}.1`);
  const prior = calendarVersion(previous);
  if (!first || (prior && first.timestamp < prior.timestamp))
    throw new Error("Invalid release calendar date");
  const sequence = prior && first.timestamp === prior.timestamp ? prior.sequence + 1 : 1;
  if (sequence > 99) throw new Error("Daily release sequence exhausted");
  return `${prefix}.${sequence}`;
}

// A prepared calendar release may finish after midnight; its tag and artifacts
// remain immutable. Validate chronology and sequence, not the wall-clock day.
export function verifyCalendarTransition(previous, version, now = new Date()) {
  const prior = calendarVersion(previous);
  const candidate = calendarVersion(version);
  const today = calendarVersion(`${torontoCalendarPrefix(now)}.1`);
  if (
    !candidate ||
    !today ||
    candidate.timestamp > today.timestamp ||
    (prior && candidate.timestamp < prior.timestamp)
  ) {
    throw new Error("Invalid release calendar date");
  }
  const sequence = prior && candidate.timestamp === prior.timestamp ? prior.sequence + 1 : 1;
  if (candidate.sequence !== sequence) throw new Error("Invalid daily release sequence");
}

export function calendarReleaseDate(value) {
  const calendar = calendarVersion(value);
  return calendar ? new Date(calendar.timestamp).toISOString().slice(0, 10) : undefined;
}
