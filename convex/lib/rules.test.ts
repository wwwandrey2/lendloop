import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { applyPlan } from "./apply";
import { buildSeed } from "./seed";
import { sanitizeLogMessage } from "./text";
import { addDays, todayUtc } from "./time";
import {
  applyAutomation,
  claimReminder,
  completeReminder,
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
  recordWorkflowError,
} from "./rules";
import { adminSnapshot, listOverdue, publicCatalog } from "./views";
import type { State, Viewer } from "./types";

const NOW = Date.parse("2026-06-15T15:00:00.000Z");

function seed(): State {
  return buildSeed(NOW);
}

const maya: Viewer = { id: "user_maya", role: "admin" };
const sam: Viewer = { id: "user_sam", role: "member" };
const priya: Viewer = { id: "user_priya", role: "member" };
const jonah: Viewer = { id: "user_jonah", role: "member" };

function run(state: State, plan: ReturnType<typeof decideApprove>): State {
  return applyPlan(state, plan, NOW);
}

describe("authorization", () => {
  it("lets a member edit only their own listing", () => {
    const state = seed();
    assert.throws(
      () => decideUpdateTool(state, priya, "tool_drill", toolInput("Priya's drill"), NOW),
      /only your own listings/,
    );
    const next = run(
      state,
      decideUpdateTool(state, maya, "tool_drill", toolInput("Cordless drill kit"), NOW),
    );
    assert.equal(next.tools.find((tool) => tool.id === "tool_drill")?.name, "Cordless drill kit");
  });

  it("lets an admin remove anyone's listing and blocks a member from removing another", () => {
    const state = seed();
    assert.throws(() => decideRemoveTool(state, priya, "tool_drill", NOW), /only your own listings/);
    const next = run(state, decideRemoveTool(state, maya, "tool_shears", NOW));
    assert.ok(next.tools.find((tool) => tool.id === "tool_shears")?.removedAt);
  });

  it("stops a lender from removing a tool that is out on loan, and lets an admin do it", () => {
    const state = seed();
    assert.throws(() => decideRemoveTool(state, sam, "tool_tent", NOW), /out on loan/);
    const next = run(state, decideRemoveTool(state, maya, "tool_tent", NOW));
    assert.equal(next.loans.find((loan) => loan.id === "loan_tent")?.status, "approved");
    assert.ok(next.tools.find((tool) => tool.id === "tool_tent")?.removedAt);
  });

  it("declines pending requests when a listing is removed", () => {
    const state = seed();
    const next = run(state, decideRemoveTool(state, maya, "tool_drill", NOW));
    assert.equal(next.loans.find((loan) => loan.id === "loan_drill")?.status, "declined");
    assert.ok(next.outbox.some((item) => item.event === "declined" && item.loanId === "loan_drill"));
  });

  it("lets only the lender approve, decline, or mark returned", () => {
    const state = seed();
    assert.throws(() => decideApprove(state, priya, "loan_drill", NOW), /Only the lender/);
    assert.throws(() => decideApprove(state, sam, "loan_drill", NOW), /Only the lender/);
    assert.throws(() => decideDecline(state, jonah, "loan_drill", NOW), /Only the lender/);
    assert.throws(() => decideReturn(state, jonah, "loan_tent", NOW), /Only the lender/);
    const approved = run(state, decideApprove(state, maya, "loan_drill", NOW));
    assert.equal(approved.loans.find((loan) => loan.id === "loan_drill")?.status, "approved");
    const returned = run(approved, decideReturn(approved, maya, "loan_drill", NOW));
    assert.equal(returned.loans.find((loan) => loan.id === "loan_drill")?.status, "returned");
  });

  it("does not let an admin approve a request on someone else's tool", () => {
    const state = seed();
    assert.throws(() => decideApprove(state, maya, "loan_pump", NOW), /Only the lender/);
  });

  it("lets only the borrower cancel a pending request", () => {
    const state = seed();
    assert.throws(() => decideCancel(state, maya, "loan_drill", NOW), /Only the borrower/);
    const next = run(state, decideCancel(state, priya, "loan_drill", NOW));
    assert.equal(next.loans.find((loan) => loan.id === "loan_drill")?.status, "cancelled");
    assert.equal(next.outbox.at(-1)?.event, "cancelled");
  });

  it("rejects impossible status jumps", () => {
    const state = seed();
    assert.throws(() => decideReturn(state, maya, "loan_drill", NOW), /approved loan/);
    assert.throws(() => decideDecline(state, sam, "loan_tent", NOW), /pending request/);
    assert.throws(() => decideCancel(state, jonah, "loan_tent", NOW), /pending request/);
  });

  it("blocks borrowing your own tool and overlapping an approved loan", () => {
    const state = seed();
    const today = todayUtc(NOW);
    assert.throws(
      () =>
        decideRequestLoan(state, maya, { toolId: "tool_drill", startDate: addDays(today, 1), endDate: addDays(today, 2) }, NOW),
      /can't borrow a tool you listed/,
    );
    assert.throws(
      () =>
        decideRequestLoan(
          state,
          priya,
          { toolId: "tool_tent", startDate: addDays(today, -2), endDate: today },
          NOW,
        ),
      /past|overlap/,
    );
  });

  it("keeps the public catalog to name and category of available tools", () => {
    const catalog = publicCatalog(seed(), NOW);
    assert.ok(catalog.length > 0);
    assert.ok(catalog.every((tool) => Object.keys(tool).sort().join() === "category,name"));
    assert.equal(catalog.some((tool) => tool.name === "Two-person tent"), false);
    assert.equal(catalog.some((tool) => tool.name === "Dutch oven"), true);
  });

  it("hides the full loan list and trusted-lender toggle from members", () => {
    const state = seed();
    assert.throws(() => adminSnapshot(state, sam, NOW), /Only an admin/);
    assert.throws(() => decideSetTrusted(state, sam, "user_priya", true, NOW), /Only an admin/);
    const next = run(state, decideSetTrusted(state, maya, "user_priya", true, NOW));
    assert.equal(next.users.find((user) => user.id === "user_priya")?.trusted, true);
    const snapshot = adminSnapshot(next, maya, NOW);
    assert.equal(snapshot.neighbors.find((user) => user.id === "user_priya")?.trusted, true);
    assert.equal(JSON.stringify(snapshot).includes("@"), false);
  });

  it("writes an audit line without email addresses", () => {
    const next = run(seed(), decideDecline(seed(), maya, "loan_drill", NOW));
    const line = next.audits.at(-1);
    assert.equal(line?.summary, "Borrow request declined");
    assert.equal(JSON.stringify(line).includes("@"), false);
  });
});

describe("idempotent automations", () => {
  it("records a notification once", () => {
    let state = seed();
    const first = recordNotification(state, {
      idempotencyKey: "loan:loan_tent:approved",
      loanId: "loan_tent",
      status: "sent",
      now: NOW,
    });
    state = applyAutomation(state, first);
    const second = recordNotification(state, {
      idempotencyKey: "loan:loan_tent:approved",
      loanId: "loan_tent",
      status: "sent",
      now: NOW + 1000,
    });
    const again = applyAutomation(state, second);
    assert.equal(second.outcome, "duplicate");
    assert.equal(again.automations.filter((event) => event.idempotencyKey === "loan:loan_tent:approved").length, 1);
  });

  it("does not send a second overdue reminder for the same day", () => {
    let state = seed();
    const due = listOverdue(state, NOW);
    const tent = due.find((loan) => loan.loanId === "loan_tent");
    assert.ok(tent);
    assert.equal(tent.daysOverdue, 1);
    state = applyAutomation(state, claimReminder(state, { idempotencyKey: tent.idempotencyKey, loanId: tent.loanId, now: NOW }));
    state = applyAutomation(
      state,
      completeReminder(state, { idempotencyKey: tent.idempotencyKey, loanId: tent.loanId, status: "sent", now: NOW + 1000 }),
    );
    assert.equal(listOverdue(state, NOW + 2000).some((loan) => loan.loanId === "loan_tent"), false);
    const retry = completeReminder(state, {
      idempotencyKey: tent.idempotencyKey,
      loanId: tent.loanId,
      status: "sent",
      now: NOW + 3000,
    });
    assert.equal(retry.outcome, "duplicate");
  });

  it("treats an in-flight reminder claim as a duplicate until the lease expires", () => {
    const state = seed();
    const key = "reminder:loan_tent:2026-06-15";
    const claimed = applyAutomation(state, claimReminder(state, { idempotencyKey: key, loanId: "loan_tent", now: NOW }));
    assert.equal(claimReminder(claimed, { idempotencyKey: key, loanId: "loan_tent", now: NOW + 1000 }).outcome, "duplicate");
    assert.equal(
      claimReminder(claimed, { idempotencyKey: key, loanId: "loan_tent", now: NOW + 16 * 60 * 1000 }).outcome,
      "recorded",
    );
  });

  it("stops retrying a webhook after the attempt budget and scrubs the error", () => {
    const item = seed().outbox[0];
    let current: typeof item = { ...item, status: "pending", attempts: 0 };
    let delay = 0;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const next = nextDelivery(current, { ok: false, error: "timeout for maya@maplecourt.example" }, NOW);
      current = next.item;
      delay = next.retryInMs ?? 0;
      assert.equal(current.status, "pending");
      assert.ok(delay > 0);
    }
    const last = nextDelivery(current, { ok: false, error: "timeout for maya@maplecourt.example" }, NOW);
    assert.equal(last.item.status, "failed");
    assert.equal(last.item.lastError?.includes("@"), false);
    assert.match(last.item.lastError ?? "", /redacted-email/);
  });

  it("clears the stored payload after a successful delivery", () => {
    const delivered = nextDelivery(seed().outbox[0], { ok: true }, NOW);
    assert.equal(delivered.item.status, "delivered");
    assert.equal(delivered.item.payload, "");
  });

  it("records a workflow error once and strips personal data", () => {
    let state = seed();
    const message = "SMTP failed for priya@maplecourt.example while sending loan details";
    const first = recordWorkflowError(state, {
      workflowName: "daily-overdue-reminders",
      executionId: "exec_1",
      message,
      now: NOW,
    });
    state = applyAutomation(state, first);
    const second = recordWorkflowError(state, {
      workflowName: "daily-overdue-reminders",
      executionId: "exec_1",
      message,
      now: NOW + 1,
    });
    assert.equal(second.outcome, "duplicate");
    assert.match(state.automations.at(-1)?.summary ?? "", /redacted-email/);
    assert.equal(state.automations.at(-1)?.summary.includes("priya@"), false);
  });
});

describe("sanitized logs", () => {
  it("redacts emails and phone numbers", () => {
    assert.equal(sanitizeLogMessage("Call 415-555-1212 or a@b.co"), "Call [redacted-phone] or [redacted-email]");
  });
});

describe("workflow exports", () => {
  it("keeps secrets out of the n8n JSON and wires retries", () => {
    for (const name of ["request-notification.json", "daily-overdue-reminders.json", "error-workflow.json"]) {
      const text = readFileSync(new URL(`../../n8n/workflows/${name}`, import.meta.url), "utf8");
      const workflow = JSON.parse(text) as { nodes: Array<{ type: string; retryOnFail?: boolean }> };
      assert.doesNotMatch(text, /sk_live_|whsec_|hmac_secret\s*[:=]\s*"/i);
      assert.match(text, /LENDLOOP_HMAC_SECRET/);
      assert.ok(workflow.nodes.length > 0);
    }
    const request = readFileSync(new URL("../../n8n/workflows/request-notification.json", import.meta.url), "utf8");
    const overdue = readFileSync(new URL("../../n8n/workflows/daily-overdue-reminders.json", import.meta.url), "utf8");
    const errors = readFileSync(new URL("../../n8n/workflows/error-workflow.json", import.meta.url), "utf8");
    assert.match(request, /n8n-nodes-base.webhook/);
    assert.match(request, /retryOnFail/);
    assert.match(overdue, /scheduleTrigger/);
    assert.match(overdue, /idempotencyKey/);
    assert.match(errors, /errorTrigger/);
    assert.match(errors, /redacted-email/);
  });
});

function toolInput(name: string) {
  return {
    name,
    category: "power",
    condition: "good",
    description: "A neighborhood tool with a short honest description.",
  };
}

describe("new listings", () => {
  it("creates a listing for the signed-in member", () => {
    const state = seed();
    const next = run(state, decideCreateTool(state, sam, toolInput("Orbital sander"), NOW));
    assert.equal(next.tools.filter((tool) => tool.ownerId === "user_sam").length, 3);
  });
});
