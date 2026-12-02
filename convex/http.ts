import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { canonicalize, signPayload, verifySignature } from "./lib/hmac";

const http = httpRouter();

http.route({
  path: "/n8n/overdue-loans",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await verifyRequest(request);
    if (verified instanceof Response) return verified;
    const loans = await ctx.runQuery(internal.integrations.overdue, {});
    return signedJson({ asOf: new Date().toISOString().slice(0, 10), loans });
  }),
});

http.route({
  path: "/n8n/notifications/ack",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await verifyRequest(request);
    if (verified instanceof Response) return verified;
    const body = asRecord(verified);
    const idempotencyKey = stringField(body, "idempotencyKey");
    const loanId = stringField(body, "loanId");
    const status = body.status === "failed" ? "failed" : body.status === "sent" ? "sent" : null;
    if (!idempotencyKey || !loanId || !status) return signedJson({ error: "invalid" }, 400);
    const result = await ctx.runMutation(internal.integrations.ackNotification, { idempotencyKey, loanId, status });
    return signedJson(result);
  }),
});

http.route({
  path: "/n8n/reminders/claim",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await verifyRequest(request);
    if (verified instanceof Response) return verified;
    const body = asRecord(verified);
    const idempotencyKey = stringField(body, "idempotencyKey");
    const loanId = stringField(body, "loanId");
    if (!idempotencyKey || !loanId) return signedJson({ error: "invalid" }, 400);
    const result = await ctx.runMutation(internal.integrations.claimReminderSlot, { idempotencyKey, loanId });
    return signedJson(result);
  }),
});

http.route({
  path: "/n8n/reminders/ack",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await verifyRequest(request);
    if (verified instanceof Response) return verified;
    const body = asRecord(verified);
    const idempotencyKey = stringField(body, "idempotencyKey");
    const loanId = stringField(body, "loanId");
    const status = body.status === "failed" ? "failed" : body.status === "sent" ? "sent" : null;
    if (!idempotencyKey || !loanId || !status) return signedJson({ error: "invalid" }, 400);
    const result = await ctx.runMutation(internal.integrations.ackReminder, { idempotencyKey, loanId, status });
    return signedJson(result);
  }),
});

http.route({
  path: "/n8n/workflow-errors",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await verifyRequest(request);
    if (verified instanceof Response) return verified;
    const body = asRecord(verified);
    const workflowName = stringField(body, "workflowName");
    const executionId = stringField(body, "executionId");
    const message = stringField(body, "message", 2000) ?? "Workflow failed";
    if (!workflowName || !executionId) return signedJson({ error: "invalid" }, 400);
    const result = await ctx.runMutation(internal.integrations.recordError, { workflowName, executionId, message });
    return signedJson(result);
  }),
});

export default http;

async function verifyRequest(request: Request): Promise<Record<string, unknown> | Response> {
  const secret = process.env.LENDLOOP_HMAC_SECRET;
  if (!secret) return signedJson({ error: "not_configured" }, 500);
  let parsed: unknown;
  try {
    parsed = JSON.parse(await request.text()) as unknown;
  } catch {
    return signedJson({ error: "invalid_json" }, 400);
  }
  const result = await verifySignature({
    secret,
    timestamp: request.headers.get("x-lendloop-timestamp"),
    signature: request.headers.get("x-lendloop-signature"),
    body: parsed,
  });
  if (!result.ok) return signedJson({ error: result.reason }, 401);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return signedJson({ error: "invalid_json" }, 400);
  }
  return parsed as Record<string, unknown>;
}

async function signedJson(payload: unknown, status = 200): Promise<Response> {
  const secret = process.env.LENDLOOP_HMAC_SECRET ?? "";
  const body = canonicalize(payload);
  const timestamp = Date.now().toString();
  const signature = secret ? await signPayload(secret, timestamp, body) : "";
  return new Response(body, {
    status,
    headers: {
      "content-type": "application/json",
      "x-lendloop-timestamp": timestamp,
      "x-lendloop-signature": signature,
    },
  });
}

function asRecord(value: Record<string, unknown>): Record<string, unknown> {
  return value;
}

function stringField(body: Record<string, unknown>, key: string, max = 200): string | null {
  const value = body[key];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}
