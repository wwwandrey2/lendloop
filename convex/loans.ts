import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { applyPlan } from "./lib/apply";
import { decideApprove, decideCancel, decideDecline, decideRequestLoan, decideReturn } from "./lib/rules";
import { incomingRequests, myRequests } from "./lib/views";
import { loadState, persistDiff, rethrow } from "./store";
import { requireViewer } from "./users";

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    return myRequests(await loadState(ctx), viewer, Date.now());
  },
});

export const listIncoming = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    return incomingRequests(await loadState(ctx), viewer, Date.now());
  },
});

export const request = mutation({
  args: { toolId: v.string(), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, args) => commit(ctx, (state, viewer, now) => decideRequestLoan(state, viewer, args, now)),
});

export const approve = mutation({
  args: { loanId: v.string() },
  handler: async (ctx, args) => commit(ctx, (state, viewer, now) => decideApprove(state, viewer, args.loanId, now)),
});

export const decline = mutation({
  args: { loanId: v.string() },
  handler: async (ctx, args) => commit(ctx, (state, viewer, now) => decideDecline(state, viewer, args.loanId, now)),
});

export const markReturned = mutation({
  args: { loanId: v.string() },
  handler: async (ctx, args) => commit(ctx, (state, viewer, now) => decideReturn(state, viewer, args.loanId, now)),
});

export const cancel = mutation({
  args: { loanId: v.string() },
  handler: async (ctx, args) => commit(ctx, (state, viewer, now) => decideCancel(state, viewer, args.loanId, now)),
});

async function commit(
  ctx: MutationCtx,
  decide: (
    state: Awaited<ReturnType<typeof loadState>>,
    viewer: Awaited<ReturnType<typeof requireViewer>>,
    now: number,
  ) => ReturnType<typeof decideApprove>,
) {
  const viewer = await requireViewer(ctx);
  const now = Date.now();
  try {
    const state = await loadState(ctx);
    const plan = decide(state, viewer, now);
    const next = applyPlan(state, plan, now);
    await persistDiff(ctx, state, next);
    const known = new Set(state.outbox.map((item) => item.id));
    for (const item of next.outbox) {
      if (!known.has(item.id) && item.status === "pending") {
        await ctx.scheduler.runAfter(0, internal.delivery.deliver, { domainId: item.id });
      }
    }
    return { ok: true as const };
  } catch (error) {
    rethrow(error);
  }
}
