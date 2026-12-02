import { mkdirSync, writeFileSync } from "node:fs";

const helpers = `
function lendloopSecret() {
  const fromProcess = typeof process !== "undefined" && process.env ? process.env.LENDLOOP_HMAC_SECRET : "";
  return fromProcess || $env.LENDLOOP_HMAC_SECRET || "";
}
function normalize(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(normalize);
  const sorted = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] !== undefined) sorted[key] = normalize(value[key]);
  }
  return sorted;
}
function canonicalize(value) {
  return JSON.stringify(normalize(value));
}
async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function timingSafeEqual(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}
const REPLAY_WINDOW_MS = 5 * 60 * 1000;
async function verifyBody(secret, timestamp, signature, body) {
  if (!secret) return { ok: false, reason: "missing_secret" };
  if (!timestamp || !signature) return { ok: false, reason: "missing" };
  if (!/^\\d+$/.test(String(timestamp))) return { ok: false, reason: "malformed" };
  if (Math.abs(Date.now() - Number(timestamp)) > REPLAY_WINDOW_MS) return { ok: false, reason: "expired" };
  const expected = await hmacHex(secret, String(timestamp) + "." + canonicalize(body));
  if (!timingSafeEqual(expected, String(signature).toLowerCase())) return { ok: false, reason: "mismatch" };
  return { ok: true };
}
async function signBody(secret, body) {
  const canonical = canonicalize(body);
  const timestamp = String(Date.now());
  const signature = await hmacHex(secret, timestamp + "." + canonical);
  return { canonical, timestamp, signature };
}
`.trim();

function code(name, id, x, y, js) {
  return {
    parameters: { mode: "runOnceForAllItems", language: "javaScript", jsCode: js },
    id,
    name,
    type: "n8n-nodes-base.code",
    typeVersion: 2,
    position: [x, y],
  };
}

function http(name, id, x, y) {
  return {
    parameters: {
      method: "POST",
      url: "={{$json.url}}",
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: "content-type", value: "application/json" },
          { name: "x-lendloop-timestamp", value: "={{$json.timestamp}}" },
          { name: "x-lendloop-signature", value: "={{$json.signature}}" },
        ],
      },
      sendBody: true,
      contentType: "raw",
      rawContentType: "application/json",
      body: "={{$json.canonical}}",
      options: { timeout: 15000 },
    },
    id,
    name,
    type: "n8n-nodes-base.httpRequest",
    typeVersion: 4.2,
    position: [x, y],
    retryOnFail: true,
    maxTries: 4,
    waitBetweenTries: 3000,
  };
}

function respond(name, id, x, y, codeStatus) {
  return {
    parameters: {
      respondWith: "json",
      responseBody: "={{ JSON.stringify($json.ok === false ? { ok: false, error: $json.reason || 'rejected' } : { ok: true }) }}",
      options: { responseCode: codeStatus },
    },
    id,
    name,
    type: "n8n-nodes-base.respondToWebhook",
    typeVersion: 1.1,
    position: [x, y],
  };
}

function link(from, to) {
  return { [from]: { main: [[{ node: to, type: "main", index: 0 }]] } };
}

const request = {
  name: "LendLoop request notification",
  nodes: [
    {
      parameters: { content: "After import, open Settings and set the error workflow to LendLoop error handler.", height: 160, width: 280 },
      id: "note-request",
      name: "Setup note",
      type: "n8n-nodes-base.stickyNote",
      typeVersion: 1,
      position: [-40, -180],
    },
    {
      parameters: { httpMethod: "POST", path: "lendloop/loan-events", responseMode: "responseNode", options: {} },
      id: "wh-request",
      name: "Loan event webhook",
      type: "n8n-nodes-base.webhook",
      typeVersion: 2,
      position: [0, 0],
      webhookId: "lendloop-loan-events",
    },
    code(
      "Verify HMAC",
      "verify-request",
      260,
      0,
      `${helpers}
const input = $input.first().json;
const headers = input.headers || {};
const body = input.body && typeof input.body === "object" ? input.body : input;
const timestamp = headers["x-lendloop-timestamp"] || headers["X-Lendloop-Timestamp"] || "";
const signature = headers["x-lendloop-signature"] || headers["X-Lendloop-Signature"] || "";
const secret = lendloopSecret();
const verdict = await verifyBody(secret, timestamp, signature, body);
const idempotencyKey = String(headers["x-lendloop-idempotency-key"] || body.idempotencyKey || "");
const staticData = $getWorkflowStaticData("global");
const duplicate = Boolean(idempotencyKey && staticData[idempotencyKey]);
return [{ json: { ok: verdict.ok, reason: verdict.reason || "", duplicate, idempotencyKey, loanId: body.loanId || "", event: body.event || "", hasRecipient: Boolean(body.notify && body.notify.email) } }];`,
    ),
    {
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
          conditions: [{ id: "ok", leftValue: "={{$json.ok}}", rightValue: "", operator: { type: "boolean", operation: "true", singleValue: true } }],
          combinator: "and",
        },
      },
      id: "if-request",
      name: "Signature valid?",
      type: "n8n-nodes-base.if",
      typeVersion: 2.2,
      position: [520, 0],
    },
    respond("Respond 401", "respond-401", 760, 180, 401),
    code(
      "Prepare notice",
      "prepare-notice",
      760,
      -40,
      `const item = $input.first().json;
if (!item.duplicate) {
  if (!item.hasRecipient) throw new Error("Notification is missing a recipient");
  const staticData = $getWorkflowStaticData("global");
  if (item.idempotencyKey) staticData[item.idempotencyKey] = Date.now();
}
return [{ json: { idempotencyKey: item.idempotencyKey, loanId: item.loanId, status: "sent", duplicate: item.duplicate } }];`,
    ),
    code(
      "Sign write-back",
      "sign-ack",
      1000,
      -40,
      `${helpers}
const item = $input.first().json;
const secret = lendloopSecret();
const body = { idempotencyKey: item.idempotencyKey, loanId: item.loanId, status: "sent" };
const signed = await signBody(secret, body);
const base = (typeof process !== "undefined" && process.env && process.env.LENDLOOP_CONVEX_SITE_URL) || $env.LENDLOOP_CONVEX_SITE_URL;
return [{ json: { ...signed, url: String(base).replace(/\\/$/, "") + "/n8n/notifications/ack" } }];`,
    ),
    http("Write back", "http-ack", 1240, -40),
    respond("Respond 200", "respond-200", 1480, -40, 200),
  ],
  connections: {
    "Loan event webhook": { main: [[{ node: "Verify HMAC", type: "main", index: 0 }]] },
    "Verify HMAC": { main: [[{ node: "Signature valid?", type: "main", index: 0 }]] },
    "Signature valid?": {
      main: [
        [{ node: "Prepare notice", type: "main", index: 0 }],
        [{ node: "Respond 401", type: "main", index: 0 }],
      ],
    },
    "Prepare notice": { main: [[{ node: "Sign write-back", type: "main", index: 0 }]] },
    "Sign write-back": { main: [[{ node: "Write back", type: "main", index: 0 }]] },
    "Write back": { main: [[{ node: "Respond 200", type: "main", index: 0 }]] },
  },
  settings: { executionOrder: "v1", timezone: "UTC" },
  pinData: {},
};

const overdue = {
  name: "LendLoop daily overdue reminders",
  nodes: [
    {
      parameters: { content: "Runs daily at 08:00 UTC. After import, set the error workflow to LendLoop error handler. Use the manual trigger to test.", height: 180, width: 300 },
      id: "note-overdue",
      name: "Setup note",
      type: "n8n-nodes-base.stickyNote",
      typeVersion: 1,
      position: [-40, -200],
    },
    {
      parameters: { rule: { interval: [{ field: "days", daysInterval: 1, triggerAtHour: 8, triggerAtMinute: 0 }] } },
      id: "schedule-overdue",
      name: "Daily 08:00 UTC",
      type: "n8n-nodes-base.scheduleTrigger",
      typeVersion: 1.2,
      position: [0, 0],
    },
    {
      parameters: {},
      id: "manual-overdue",
      name: "Manual test",
      type: "n8n-nodes-base.manualTrigger",
      typeVersion: 1,
      position: [0, 180],
    },
    code(
      "Sign overdue scan",
      "sign-scan",
      260,
      80,
      `${helpers}
const secret = lendloopSecret();
const signed = await signBody(secret, { purpose: "overdue-scan" });
const base = (typeof process !== "undefined" && process.env && process.env.LENDLOOP_CONVEX_SITE_URL) || $env.LENDLOOP_CONVEX_SITE_URL;
return [{ json: { ...signed, url: String(base).replace(/\\/$/, "") + "/n8n/overdue-loans" } }];`,
    ),
    http("Fetch overdue loans", "http-scan", 500, 80),
    code(
      "Verify and split",
      "split-loans",
      740,
      80,
      `${helpers}
const response = $input.first().json;
const secret = lendloopSecret();
const headers = $input.first().json.headers || {};
const body = response.body && typeof response.body === "object" ? response.body : response;
const timestamp = headers["x-lendloop-timestamp"] || response.timestamp || "";
const signature = headers["x-lendloop-signature"] || response.signature || "";
if (timestamp && signature) {
  const verdict = await verifyBody(secret, timestamp, signature, body);
  if (!verdict.ok) throw new Error("Overdue response failed signature check: " + verdict.reason);
}
const loans = Array.isArray(body.loans) ? body.loans : [];
if (loans.length === 0) return [{ json: { skip: true } }];
return loans.map((loan) => ({ json: { skip: false, loanId: loan.loanId, idempotencyKey: loan.idempotencyKey, toolName: loan.toolName, daysOverdue: loan.daysOverdue, hasRecipient: Boolean(loan.notify && loan.notify.email) } }));`,
    ),
    {
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
          conditions: [{ id: "skip", leftValue: "={{$json.skip}}", rightValue: "", operator: { type: "boolean", operation: "false", singleValue: true } }],
          combinator: "and",
        },
      },
      id: "if-loans",
      name: "Has loans?",
      type: "n8n-nodes-base.if",
      typeVersion: 2.2,
      position: [980, 80],
    },
    code(
      "Sign claim",
      "sign-claim",
      1220,
      0,
      `${helpers}
const item = $input.first().json;
const secret = lendloopSecret();
const signed = await signBody(secret, { idempotencyKey: item.idempotencyKey, loanId: item.loanId });
const base = (typeof process !== "undefined" && process.env && process.env.LENDLOOP_CONVEX_SITE_URL) || $env.LENDLOOP_CONVEX_SITE_URL;
return [{ json: { ...item, ...signed, url: String(base).replace(/\\/$/, "") + "/n8n/reminders/claim" } }];`,
    ),
    http("Claim reminder", "http-claim", 1460, 0),
    code(
      "Send if claimed",
      "send-reminder",
      1700,
      0,
      `const claim = $input.first().json;
const outcome = claim.body?.outcome || claim.outcome;
const previous = $("Sign claim").item.json;
if (outcome === "duplicate") return [{ json: { send: false, idempotencyKey: previous.idempotencyKey, loanId: previous.loanId } }];
if (!previous.hasRecipient) throw new Error("Reminder is missing a recipient");
const staticData = $getWorkflowStaticData("global");
const key = previous.idempotencyKey;
if (staticData[key]) return [{ json: { send: false, idempotencyKey: key, loanId: previous.loanId } }];
staticData[key] = Date.now();
return [{ json: { send: true, idempotencyKey: key, loanId: previous.loanId, status: "sent" } }];`,
    ),
    code(
      "Sign reminder ack",
      "sign-reminder-ack",
      1940,
      0,
      `${helpers}
const item = $input.first().json;
if (!item.send) return [{ json: { ack: false } }];
const secret = lendloopSecret();
const signed = await signBody(secret, { idempotencyKey: item.idempotencyKey, loanId: item.loanId, status: "sent" });
const base = (typeof process !== "undefined" && process.env && process.env.LENDLOOP_CONVEX_SITE_URL) || $env.LENDLOOP_CONVEX_SITE_URL;
return [{ json: { ...signed, ack: true, url: String(base).replace(/\\/$/, "") + "/n8n/reminders/ack" } }];`,
    ),
    {
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
          conditions: [{ id: "ack", leftValue: "={{$json.ack}}", rightValue: "", operator: { type: "boolean", operation: "true", singleValue: true } }],
          combinator: "and",
        },
      },
      id: "if-ack",
      name: "Should write back?",
      type: "n8n-nodes-base.if",
      typeVersion: 2.2,
      position: [2060, 0],
    },
    http("Write reminder", "http-reminder", 2300, 0),
  ],
  connections: {
    "Daily 08:00 UTC": { main: [[{ node: "Sign overdue scan", type: "main", index: 0 }]] },
    "Manual test": { main: [[{ node: "Sign overdue scan", type: "main", index: 0 }]] },
    "Sign overdue scan": { main: [[{ node: "Fetch overdue loans", type: "main", index: 0 }]] },
    "Fetch overdue loans": { main: [[{ node: "Verify and split", type: "main", index: 0 }]] },
    "Verify and split": { main: [[{ node: "Has loans?", type: "main", index: 0 }]] },
    "Has loans?": { main: [[{ node: "Sign claim", type: "main", index: 0 }], []] },
    "Sign claim": { main: [[{ node: "Claim reminder", type: "main", index: 0 }]] },
    "Claim reminder": { main: [[{ node: "Send if claimed", type: "main", index: 0 }]] },
    "Send if claimed": { main: [[{ node: "Sign reminder ack", type: "main", index: 0 }]] },
    "Sign reminder ack": { main: [[{ node: "Should write back?", type: "main", index: 0 }]] },
    "Should write back?": { main: [[{ node: "Write reminder", type: "main", index: 0 }], []] },
  },
  settings: { executionOrder: "v1", timezone: "UTC" },
  pinData: {},
};

const errors = {
  name: "LendLoop error handler",
  nodes: [
    {
      parameters: {},
      id: "error-trigger",
      name: "Error trigger",
      type: "n8n-nodes-base.errorTrigger",
      typeVersion: 1,
      position: [0, 0],
    },
    code(
      "Minimize the alert",
      "scrub-error",
      260,
      0,
      `const item = $input.first().json;
const workflowName = String(item.workflow?.name || "unknown-workflow").slice(0, 80);
const executionId = String(item.execution?.id || "unknown").slice(0, 80);
let message = String(item.execution?.error?.message || "Workflow failed");
message = message.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, "[redacted-email]");
message = message.replace(/\\b\\d{3}[-.\\s]?\\d{3}[-.\\s]?\\d{4}\\b/g, "[redacted-phone]");
message = message.replace(/\\s+/g, " ").trim().slice(0, 300) || "Workflow failed";
return [{ json: { workflowName, executionId, message } }];`,
    ),
    code(
      "Sign error report",
      "sign-error",
      520,
      0,
      `${helpers}
const item = $input.first().json;
const secret = lendloopSecret();
const signed = await signBody(secret, item);
const base = (typeof process !== "undefined" && process.env && process.env.LENDLOOP_CONVEX_SITE_URL) || $env.LENDLOOP_CONVEX_SITE_URL;
return [{ json: { ...signed, url: String(base).replace(/\\/$/, "") + "/n8n/workflow-errors", workflowName: item.workflowName, executionId: item.executionId } }];`,
    ),
    http("Report error", "http-error", 760, 0),
  ],
  connections: {
    "Error trigger": { main: [[{ node: "Minimize the alert", type: "main", index: 0 }]] },
    "Minimize the alert": { main: [[{ node: "Sign error report", type: "main", index: 0 }]] },
    "Sign error report": { main: [[{ node: "Report error", type: "main", index: 0 }]] },
  },
  settings: { executionOrder: "v1", timezone: "UTC" },
  pinData: {},
};

void link;
mkdirSync(new URL("./workflows/", import.meta.url), { recursive: true });
writeFileSync(new URL("./workflows/request-notification.json", import.meta.url), JSON.stringify(request, null, 2));
writeFileSync(new URL("./workflows/daily-overdue-reminders.json", import.meta.url), JSON.stringify(overdue, null, 2));
writeFileSync(new URL("./workflows/error-workflow.json", import.meta.url), JSON.stringify(errors, null, 2));
