import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { applyAutomation } from "./lib/rules";
import { claimReminder, completeReminder, recordNotification, recordWorkflowError } from "./lib/rules";
import { listOverdue } from "./lib/views";
import { loadState, persistDiff } from "./store";

export const overdue = internalQuery({
  args: {},
  handler: async (ctx) => listOverdue(await loadState(ctx), Date.now()),
});

export const ackNotification = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  handler: async (ctx, args) => {
    const state = await loadState(ctx);
    const write = recordNotification(state, { ...args, now: Date.now() });
    await persistDiff(ctx, state, applyAutomation(state, write));
    return { outcome: write.outcome };
  },
});

export const claimReminderSlot = internalMutation({
  args: { idempotencyKey: v.string(), loanId: v.string() },
  handler: async (ctx, args) => {
    const state = await loadState(ctx);
    const write = claimReminder(state, { ...args, now: Date.now() });
    await persistDiff(ctx, state, applyAutomation(state, write));
    return { outcome: write.outcome === "duplicate" ? "duplicate" : "claimed" };
  },
});

export const ackReminder = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  handler: async (ctx, args) => {
    const state = await loadState(ctx);
    const write = completeReminder(state, { ...args, now: Date.now() });
    await persistDiff(ctx, state, applyAutomation(state, write));
    return { outcome: write.outcome };
  },
});

export const recordError = internalMutation({
  args: { workflowName: v.string(), executionId: v.string(), message: v.string() },
  handler: async (ctx, args) => {
    const state = await loadState(ctx);
    const write = recordWorkflowError(state, { ...args, now: Date.now() });
    await persistDiff(ctx, state, applyAutomation(state, write));
    return { outcome: write.outcome };
  },
});
