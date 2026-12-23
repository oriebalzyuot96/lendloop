import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireLender, requireUser } from "./lib/auth";
import { assertLoanDates, utcToday } from "./lib/dates";
import { notify, setLoanStatus } from "./lib/outbox";

const MAX_OPEN_REQUESTS = 10;

async function describe(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, lender, borrower, notifications] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    ctx.db.get("users", loan.ownerId),
    ctx.db.get("users", loan.borrowerId),
    ctx.db
      .query("notifications")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .take(5),
  ]);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    lenderName: lender?.name ?? "Former member",
    borrowerName: borrower?.name ?? "Former member",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    activity: notifications.map((n) => ({
      _id: n._id,
      type: n.type,
      status: n.status,
      at: n.sentAt ?? n._creationTime,
    })),
  };
}

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    assertLoanDates(startDate, endDate);

    const tool = await ctx.db.get("tools", toolId);
    if (!tool?.listed) throw new ConvexError("Tool not found.");
    if (tool.ownerId === user._id) {
      throw new ConvexError("You can't borrow your own tool.");
    }

    const open = await ctx.db
      .query("loans")
      .withIndex("by_borrower_and_status", (q) =>
        q.eq("borrowerId", user._id).eq("status", "pending"),
      )
      .take(MAX_OPEN_REQUESTS);
    if (open.some((loan) => loan.toolId === toolId)) {
      throw new ConvexError("You already have an open request for this tool.");
    }
    if (open.length === MAX_OPEN_REQUESTS) {
      throw new ConvexError(
        `You can have ${MAX_OPEN_REQUESTS} open requests at most.`,
      );
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      startDate,
      endDate,
      status: "pending",
    });
    const loan = await ctx.db.get("loans", loanId);
    await notify(ctx, loan!, "loan.requested");
    return loanId;
  },
});

export const respond = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, { loanId, approve }) => {
    const loan = await requireLender(ctx, loanId);
    if (loan.status !== "pending") {
      throw new ConvexError("This request was already answered.");
    }
    if (approve) {
      const today = utcToday();
      if (loan.endDate < today) {
        throw new ConvexError("These dates have passed. Decline the request.");
      }
      const approved = await ctx.db
        .query("loans")
        .withIndex("by_tool_and_status", (q) =>
          q.eq("toolId", loan.toolId).eq("status", "approved"),
        )
        .take(500);
      const clash = approved.some((other) => {
        // A late tool stays out until it is back, so count it through today.
        const until = other.endDate < today ? today : other.endDate;
        return other.startDate <= loan.endDate && loan.startDate <= until;
      });
      if (clash) {
        throw new ConvexError("The tool is already lent out on those dates.");
      }
    }
    await setLoanStatus(ctx, loan, approve ? "approved" : "declined");
  },
});

/** Only the lender can confirm that the tool is back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await requireLender(ctx, loanId);
    if (loan.status !== "approved") {
      throw new ConvexError("Only a loan in progress can be returned.");
    }
    await setLoanStatus(ctx, loan, "returned");
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get("loans", loanId);
    if (!loan || loan.borrowerId !== user._id) {
      throw new ConvexError("Loan not found.");
    }
    if (loan.status !== "pending") {
      throw new ConvexError("Only an open request can be cancelled.");
    }
    await setLoanStatus(ctx, loan, "cancelled");
  },
});

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => describe(ctx, loan)));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => describe(ctx, loan)));
  },
});

export const listAll = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    const result = await ctx.db
      .query("loans")
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...result,
      page: await Promise.all(result.page.map((loan) => describe(ctx, loan))),
    };
  },
});
