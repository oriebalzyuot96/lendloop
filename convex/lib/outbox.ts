import type { Infer } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { loanStatus, notificationType } from "../schema";

/**
 * Queues a message in the same transaction as the change it is about, so a
 * change can't be saved without its message, or the other way round.
 */
export async function notify(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  type: Exclude<Infer<typeof notificationType>, "loan.overdue">,
) {
  const toLender = type === "loan.requested" || type === "loan.cancelled";
  const id = await ctx.db.insert("notifications", {
    // Each of these happens at most once in a loan's life.
    dedupeKey: `${type}:${loan._id}`,
    loanId: loan._id,
    recipientId: toLender ? loan.ownerId : loan.borrowerId,
    type,
    status: "pending",
    attempts: 0,
    dueAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { id });
}

/** Closes a tool's open requests, for when it is no longer on offer. */
export async function declineOpenRequests(
  ctx: MutationCtx,
  toolId: Id<"tools">,
) {
  const pending = await ctx.db
    .query("loans")
    .withIndex("by_tool_and_status", (q) =>
      q.eq("toolId", toolId).eq("status", "pending"),
    )
    .take(500);
  for (const loan of pending) await setLoanStatus(ctx, loan, "declined");
}

export async function setLoanStatus(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  status: Exclude<Infer<typeof loanStatus>, "pending">,
) {
  await ctx.db.patch("loans", loan._id, { status });
  await notify(ctx, loan, `loan.${status}`);
}
