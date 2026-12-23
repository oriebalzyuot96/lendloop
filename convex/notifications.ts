import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import {
  env,
  internalAction,
  internalMutation,
  mutation,
  query,
} from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./lib/signature";

export const MAX_ATTEMPTS = 5;
const REQUEST_TIMEOUT_MS = 15_000;
const STALLED_AFTER_MS = 5 * 60 * 1000;

/** 30 seconds, 2 minutes, 8 minutes, 32 minutes. */
function backoff(attempts: number) {
  return 30_000 * 4 ** (attempts - 1);
}

/** Counts an attempt and returns only what n8n needs to send the message. */
export const claim = internalMutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    const notification = await ctx.db.get("notifications", id);
    if (notification?.status !== "pending") return null;

    const loan = await ctx.db.get("loans", notification.loanId);
    const recipient = await ctx.db.get("users", notification.recipientId);
    const tool = loan && (await ctx.db.get("tools", loan.toolId));
    if (!loan || !recipient || !tool) {
      await ctx.db.patch("notifications", id, {
        status: "failed",
        error: "The loan or its recipient no longer exists",
      });
      return null;
    }

    await ctx.db.patch("notifications", id, {
      attempts: notification.attempts + 1,
      dueAt: Date.now(),
    });
    return {
      eventId: notification.dedupeKey,
      type: notification.type,
      to: recipient.email,
      toolName: tool.name,
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

export const finish = internalMutation({
  args: { id: v.id("notifications"), error: v.optional(v.string()) },
  handler: async (ctx, { id, error }) => {
    const notification = await ctx.db.get("notifications", id);
    if (notification?.status !== "pending") return;

    if (error === undefined) {
      await ctx.db.patch("notifications", id, {
        status: "sent",
        sentAt: Date.now(),
        error: undefined,
      });
    } else if (notification.attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch("notifications", id, { status: "failed", error });
    } else {
      const delay = backoff(notification.attempts);
      await ctx.db.patch("notifications", id, {
        dueAt: Date.now() + delay,
        error,
      });
      await ctx.scheduler.runAfter(delay, internal.notifications.deliver, {
        id,
      });
    }
  },
});

export const deliver = internalAction({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    const event = await ctx.runMutation(internal.notifications.claim, { id });
    if (!event) return;

    const body = JSON.stringify(event);
    const timestamp = String(Date.now());
    let error: string | undefined;
    try {
      const response = await fetch(env.N8N_WEBHOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: await sign(
            env.LENDLOOP_TO_N8N_SECRET,
            timestamp,
            body,
          ),
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      // n8n answers 200 only after the message has gone out.
      if (response.status !== 200) error = `n8n answered ${response.status}`;
    } catch {
      error = "n8n could not be reached";
    }
    await ctx.runMutation(internal.notifications.finish, { id, error });
  },
});

/**
 * Convex runs a scheduled action at most once, so one that is cut off is never
 * retried on its own. The cron job calls this to pick those up again.
 */
export const resumeStalled = internalMutation({
  args: {},
  handler: async (ctx) => {
    const stalled = await ctx.db
      .query("notifications")
      .withIndex("by_status_and_dueAt", (q) =>
        q.eq("status", "pending").lt("dueAt", Date.now() - STALLED_AFTER_MS),
      )
      .take(100);
    for (const { _id: id, attempts } of stalled) {
      if (attempts >= MAX_ATTEMPTS) {
        await ctx.db.patch("notifications", id, {
          status: "failed",
          error: "Delivery was interrupted",
        });
      } else {
        await ctx.db.patch("notifications", id, { dueAt: Date.now() });
        await ctx.scheduler.runAfter(0, internal.notifications.deliver, { id });
      }
    }
  },
});

export const problems = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const failed = await ctx.db
      .query("notifications")
      .withIndex("by_status_and_dueAt", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(50);
    const runs = await ctx.db.query("workflowFailures").order("desc").take(20);
    return {
      notifications: failed.map((n) => ({
        _id: n._id,
        type: n.type,
        error: n.error ?? "Unknown error",
      })),
      runs: runs.map((r) => ({
        _id: r._id,
        at: r._creationTime,
        workflowName: r.workflowName,
        failedNode: r.failedNode,
        executionId: r.executionId,
      })),
    };
  },
});

export const retry = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    const notification = await ctx.db.get("notifications", id);
    // Reminders are sent by the daily n8n run, not by this outbox.
    if (
      notification?.status !== "failed" ||
      notification.type === "loan.overdue"
    ) {
      throw new ConvexError("This message can't be retried.");
    }
    await ctx.db.patch("notifications", id, {
      status: "pending",
      attempts: 0,
      dueAt: Date.now(),
      error: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, { id });
  },
});
