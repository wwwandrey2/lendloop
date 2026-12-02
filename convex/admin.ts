import { v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { applyPlan } from "./lib/apply";
import { decideSetTrusted } from "./lib/rules";
import { PolicyError, type State } from "./lib/types";
import { adminSnapshot } from "./lib/views";
import { loadState, persistDiff, rethrow } from "./store";
import { requireViewer } from "./users";

export const overview = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    try {
      return adminSnapshot(await loadState(ctx), viewer, Date.now());
    } catch (error) {
      rethrow(error);
    }
  },
});

export const setTrusted = mutation({
  args: { userId: v.string(), trusted: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const now = Date.now();
    try {
      const state = await loadState(ctx);
      const plan = decideSetTrusted(state, viewer, args.userId, args.trusted, now);
      await persistDiff(ctx, state, applyPlan(state, plan, now));
      return { ok: true as const };
    } catch (error) {
      rethrow(error);
    }
  },
});

export const retryDeliveries = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    if (viewer.role !== "admin") {
      rethrow(new PolicyError("FORBIDDEN", "Only an admin can retry notifications."));
    }
    const now = Date.now();
    const state = await loadState(ctx);
    const next: State = {
      ...state,
      outbox: state.outbox.map((item) =>
        item.status === "failed" && item.payload
          ? { ...item, status: "pending", attempts: 0, lastError: undefined, updatedAt: now }
          : item,
      ),
    };
    await persistDiff(ctx, state, next);
    for (const item of next.outbox) {
      const before = state.outbox.find((row) => row.id === item.id);
      if (before?.status === "failed" && item.status === "pending") {
        await ctx.scheduler.runAfter(0, internal.delivery.deliver, { domainId: item.id });
      }
    }
    return { ok: true as const };
  },
});
