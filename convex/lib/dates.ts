import { ConvexError } from "convex/values";

const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_LOAN_DAYS = 30;

export function utcToday(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  // Rejects days that roll over, such as 2026-02-30.
  return !Number.isNaN(time) && utcToday(time) === value;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

export function assertLoanDates(startDate: string, endDate: string) {
  if (!isCalendarDay(startDate) || !isCalendarDay(endDate)) {
    throw new ConvexError("Choose a valid start and end date.");
  }
  if (startDate < utcToday()) {
    throw new ConvexError("The start date can't be in the past.");
  }
  if (endDate < startDate) {
    throw new ConvexError("The end date must be on or after the start date.");
  }
  if (daysBetween(startDate, endDate) + 1 > MAX_LOAN_DAYS) {
    throw new ConvexError(`A loan can last ${MAX_LOAN_DAYS} days at most.`);
  }
}
