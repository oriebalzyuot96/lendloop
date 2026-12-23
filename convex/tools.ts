import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/auth";
import { declineOpenRequests } from "./lib/outbox";
import { category, condition } from "./schema";

const MAX_LISTED = 200;

const toolFields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

function clean<T extends { name: string; description: string }>(input: T): T {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > 60) {
    throw new ConvexError("The name must be 2 to 60 characters.");
  }
  if (description.length > 300) {
    throw new ConvexError("The description can be 300 characters at most.");
  }
  return { ...input, name, description };
}

async function requireOwnTool(ctx: MutationCtx, toolId: Id<"tools">) {
  const user = await requireUser(ctx);
  const tool = await ctx.db.get("tools", toolId);
  if (!tool?.listed || tool.ownerId !== user._id) {
    throw new ConvexError("Tool not found.");
  }
  return tool;
}

/**
 * Whether a tool is at home on `today`. The day comes from the caller to keep
 * queries cacheable. It only affects what is shown: approving a loan checks the
 * dates again on the server.
 */
async function isAvailable(ctx: QueryCtx, toolId: Id<"tools">, today: string) {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_and_status", (q) =>
      q.eq("toolId", toolId).eq("status", "approved"),
    )
    .take(50);
  // A late tool is still out, whatever its end date says.
  return !approved.some((loan) => loan.startDate <= today);
}

/** For visitors: available tools, and nothing that points to an owner. */
export const listPublic = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_listed_and_category", (q) => q.eq("listed", true))
      .take(MAX_LISTED);
    const available = await Promise.all(
      tools.map((t) => isAvailable(ctx, t._id, today)),
    );
    return tools
      .filter((_, i) => available[i])
      .map((t) => ({ name: t.name, category: t.category }));
  },
});

export const list = query({
  args: { category: v.optional(category), today: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_listed_and_category", (q) => {
        const listed = q.eq("listed", true);
        return args.category ? listed.eq("category", args.category) : listed;
      })
      .take(MAX_LISTED);

    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get("users", tool.ownerId);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          lenderName: owner?.name ?? "Former member",
          trustedLender: owner?.trustedLender ?? false,
          isMine: tool.ownerId === user._id,
          available: await isAvailable(ctx, tool._id, args.today),
        };
      }),
    );
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner_and_listed", (q) =>
        q.eq("ownerId", user._id).eq("listed", true),
      )
      .order("desc")
      .take(MAX_LISTED);
    return tools.map((t) => ({
      _id: t._id,
      name: t.name,
      category: t.category,
      condition: t.condition,
      description: t.description,
    }));
  },
});

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const mine = await ctx.db
      .query("tools")
      .withIndex("by_owner_and_listed", (q) =>
        q.eq("ownerId", user._id).eq("listed", true),
      )
      .take(50);
    if (mine.length === 50) {
      throw new ConvexError("You can list 50 tools at most.");
    }
    return await ctx.db.insert("tools", {
      ...clean(args),
      ownerId: user._id,
      listed: true,
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    await requireOwnTool(ctx, toolId);
    await ctx.db.patch("tools", toolId, clean(fields));
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireOwnTool(ctx, toolId);
    const approved = await ctx.db
      .query("loans")
      .withIndex("by_tool_and_status", (q) =>
        q.eq("toolId", toolId).eq("status", "approved"),
      )
      .first();
    if (approved) {
      throw new ConvexError("This tool is on loan. Mark it returned first.");
    }
    await ctx.db.patch("tools", toolId, { listed: false });
    await declineOpenRequests(ctx, toolId);
  },
});

/** Moderation: works on any tool. A loan in progress carries on. */
export const removeAsAdmin = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireAdmin(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (!tool?.listed) throw new ConvexError("Tool not found.");
    await ctx.db.patch("tools", toolId, { listed: false });
    await declineOpenRequests(ctx, toolId);
  },
});
