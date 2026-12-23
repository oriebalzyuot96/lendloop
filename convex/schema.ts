import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const category = v.union(
  v.literal("power-tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("other"),
);

export const condition = v.union(
  v.literal("like-new"),
  v.literal("good"),
  v.literal("worn"),
);

export const loanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export const notificationType = v.union(
  v.literal("loan.requested"),
  v.literal("loan.approved"),
  v.literal("loan.declined"),
  v.literal("loan.cancelled"),
  v.literal("loan.returned"),
  v.literal("loan.overdue"),
);

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    // Only ever sent to n8n, never returned to another user.
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    // Soft delete: past loans still need the tool's name.
    listed: v.boolean(),
  })
    .index("by_listed_and_category", ["listed", "category"])
    .index("by_owner_and_listed", ["ownerId", "listed"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    // Calendar days in UTC, "YYYY-MM-DD", both inclusive. They sort as text.
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
  })
    .index("by_tool_and_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_borrower_and_status", ["borrowerId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_status_and_endDate", ["status", "endDate"]),

  // Outbox. Each row is one message to one person, identified by dedupeKey.
  notifications: defineTable({
    dedupeKey: v.string(),
    loanId: v.id("loans"),
    recipientId: v.id("users"),
    type: notificationType,
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("failed"),
    ),
    attempts: v.number(),
    // When the next attempt is due. Past due and still pending means it stalled.
    dueAt: v.number(),
    sentAt: v.optional(v.number()),
    error: v.optional(v.string()),
  })
    .index("by_dedupeKey", ["dedupeKey"])
    .index("by_loan", ["loanId"])
    .index("by_status_and_dueAt", ["status", "dueAt"]),

  // Failed n8n runs, reported by the n8n error workflow.
  workflowFailures: defineTable({
    executionId: v.string(),
    workflowName: v.string(),
    failedNode: v.string(),
  }).index("by_executionId", ["executionId"]),
});
