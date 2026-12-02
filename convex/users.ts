import { ConvexError, v } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation, mutation, query } from "./_generated/server";
import { createId } from "./lib/text";

type Ctx = QueryCtx | MutationCtx;

export const sync = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in to continue." });
    const token = identity.tokenIdentifier;
    const existing = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("token", token)).unique();
    const now = Date.now();
    const email = (identity.email ?? existing?.email ?? "").toLowerCase();
    const name = identity.name ?? existing?.name ?? "Neighbor";
    if (existing) {
      await ctx.db.patch("users", existing._id, { email, name, updatedAt: now });
      return existing.domainId;
    }
    const domainId = identity.subject;
    await ctx.db.insert("users", {
      domainId,
      token,
      email,
      name,
      role: "member",
      trusted: false,
      createdAt: now,
      updatedAt: now,
    });
    return domainId;
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => currentViewer(ctx),
});

/** Operator-only. Run with `npx convex run --internal users:grantAdmin '{"email":"you@example.com"}'`. */
export const grantAdmin = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();
    const user = (await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", email)).collect())[0];
    if (!user) {
      throw new ConvexError({ code: "NOT_FOUND", message: "No signed-in user has that email yet." });
    }
    const now = Date.now();
    await ctx.db.patch("users", user._id, { role: "admin", updatedAt: now });
    await ctx.db.insert("audits", {
      domainId: createId("audit"),
      actorId: "system",
      action: "user.role_admin",
      entityType: "user",
      entityId: user.domainId,
      summary: "Admin role granted by an operator",
      createdAt: now,
    });
    return { domainId: user.domainId };
  },
});

export async function requireViewer(ctx: Ctx) {
  const viewer = await currentViewer(ctx);
  if (!viewer) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in to continue." });
  return viewer;
}

async function currentViewer(ctx: Ctx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const user = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("token", identity.tokenIdentifier)).unique();
  if (!user) return null;
  return { id: user.domainId, role: user.role, name: user.name, trusted: user.trusted };
}
