import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { replaceById } from "./lib/apply";
import { signPayload } from "./lib/hmac";
import { nextDelivery } from "./lib/rules";
import { loadState, persistDiff } from "./store";

export const getOutbox = internalQuery({
  args: { domainId: v.string() },
  handler: async (ctx, args) => {
    const state = await loadState(ctx);
    const item = state.outbox.find((row) => row.id === args.domainId);
    if (!item) return null;
    return {
      id: item.id,
      payload: item.payload,
      status: item.status,
      idempotencyKey: item.idempotencyKey,
    };
  },
});

export const markDelivery = internalMutation({
  args: { domainId: v.string(), ok: v.boolean(), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const state = await loadState(ctx);
    const item = state.outbox.find((row) => row.id === args.domainId);
    if (!item || item.status === "delivered") return { done: true, retryInMs: null as number | null };
    const next = nextDelivery(
      item,
      args.ok ? { ok: true } : { ok: false, error: args.error ?? "delivery_failed" },
      Date.now(),
    );
    await persistDiff(ctx, state, { ...state, outbox: replaceById(state.outbox, next.item) });
    return { done: next.item.status !== "pending", retryInMs: next.retryInMs ?? null };
  },
});

export const skipUnconfigured = internalMutation({
  args: { domainId: v.string() },
  handler: async (ctx, args) => {
    const state = await loadState(ctx);
    const item = state.outbox.find((row) => row.id === args.domainId);
    if (!item || item.status === "delivered") return;
    await persistDiff(ctx, state, {
      ...state,
      outbox: replaceById(state.outbox, {
        ...item,
        status: "failed",
        lastError: "webhook_not_configured",
        updatedAt: Date.now(),
      }),
    });
  },
});

export const deliver = internalAction({
  args: { domainId: v.string() },
  handler: async (ctx, args) => {
    const item = await ctx.runQuery(internal.delivery.getOutbox, { domainId: args.domainId });
    if (!item || item.status === "delivered" || item.status === "failed" || !item.payload) return;
    const secret = process.env.LENDLOOP_HMAC_SECRET;
    const url = process.env.N8N_LOAN_WEBHOOK_URL;
    if (!secret || !url) {
      await ctx.runMutation(internal.delivery.skipUnconfigured, { domainId: args.domainId });
      return;
    }
    let result: { ok: true } | { ok: false; error: string };
    try {
      const timestamp = Date.now().toString();
      const signature = await signPayload(secret, timestamp, item.payload);
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": signature,
          "x-lendloop-idempotency-key": item.idempotencyKey,
        },
        body: item.payload,
      });
      result = response.ok ? { ok: true } : { ok: false, error: `http_${response.status}` };
    } catch {
      result = { ok: false, error: "network_error" };
    }
    const marked = await ctx.runMutation(internal.delivery.markDelivery, {
      domainId: args.domainId,
      ok: result.ok,
      error: result.ok ? undefined : result.error,
    });
    if (!marked.done && marked.retryInMs) {
      await ctx.scheduler.runAfter(marked.retryInMs, internal.delivery.deliver, { domainId: args.domainId });
    }
  },
});
