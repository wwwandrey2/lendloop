import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { applyPlan } from "./lib/apply";
import { decideCreateTool, decideRemoveTool, decideUpdateTool } from "./lib/rules";
import { board, myListings, publicCatalog } from "./lib/views";
import { loadState, persistDiff, rethrow } from "./store";
import { requireViewer } from "./users";

const toolArgs = {
  name: v.string(),
  category: v.string(),
  condition: v.string(),
  description: v.string(),
};

export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const state = await loadState(ctx);
    return publicCatalog(state, Date.now());
  },
});

export const listBoard = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const state = await loadState(ctx);
    return board(state, viewer, Date.now());
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const state = await loadState(ctx);
    return myListings(state, viewer, Date.now());
  },
});

export const create = mutation({
  args: toolArgs,
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const now = Date.now();
    try {
      const state = await loadState(ctx);
      const plan = decideCreateTool(state, viewer, args, now);
      const next = applyPlan(state, plan, now);
      await persistDiff(ctx, state, next);
      return { id: plan.newTools[0]?.id };
    } catch (error) {
      rethrow(error);
    }
  },
});

export const update = mutation({
  args: { toolId: v.string(), ...toolArgs },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const now = Date.now();
    try {
      const state = await loadState(ctx);
      const plan = decideUpdateTool(state, viewer, args.toolId, args, now);
      await persistDiff(ctx, state, applyPlan(state, plan, now));
      return { id: args.toolId };
    } catch (error) {
      rethrow(error);
    }
  },
});

export const remove = mutation({
  args: { toolId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const now = Date.now();
    try {
      const state = await loadState(ctx);
      const plan = decideRemoveTool(state, viewer, args.toolId, now);
      const next = applyPlan(state, plan, now);
      await persistDiff(ctx, state, next);
      await scheduleNew(ctx, state, next);
      return { id: args.toolId };
    } catch (error) {
      rethrow(error);
    }
  },
});

async function scheduleNew(
  ctx: MutationCtx,
  prev: { outbox: Array<{ id: string }> },
  next: { outbox: Array<{ id: string; status: string }> },
) {
  const known = new Set(prev.outbox.map((item) => item.id));
  for (const item of next.outbox) {
    if (!known.has(item.id) && item.status === "pending") {
      await ctx.scheduler.runAfter(0, internal.delivery.deliver, { domainId: item.id });
    }
  }
}
