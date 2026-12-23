import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { daysBetween, isCalendarDay } from "./lib/dates";

const BATCH = 200;

function reminderKey(loanId: string, day: string) {
  return `loan.overdue:${loanId}:${day}`;
}

/** Overdue loans whose borrower has not been reminded yet on that day. */
export const due = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const reminders = [];
    const overdue = ctx.db
      .query("loans")
      .withIndex("by_status_and_endDate", (q) =>
        q.eq("status", "approved").lt("endDate", today),
      );
    for await (const loan of overdue) {
      const key = reminderKey(loan._id, today);
      const existing = await ctx.db
        .query("notifications")
        .withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", key))
        .unique();
      if (existing?.status === "sent") continue;

      const borrower = await ctx.db.get("users", loan.borrowerId);
      const tool = await ctx.db.get("tools", loan.toolId);
      if (!borrower || !tool) continue;
      reminders.push({
        reminderKey: key,
        to: borrower.email,
        toolName: tool.name,
        dueDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
      });
      if (reminders.length === BATCH) break;
    }
    return reminders;
  },
});

/**
 * Saves what happened to a reminder. Repeating a call changes nothing: there is
 * one row per loan per day, and "sent" is final.
 */
export const record = internalMutation({
  args: {
    reminderKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  handler: async (ctx, { reminderKey: key, status }) => {
    const [type, rawLoanId, day, ...rest] = key.split(":");
    const loanId = ctx.db.normalizeId("loans", rawLoanId ?? "");
    if (
      type !== "loan.overdue" ||
      !loanId ||
      !isCalendarDay(day ?? "") ||
      rest.length
    ) {
      return "unknown";
    }
    const loan = await ctx.db.get("loans", loanId);
    if (!loan) return "unknown";

    const existing = await ctx.db
      .query("notifications")
      .withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", key))
      .unique();
    if (existing?.status === "sent") return "duplicate";

    const now = Date.now();
    const outcome = {
      status,
      attempts: (existing?.attempts ?? 0) + 1,
      dueAt: now,
      sentAt: status === "sent" ? now : undefined,
      error:
        status === "failed" ? "n8n could not send the reminder" : undefined,
    };
    if (existing) {
      await ctx.db.patch("notifications", existing._id, outcome);
    } else {
      await ctx.db.insert("notifications", {
        ...outcome,
        dedupeKey: key,
        loanId,
        recipientId: loan.borrowerId,
        type: "loan.overdue",
      });
    }
    return "recorded";
  },
});

export const recordWorkflowFailure = internalMutation({
  args: {
    executionId: v.string(),
    workflowName: v.string(),
    failedNode: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("workflowFailures")
      .withIndex("by_executionId", (q) => q.eq("executionId", args.executionId))
      .unique();
    if (!existing) await ctx.db.insert("workflowFailures", args);
  },
});
