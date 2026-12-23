import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export async function currentUser(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier),
    )
    .unique();
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await currentUser(ctx);
  if (!user) throw new ConvexError("Please sign in first.");
  return user;
}

export async function requireAdmin(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError("Only admins can do that.");
  return user;
}

/** The loan, if the signed-in user is the one lending the tool. */
export async function requireLender(ctx: MutationCtx, loanId: Id<"loans">) {
  const user = await requireUser(ctx);
  const loan = await ctx.db.get("loans", loanId);
  // Same message whether it is missing or not theirs, so ids can't be probed.
  if (!loan || loan.ownerId !== user._id) {
    throw new ConvexError("Loan not found.");
  }
  return loan;
}
