import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { applyPlan, replaceById } from "../../convex/lib/apply";
import { signPayload } from "../../convex/lib/hmac";
import {
  applyAutomation,
  decideApprove,
  decideCancel,
  decideCreateTool,
  decideDecline,
  decideRemoveTool,
  decideRequestLoan,
  decideReturn,
  decideSetTrusted,
  decideUpdateTool,
  nextDelivery,
  recordNotification,
} from "../../convex/lib/rules";
import { buildSeed } from "../../convex/lib/seed";
import { firstName } from "../../convex/lib/text";
import { PolicyError, type MutationPlan, type State, type Viewer } from "../../convex/lib/types";
import {
  adminSnapshot,
  board,
  incomingRequests,
  myListings,
  myRequests,
  publicCatalog,
} from "../../convex/lib/views";

const filePath = path.join(process.cwd(), ".data", "lendloop.json");
let chain: Promise<unknown> = Promise.resolve();
const ephemeralSecret = crypto.randomUUID();

export function localApiEnabled(): boolean {
  return process.env.NEXT_PUBLIC_DATA_MODE === "local" && process.env.LENDLOOP_LOCAL_API === "1";
}

function demoSecret(): string {
  return process.env.LENDLOOP_DEMO_SECRET || ephemeralSecret;
}

export async function sealSession(userId: string): Promise<string> {
  const signature = await signPayload(demoSecret(), "demo", userId);
  return `${userId}.${signature}`;
}

export async function openSession(value: string | undefined): Promise<string | null> {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const userId = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  const expected = await signPayload(demoSecret(), "demo", userId);
  if (expected.length !== signature.length) return null;
  let diff = 0;
  for (let index = 0; index < expected.length; index += 1) {
    diff |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  }
  return diff === 0 ? userId : null;
}

type Ok<T> = { ok: true; data: T; state?: State };
type Err = { ok: false; status: number; code: string; message: string };

export async function handleOp(op: string, args: Record<string, unknown>, userId: string | null): Promise<Ok<unknown> | Err> {
  return enqueue(async (state) => {
    try {
      return await dispatch(state, op, args, userId);
    } catch (error) {
      if (error instanceof PolicyError) {
        return { ok: false, status: statusFor(error.code), code: error.code, message: error.message };
      }
      throw error;
    }
  });
}

async function dispatch(state: State, op: string, args: Record<string, unknown>, userId: string | null): Promise<Ok<unknown>> {
  const now = Date.now();
  if (op === "neighbors") {
    return { ok: true, data: state.users.map((user) => ({ id: user.id, name: user.name, role: user.role })) };
  }
  if (op === "publicTools") return { ok: true, data: publicCatalog(state, now) };
  if (op === "session") return { ok: true, data: sessionOf(state, userId) };

  const viewer = viewerOf(state, userId);
  if (!viewer) throw new PolicyError("UNAUTHENTICATED", "Sign in to continue.");

  if (op === "board") return { ok: true, data: { user: sessionOf(state, viewer.id), tools: board(state, viewer, now) } };
  if (op === "listings") return { ok: true, data: { user: sessionOf(state, viewer.id), listings: myListings(state, viewer, now) } };
  if (op === "requests") return { ok: true, data: { user: sessionOf(state, viewer.id), loans: myRequests(state, viewer, now) } };
  if (op === "incoming") return { ok: true, data: { user: sessionOf(state, viewer.id), loans: incomingRequests(state, viewer, now) } };
  if (op === "admin") return { ok: true, data: { user: sessionOf(state, viewer.id), snapshot: adminSnapshot(state, viewer, now) } };
  if (op === "retry") {
    const next = await retryDeliveries(state, viewer);
    return { ok: true, data: { user: sessionOf(next, viewer.id) }, state: next };
  }

  const plan = planFor(state, viewer, op, args, now);
  if (!plan) throw new PolicyError("INVALID", "Unknown action.");
  let next = applyPlan(state, plan, now);
  next = await deliverPending(next);
  return { ok: true, data: { user: sessionOf(next, viewer.id) }, state: next };
}

function planFor(state: State, viewer: Viewer, op: string, args: Record<string, unknown>, now: number): MutationPlan | null {
  if (op === "createTool") return decideCreateTool(state, viewer, toolArgs(args), now);
  if (op === "updateTool") return decideUpdateTool(state, viewer, stringArg(args, "toolId"), toolArgs(args), now);
  if (op === "removeTool") return decideRemoveTool(state, viewer, stringArg(args, "toolId"), now);
  if (op === "requestLoan") {
    return decideRequestLoan(
      state,
      viewer,
      { toolId: stringArg(args, "toolId"), startDate: stringArg(args, "startDate"), endDate: stringArg(args, "endDate") },
      now,
    );
  }
  if (op === "approve") return decideApprove(state, viewer, stringArg(args, "loanId"), now);
  if (op === "decline") return decideDecline(state, viewer, stringArg(args, "loanId"), now);
  if (op === "return") return decideReturn(state, viewer, stringArg(args, "loanId"), now);
  if (op === "cancel") return decideCancel(state, viewer, stringArg(args, "loanId"), now);
  if (op === "setTrusted") return decideSetTrusted(state, viewer, stringArg(args, "userId"), args.trusted === true, now);
  return null;
}

export async function retryDeliveries(state: State, viewer: Viewer): Promise<State> {
  if (viewer.role !== "admin") throw new PolicyError("FORBIDDEN", "Only an admin can retry notifications.");
  const now = Date.now();
  const reset: State = {
    ...state,
    outbox: state.outbox.map((item) =>
      item.status === "failed" && item.payload
        ? { ...item, status: "pending", attempts: 0, lastError: undefined, updatedAt: now }
        : item,
    ),
  };
  return deliverPending(reset);
}

async function deliverPending(state: State): Promise<State> {
  const url = process.env.N8N_LOAN_WEBHOOK_URL;
  const secret = process.env.LENDLOOP_HMAC_SECRET;
  let next = state;
  for (const item of state.outbox) {
    const current = next.outbox.find((row) => row.id === item.id);
    if (!current || current.status !== "pending" || !current.payload) continue;
    if (!url || !secret) {
      next = {
        ...next,
        outbox: replaceById(next.outbox, { ...current, status: "failed", lastError: "webhook_not_configured", updatedAt: Date.now() }),
      };
      continue;
    }
    try {
      const timestamp = Date.now().toString();
      const signature = await signPayload(secret, timestamp, current.payload);
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": signature,
          "x-lendloop-idempotency-key": current.idempotencyKey,
        },
        body: current.payload,
      });
      const delivery = nextDelivery(current, response.ok ? { ok: true } : { ok: false, error: `http_${response.status}` }, Date.now());
      next = { ...next, outbox: replaceById(next.outbox, delivery.item) };
      if (response.ok) {
        const body = JSON.parse(current.payload) as { idempotencyKey?: string; loanId?: string };
        if (body.idempotencyKey && body.loanId) {
          next = applyAutomation(
            next,
            recordNotification(next, { idempotencyKey: body.idempotencyKey, loanId: body.loanId, status: "sent", now: Date.now() }),
          );
        }
      }
    } catch {
      const delivery = nextDelivery(current, { ok: false, error: "network_error" }, Date.now());
      next = { ...next, outbox: replaceById(next.outbox, delivery.item) };
    }
  }
  return next;
}

function sessionOf(state: State, userId: string | null) {
  if (!userId) return null;
  const user = state.users.find((item) => item.id === userId);
  if (!user) return null;
  return { id: user.id, name: user.name, firstName: firstName(user.name), role: user.role, trusted: user.trusted };
}

function viewerOf(state: State, userId: string | null): Viewer | null {
  const user = userId ? state.users.find((item) => item.id === userId) : undefined;
  if (!user) return null;
  return { id: user.id, role: user.role };
}

function toolArgs(args: Record<string, unknown>) {
  return {
    name: stringArg(args, "name"),
    category: stringArg(args, "category"),
    condition: stringArg(args, "condition"),
    description: stringArg(args, "description"),
  };
}

function stringArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string") throw new PolicyError("INVALID", "That form is missing a field.");
  return value;
}

function statusFor(code: PolicyError["code"]): number {
  if (code === "UNAUTHENTICATED") return 401;
  if (code === "FORBIDDEN") return 403;
  if (code === "NOT_FOUND") return 404;
  if (code === "CONFLICT") return 409;
  return 400;
}

async function enqueue<T extends Ok<unknown> | Err>(fn: (state: State) => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const state = await readState();
    const outcome = await fn(state);
    if (outcome.ok && outcome.state) await writeState(outcome.state);
    return outcome;
  });
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function readState(): Promise<State> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as State;
  } catch {
    const seeded = buildSeed(Date.now());
    await writeState(seeded);
    return seeded;
  }
}

async function writeState(state: State): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(state, null, 2));
}

export async function signInUser(userId: string): Promise<Ok<{ id: string }> | Err> {
  return enqueue(async (state) => {
    if (!state.users.some((user) => user.id === userId)) {
      return { ok: false, status: 404, code: "NOT_FOUND", message: "That neighbor isn't on this board." };
    }
    return { ok: true, data: { id: userId } };
  });
}
