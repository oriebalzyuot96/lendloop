import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { currentUser, requireAdmin } from "./lib/auth";

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    return user && { name: user.name, role: user.role };
  },
});

/** Creates or refreshes the signed-in user from their verified Clerk token. */
export const sync = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Please sign in first.");
    if (!identity.email) {
      throw new ConvexError("Your account needs an email address.");
    }
    const profile = {
      name: (identity.name?.trim() || "Neighbor").slice(0, 80),
      email: identity.email,
    };
    const existing = await currentUser(ctx);
    if (!existing) {
      await ctx.db.insert("users", {
        ...profile,
        tokenIdentifier: identity.tokenIdentifier,
        role: "user",
        trustedLender: false,
      });
    } else if (
      existing.name !== profile.name ||
      existing.email !== profile.email
    ) {
      await ctx.db.patch("users", existing._id, profile);
    }
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").take(200);
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get("users", userId))) {
      throw new ConvexError("User not found.");
    }
    await ctx.db.patch("users", userId, { trustedLender: trusted });
  },
});

/**
 * Not callable from the app. The first admin is appointed by someone with
 * access to the deployment: npx convex run users:setRole
 */
export const setRole = internalMutation({
  args: {
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
  },
  handler: async (ctx, { email, role }) => {
    for await (const user of ctx.db.query("users")) {
      if (user.email === email) {
        await ctx.db.patch("users", user._id, { role });
        return;
      }
    }
    throw new ConvexError(
      "No user has that email. They must sign in once first.",
    );
  },
});
