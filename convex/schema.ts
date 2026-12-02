import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const role = v.union(v.literal("member"), v.literal("admin"));
const category = v.union(
  v.literal("power"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("bikes"),
  v.literal("other"),
);
const condition = v.union(
  v.literal("excellent"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);
const loanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
  v.literal("cancelled"),
);
const loanEvent = v.union(
  v.literal("requested"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
  v.literal("cancelled"),
);

/**
 * Relationships use `domainId` strings so the same rules engine can run in
 * tests, the local preview, and Convex. Convex document ids stay internal.
 */
export default defineSchema({
  users: defineTable({
    domainId: v.string(),
    token: v.string(),
    email: v.string(),
    name: v.string(),
    role,
    trusted: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_domain", ["domainId"])
    .index("by_token", ["token"])
    .index("by_email", ["email"]),

  tools: defineTable({
    domainId: v.string(),
    ownerId: v.string(),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    removedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_domain", ["domainId"])
    .index("by_owner", ["ownerId"]),

  loans: defineTable({
    domainId: v.string(),
    toolId: v.string(),
    borrowerId: v.string(),
    lenderId: v.string(),
    status: loanStatus,
    startDate: v.string(),
    endDate: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_domain", ["domainId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_tool", ["toolId"])
    .index("by_status", ["status"]),

  audits: defineTable({
    domainId: v.string(),
    actorId: v.string(),
    action: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    summary: v.string(),
    createdAt: v.number(),
  }).index("by_domain", ["domainId"]),

  automations: defineTable({
    domainId: v.string(),
    idempotencyKey: v.string(),
    loanId: v.optional(v.string()),
    kind: v.string(),
    status: v.string(),
    summary: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_domain", ["domainId"])
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),

  outbox: defineTable({
    domainId: v.string(),
    idempotencyKey: v.string(),
    loanId: v.string(),
    event: loanEvent,
    payload: v.string(),
    status: v.string(),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_domain", ["domainId"])
    .index("by_key", ["idempotencyKey"])
    .index("by_status", ["status"]),
});
