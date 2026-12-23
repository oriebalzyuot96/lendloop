import type { Infer } from "convex/values";
import type {
  category,
  condition,
  loanStatus,
  notificationType,
} from "@/convex/schema";

export type Category = Infer<typeof category>;
export type Condition = Infer<typeof condition>;
export type LoanStatus = Infer<typeof loanStatus>;

export const categories: Record<Category, string> = {
  "power-tools": "Power tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  other: "Other",
};

export const conditions: Record<Condition, string> = {
  "like-new": "Like new",
  good: "Good",
  worn: "Worn, works fine",
};

export const loanStatuses: Record<LoanStatus, string> = {
  pending: "Waiting for an answer",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
  returned: "Returned",
};

export const messages: Record<Infer<typeof notificationType>, string> = {
  "loan.requested": "Request sent to the lender",
  "loan.approved": "Borrower told it was approved",
  "loan.declined": "Borrower told it was declined",
  "loan.cancelled": "Lender told it was cancelled",
  "loan.returned": "Borrower told it was returned",
  "loan.overdue": "Overdue reminder to the borrower",
};

const day = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function formatDates(start: string, end: string) {
  return day.formatRange(new Date(start), new Date(end));
}

export function formatTime(ms: number) {
  return new Date(ms).toLocaleString("en", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
