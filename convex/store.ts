import { ConvexError } from "convex/values";
import { changedRecords } from "./lib/apply";
import { PolicyError } from "./lib/types";
import type {
  AuditEvent,
  AutomationEvent,
  Loan,
  OutboxItem,
  State,
  Tool,
  User,
} from "./lib/types";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

type ReadCtx = QueryCtx | MutationCtx;

export function rethrow(error: unknown): never {
  if (error instanceof PolicyError) {
    throw new ConvexError({ code: error.code, message: error.message });
  }
  throw error;
}

export async function loadState(ctx: ReadCtx): Promise<State> {
  const [users, tools, loans, audits, automations, outbox] = await Promise.all([
    ctx.db.query("users").collect(),
    ctx.db.query("tools").collect(),
    ctx.db.query("loans").collect(),
    ctx.db.query("audits").collect(),
    ctx.db.query("automations").collect(),
    ctx.db.query("outbox").collect(),
  ]);
  return {
    users: users.map(toUser),
    tools: tools.map(toTool),
    loans: loans.map(toLoan),
    audits: audits.map(toAudit),
    automations: automations.map(toAutomation),
    outbox: outbox.map(toOutbox),
  };
}

export async function persistDiff(ctx: MutationCtx, prev: State, next: State): Promise<void> {
  for (const user of changedRecords(prev.users, next.users)) await upsertUser(ctx, user);
  for (const tool of changedRecords(prev.tools, next.tools)) await upsertTool(ctx, tool);
  for (const loan of changedRecords(prev.loans, next.loans)) await upsertLoan(ctx, loan);
  for (const audit of changedRecords(prev.audits, next.audits)) await upsertAudit(ctx, audit);
  for (const event of changedRecords(prev.automations, next.automations)) await upsertAutomation(ctx, event);
  for (const item of changedRecords(prev.outbox, next.outbox)) await upsertOutbox(ctx, item);
}

async function upsertUser(ctx: MutationCtx, user: User) {
  const doc = {
    domainId: user.id,
    token: user.token,
    email: user.email,
    name: user.name,
    role: user.role,
    trusted: user.trusted,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
  const row = await ctx.db.query("users").withIndex("by_domain", (q) => q.eq("domainId", user.id)).unique();
  if (!row) await ctx.db.insert("users", doc);
  else await ctx.db.patch("users", row._id, doc);
}

async function upsertTool(ctx: MutationCtx, tool: Tool) {
  const doc = {
    domainId: tool.id,
    ownerId: tool.ownerId,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    createdAt: tool.createdAt,
    updatedAt: tool.updatedAt,
    ...(tool.removedAt !== undefined ? { removedAt: tool.removedAt } : {}),
  };
  const row = await ctx.db.query("tools").withIndex("by_domain", (q) => q.eq("domainId", tool.id)).unique();
  if (!row) await ctx.db.insert("tools", doc);
  else await ctx.db.patch("tools", row._id, doc);
}

async function upsertLoan(ctx: MutationCtx, loan: Loan) {
  const doc = {
    domainId: loan.id,
    toolId: loan.toolId,
    borrowerId: loan.borrowerId,
    lenderId: loan.lenderId,
    status: loan.status,
    startDate: loan.startDate,
    endDate: loan.endDate,
    createdAt: loan.createdAt,
    updatedAt: loan.updatedAt,
    ...(loan.decidedAt !== undefined ? { decidedAt: loan.decidedAt } : {}),
    ...(loan.returnedAt !== undefined ? { returnedAt: loan.returnedAt } : {}),
  };
  const row = await ctx.db.query("loans").withIndex("by_domain", (q) => q.eq("domainId", loan.id)).unique();
  if (!row) await ctx.db.insert("loans", doc);
  else await ctx.db.patch("loans", row._id, doc);
}

async function upsertAudit(ctx: MutationCtx, audit: AuditEvent) {
  const doc = {
    domainId: audit.id,
    actorId: audit.actorId,
    action: audit.action,
    entityType: audit.entityType,
    entityId: audit.entityId,
    summary: audit.summary,
    createdAt: audit.createdAt,
  };
  const row = await ctx.db.query("audits").withIndex("by_domain", (q) => q.eq("domainId", audit.id)).unique();
  if (!row) await ctx.db.insert("audits", doc);
}

async function upsertAutomation(ctx: MutationCtx, event: AutomationEvent) {
  const doc = {
    domainId: event.id,
    idempotencyKey: event.idempotencyKey,
    kind: event.kind,
    status: event.status,
    summary: event.summary,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    ...(event.loanId !== undefined ? { loanId: event.loanId } : {}),
  };
  const row = await ctx.db.query("automations").withIndex("by_domain", (q) => q.eq("domainId", event.id)).unique();
  if (!row) await ctx.db.insert("automations", doc);
  else await ctx.db.patch("automations", row._id, doc);
}

async function upsertOutbox(ctx: MutationCtx, item: OutboxItem) {
  const doc = {
    domainId: item.id,
    idempotencyKey: item.idempotencyKey,
    loanId: item.loanId,
    event: item.event,
    payload: item.payload,
    status: item.status,
    attempts: item.attempts,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    ...(item.lastError !== undefined ? { lastError: item.lastError } : { lastError: undefined }),
  };
  const row = await ctx.db.query("outbox").withIndex("by_domain", (q) => q.eq("domainId", item.id)).unique();
  if (!row) await ctx.db.insert("outbox", doc);
  else await ctx.db.patch("outbox", row._id, doc);
}

function toUser(doc: Doc<"users">): User {
  return {
    id: doc.domainId,
    token: doc.token,
    email: doc.email,
    name: doc.name,
    role: doc.role,
    trusted: doc.trusted,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toTool(doc: Doc<"tools">): Tool {
  return {
    id: doc.domainId,
    ownerId: doc.ownerId,
    name: doc.name,
    category: doc.category,
    condition: doc.condition,
    description: doc.description,
    removedAt: doc.removedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toLoan(doc: Doc<"loans">): Loan {
  return {
    id: doc.domainId,
    toolId: doc.toolId,
    borrowerId: doc.borrowerId,
    lenderId: doc.lenderId,
    status: doc.status,
    startDate: doc.startDate,
    endDate: doc.endDate,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    decidedAt: doc.decidedAt,
    returnedAt: doc.returnedAt,
  };
}

function toAudit(doc: Doc<"audits">): AuditEvent {
  return {
    id: doc.domainId,
    actorId: doc.actorId,
    action: doc.action,
    entityType: doc.entityType as AuditEvent["entityType"],
    entityId: doc.entityId,
    summary: doc.summary,
    createdAt: doc.createdAt,
  };
}

function toAutomation(doc: Doc<"automations">): AutomationEvent {
  return {
    id: doc.domainId,
    idempotencyKey: doc.idempotencyKey,
    loanId: doc.loanId,
    kind: doc.kind as AutomationEvent["kind"],
    status: doc.status as AutomationEvent["status"],
    summary: doc.summary,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toOutbox(doc: Doc<"outbox">): OutboxItem {
  return {
    id: doc.domainId,
    idempotencyKey: doc.idempotencyKey,
    loanId: doc.loanId,
    event: doc.event,
    payload: doc.payload,
    status: doc.status as OutboxItem["status"],
    attempts: doc.attempts,
    lastError: doc.lastError,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}
