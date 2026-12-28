// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

export function buildNumberForAppVersion(version: string): string;

export function calendarVersion(
  value: string
): { year: number; monthDay: number; sequence: number; timestamp: number } | undefined;
export function nextCalendarVersion(previous: string, now?: Date): string;

export function verifyCalendarTransition(previous: string, version: string, now?: Date): void;
export function calendarReleaseDate(value: string): string | undefined;
