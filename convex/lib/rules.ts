import { daysBetween, isRealDate, MAX_LOAN_DAYS, rangesOverlap, todayUtc } from "./time";
import { createId, sanitizeLogMessage } from "./text";
import {
  CATEGORIES,
  CONDITIONS,
  PolicyError,
  type AutomationEvent,
  type Loan,
  type MutationPlan,
  type Notice,
  type OutboxItem,
  type State,
  type Tool,
  type ToolCategory,
  type ToolCondition,
  type ToolInput,
  type User,
  type Viewer,
} from "./types";

export const REMINDER_LEASE_MS = 15 * 60 * 1000;
export const MAX_DELIVERY_ATTEMPTS = 5;

export function emptyPlan(): MutationPlan {
  return {
    newTools: [],
    toolPatches: [],
    newLoans: [],
    loanPatches: [],
    userPatches: [],
    audits: [],
    notices: [],
  };
}

export function parseToolInput(input: ToolInput): {
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
} {
  const name = input.name.trim().replace(/\s+/g, " ");
  const description = input.description.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) {
    throw new PolicyError("INVALID", "Name the tool in 2 to 80 characters.");
  }
  if (description.length < 8 || description.length > 400) {
    throw new PolicyError("INVALID", "Add a short description, between 8 and 400 characters.");
  }
  if (!CATEGORIES.some((item) => item.id === input.category)) {
    throw new PolicyError("INVALID", "Pick a category from the list.");
  }
  if (!CONDITIONS.some((item) => item.id === input.condition)) {
    throw new PolicyError("INVALID", "Pick a condition from the list.");
  }
  return {
    name,
    description,
    category: input.category as ToolCategory,
    condition: input.condition as ToolCondition,
  };
}

export function assertDateRange(startDate: string, endDate: string, today: string): void {
  if (!isRealDate(startDate) || !isRealDate(endDate)) {
    throw new PolicyError("INVALID", "Use real calendar dates.");
  }
  if (startDate < today) {
    throw new PolicyError("INVALID", "The borrow start can't be in the past.");
  }
  if (endDate < startDate) {
    throw new PolicyError("INVALID", "The return date has to be on or after the start.");
  }
  if (daysBetween(startDate, endDate) > MAX_LOAN_DAYS) {
    throw new PolicyError("INVALID", "A loan can run for at most 30 days.");
  }
}

export function requireTool(state: State, toolId: string): Tool {
  const tool = state.tools.find((item) => item.id === toolId);
  if (!tool) throw new PolicyError("NOT_FOUND", "That tool is no longer listed.");
  return tool;
}

export function requireLoan(state: State, loanId: string): Loan {
  const loan = state.loans.find((item) => item.id === loanId);
  if (!loan) throw new PolicyError("NOT_FOUND", "That request no longer exists.");
  return loan;
}

export function requireUser(state: State, userId: string): User {
  const user = state.users.find((item) => item.id === userId);
  if (!user) throw new PolicyError("NOT_FOUND", "That neighbor no longer has an account.");
  return user;
}

export function assertAdmin(viewer: Viewer): void {
  if (viewer.role !== "admin") {
    throw new PolicyError("FORBIDDEN", "Only an admin can do that.");
  }
}

function approvedOverlap(state: State, toolId: string, startDate: string, endDate: string, ignoreId?: string): boolean {
  return state.loans.some(
    (loan) =>
      loan.id !== ignoreId &&
      loan.toolId === toolId &&
      loan.status === "approved" &&
      rangesOverlap(loan.startDate, loan.endDate, startDate, endDate),
  );
}

export function decideCreateTool(state: State, viewer: Viewer, input: ToolInput, now: number): MutationPlan {
  const parsed = parseToolInput(input);
  const tool: Tool = {
    id: createId("tool"),
    ownerId: viewer.id,
    ...parsed,
    createdAt: now,
    updatedAt: now,
  };
  return {
    ...emptyPlan(),
    newTools: [tool],
    audits: [
      {
        actorId: viewer.id,
        action: "tool.created",
        entityType: "tool",
        entityId: tool.id,
        summary: "Listing created",
      },
    ],
  };
}

export function decideUpdateTool(
  state: State,
  viewer: Viewer,
  toolId: string,
  input: ToolInput,
  now: number,
): MutationPlan {
  const tool = requireTool(state, toolId);
  if (tool.removedAt) throw new PolicyError("CONFLICT", "Removed listings can't be edited.");
  if (tool.ownerId !== viewer.id) {
    throw new PolicyError("FORBIDDEN", "You can edit only your own listings.");
  }
  const parsed = parseToolInput(input);
  return {
    ...emptyPlan(),
    toolPatches: [{ id: tool.id, patch: { ...parsed, updatedAt: now } }],
    audits: [
      {
        actorId: viewer.id,
        action: "tool.updated",
        entityType: "tool",
        entityId: tool.id,
        summary: "Listing updated",
      },
    ],
  };
}

export function decideRemoveTool(state: State, viewer: Viewer, toolId: string, now: number): MutationPlan {
  const tool = requireTool(state, toolId);
  if (tool.removedAt) throw new PolicyError("CONFLICT", "That listing is already off the board.");
  const onLoan = state.loans.some((loan) => loan.toolId === tool.id && loan.status === "approved");
  if (viewer.role !== "admin" && tool.ownerId !== viewer.id) {
    throw new PolicyError("FORBIDDEN", "You can remove only your own listings.");
  }
  if (viewer.role !== "admin" && onLoan) {
    throw new PolicyError(
      "CONFLICT",
      "This tool is out on loan. Mark it returned before removing the listing.",
    );
  }
  const plan = emptyPlan();
  plan.toolPatches.push({ id: tool.id, patch: { removedAt: now, updatedAt: now } });
  plan.audits.push({
    actorId: viewer.id,
    action: "tool.removed",
    entityType: "tool",
    entityId: tool.id,
    summary: "Listing removed",
  });
  for (const loan of state.loans) {
    if (loan.toolId !== tool.id || loan.status !== "pending") continue;
    plan.loanPatches.push({
      id: loan.id,
      patch: { status: "declined", decidedAt: now, updatedAt: now },
    });
    plan.audits.push({
      actorId: viewer.id,
      action: "loan.declined",
      entityType: "loan",
      entityId: loan.id,
      summary: "Request declined because the listing was removed",
    });
    plan.notices.push({ loanId: loan.id, event: "declined", recipient: "borrower" });
  }
  return plan;
}

export function decideRequestLoan(
  state: State,
  viewer: Viewer,
  input: { toolId: string; startDate: string; endDate: string },
  now: number,
): MutationPlan {
  const tool = requireTool(state, input.toolId);
  if (tool.removedAt) throw new PolicyError("CONFLICT", "That tool is no longer listed.");
  if (tool.ownerId === viewer.id) {
    throw new PolicyError("FORBIDDEN", "You can't borrow a tool you listed.");
  }
  const today = todayUtc(now);
  assertDateRange(input.startDate, input.endDate, today);
  const open = state.loans.some(
    (loan) =>
      loan.toolId === tool.id &&
      loan.borrowerId === viewer.id &&
      (loan.status === "pending" || loan.status === "approved"),
  );
  if (open) throw new PolicyError("CONFLICT", "You already have an open request for this tool.");
  if (approvedOverlap(state, tool.id, input.startDate, input.endDate)) {
    throw new PolicyError("CONFLICT", "Those dates overlap a loan that's already approved.");
  }
  const loan: Loan = {
    id: createId("loan"),
    toolId: tool.id,
    borrowerId: viewer.id,
    lenderId: tool.ownerId,
    status: "pending",
    startDate: input.startDate,
    endDate: input.endDate,
    createdAt: now,
    updatedAt: now,
  };
  return {
    ...emptyPlan(),
    newLoans: [loan],
    audits: [
      {
        actorId: viewer.id,
        action: "loan.requested",
        entityType: "loan",
        entityId: loan.id,
        summary: "Borrow request opened",
      },
    ],
    notices: [{ loanId: loan.id, event: "requested", recipient: "lender" }],
  };
}

export function decideApprove(state: State, viewer: Viewer, loanId: string, now: number): MutationPlan {
  const loan = requireLoan(state, loanId);
  const tool = requireTool(state, loan.toolId);
  if (loan.lenderId !== viewer.id) {
    throw new PolicyError("FORBIDDEN", "Only the lender can approve this request.");
  }
  if (tool.removedAt) throw new PolicyError("CONFLICT", "This listing has been removed.");
  if (loan.status !== "pending") {
    throw new PolicyError("CONFLICT", "Only a pending request can be approved.");
  }
  if (approvedOverlap(state, loan.toolId, loan.startDate, loan.endDate, loan.id)) {
    throw new PolicyError("CONFLICT", "Those dates overlap a loan you already approved.");
  }
  const plan = emptyPlan();
  plan.loanPatches.push({
    id: loan.id,
    patch: { status: "approved", decidedAt: now, updatedAt: now },
  });
  plan.audits.push({
    actorId: viewer.id,
    action: "loan.approved",
    entityType: "loan",
    entityId: loan.id,
    summary: "Borrow request approved",
  });
  plan.notices.push({ loanId: loan.id, event: "approved", recipient: "borrower" });
  for (const other of state.loans) {
    if (other.id === loan.id || other.toolId !== loan.toolId || other.status !== "pending") continue;
    if (!rangesOverlap(other.startDate, other.endDate, loan.startDate, loan.endDate)) continue;
    plan.loanPatches.push({
      id: other.id,
      patch: { status: "declined", decidedAt: now, updatedAt: now },
    });
    plan.audits.push({
      actorId: viewer.id,
      action: "loan.declined",
      entityType: "loan",
      entityId: other.id,
      summary: "Request declined because another loan was approved for those dates",
    });
    plan.notices.push({ loanId: other.id, event: "declined", recipient: "borrower" });
  }
  return plan;
}

export function decideDecline(state: State, viewer: Viewer, loanId: string, now: number): MutationPlan {
  const loan = requireLoan(state, loanId);
  if (loan.lenderId !== viewer.id) {
    throw new PolicyError("FORBIDDEN", "Only the lender can decline this request.");
  }
  if (loan.status !== "pending") {
    throw new PolicyError("CONFLICT", "Only a pending request can be declined.");
  }
  return {
    ...emptyPlan(),
    loanPatches: [{ id: loan.id, patch: { status: "declined", decidedAt: now, updatedAt: now } }],
    audits: [
      {
        actorId: viewer.id,
        action: "loan.declined",
        entityType: "loan",
        entityId: loan.id,
        summary: "Borrow request declined",
      },
    ],
    notices: [{ loanId: loan.id, event: "declined", recipient: "borrower" }],
  };
}

export function decideReturn(state: State, viewer: Viewer, loanId: string, now: number): MutationPlan {
  const loan = requireLoan(state, loanId);
  if (loan.lenderId !== viewer.id) {
    throw new PolicyError("FORBIDDEN", "Only the lender can mark this loan returned.");
  }
  if (loan.status !== "approved") {
    throw new PolicyError("CONFLICT", "Only an approved loan can be marked returned.");
  }
  return {
    ...emptyPlan(),
    loanPatches: [
      { id: loan.id, patch: { status: "returned", returnedAt: now, updatedAt: now } },
    ],
    audits: [
      {
        actorId: viewer.id,
        action: "loan.returned",
        entityType: "loan",
        entityId: loan.id,
        summary: "Loan marked returned",
      },
    ],
    notices: [{ loanId: loan.id, event: "returned", recipient: "borrower" }],
  };
}

export function decideCancel(state: State, viewer: Viewer, loanId: string, now: number): MutationPlan {
  const loan = requireLoan(state, loanId);
  if (loan.borrowerId !== viewer.id) {
    throw new PolicyError("FORBIDDEN", "Only the borrower can cancel this request.");
  }
  if (loan.status !== "pending") {
    throw new PolicyError("CONFLICT", "Only a pending request can be cancelled.");
  }
  return {
    ...emptyPlan(),
    loanPatches: [{ id: loan.id, patch: { status: "cancelled", updatedAt: now } }],
    audits: [
      {
        actorId: viewer.id,
        action: "loan.cancelled",
        entityType: "loan",
        entityId: loan.id,
        summary: "Borrow request cancelled",
      },
    ],
    notices: [{ loanId: loan.id, event: "cancelled", recipient: "lender" }],
  };
}

export function decideSetTrusted(
  state: State,
  viewer: Viewer,
  userId: string,
  trusted: boolean,
  now: number,
): MutationPlan {
  assertAdmin(viewer);
  const target = requireUser(state, userId);
  if (target.trusted === trusted) {
    throw new PolicyError(
      "CONFLICT",
      trusted ? "This neighbor is already a trusted lender." : "This neighbor is not a trusted lender.",
    );
  }
  return {
    ...emptyPlan(),
    userPatches: [{ id: target.id, patch: { trusted, updatedAt: now } }],
    audits: [
      {
        actorId: viewer.id,
        action: trusted ? "user.trusted_granted" : "user.trusted_removed",
        entityType: "user",
        entityId: target.id,
        summary: trusted ? "Trusted lender granted" : "Trusted lender removed",
      },
    ],
  };
}

export function assertCanViewAll(viewer: Viewer): void {
  assertAdmin(viewer);
}

export type AutomationWrite = {
  outcome: "recorded" | "duplicate";
  event?: AutomationEvent;
};

export function reminderKey(loanId: string, day: string): string {
  return `reminder:${loanId}:${day}`;
}

export function notificationKey(loanId: string, event: Notice["event"]): string {
  return `loan:${loanId}:${event}`;
}

export function recordNotification(
  state: State,
  input: { idempotencyKey: string; loanId: string; status: "sent" | "failed"; now: number },
): AutomationWrite {
  return upsertAutomation(state, {
    idempotencyKey: input.idempotencyKey,
    loanId: input.loanId,
    kind: "request_notification",
    status: input.status,
    summary: input.status === "sent" ? "Request notification sent" : "Request notification failed",
    now: input.now,
  });
}

export function claimReminder(
  state: State,
  input: { idempotencyKey: string; loanId: string; now: number },
): AutomationWrite {
  const existing = state.automations.find((event) => event.idempotencyKey === input.idempotencyKey);
  if (!existing) {
    return {
      outcome: "recorded",
      event: freshEvent({
        idempotencyKey: input.idempotencyKey,
        loanId: input.loanId,
        kind: "overdue_reminder",
        status: "claimed",
        summary: "Overdue reminder claimed",
        now: input.now,
      }),
    };
  }
  if (existing.status === "sent") return { outcome: "duplicate" };
  if (existing.status === "failed" || input.now - existing.updatedAt > REMINDER_LEASE_MS) {
    return {
      outcome: "recorded",
      event: { ...existing, status: "claimed", summary: "Overdue reminder claimed", updatedAt: input.now },
    };
  }
  return { outcome: "duplicate" };
}

export function completeReminder(
  state: State,
  input: { idempotencyKey: string; loanId: string; status: "sent" | "failed"; now: number },
): AutomationWrite {
  return upsertAutomation(state, {
    idempotencyKey: input.idempotencyKey,
    loanId: input.loanId,
    kind: "overdue_reminder",
    status: input.status,
    summary: input.status === "sent" ? "Overdue reminder sent" : "Overdue reminder failed",
    now: input.now,
  });
}

export function recordWorkflowError(
  state: State,
  input: { workflowName: string; executionId: string; message: string; now: number },
): AutomationWrite {
  const workflowName = input.workflowName.trim().slice(0, 80);
  const executionId = input.executionId.trim().slice(0, 80);
  if (!workflowName || !executionId) {
    throw new PolicyError("INVALID", "A workflow error needs a workflow name and execution id.");
  }
  const summary = sanitizeLogMessage(input.message);
  return upsertAutomation(state, {
    idempotencyKey: `error:${workflowName}:${executionId}`,
    kind: "workflow_error",
    status: "failed",
    summary,
    now: input.now,
  });
}

function upsertAutomation(
  state: State,
  input: {
    idempotencyKey: string;
    loanId?: string;
    kind: AutomationEvent["kind"];
    status: "sent" | "failed" | "claimed";
    summary: string;
    now: number;
  },
): AutomationWrite {
  const existing = state.automations.find((event) => event.idempotencyKey === input.idempotencyKey);
  if (!existing) {
    return { outcome: "recorded", event: freshEvent(input) };
  }
  if (existing.status === "sent" && input.status === "sent") return { outcome: "duplicate" };
  if (existing.status === input.status && existing.summary === input.summary) return { outcome: "duplicate" };
  return {
    outcome: "recorded",
    event: {
      ...existing,
      status: input.status,
      summary: input.summary,
      loanId: input.loanId ?? existing.loanId,
      updatedAt: input.now,
    },
  };
}

function freshEvent(input: {
  idempotencyKey: string;
  loanId?: string;
  kind: AutomationEvent["kind"];
  status: AutomationEvent["status"];
  summary: string;
  now: number;
}): AutomationEvent {
  return {
    id: createId("auto"),
    idempotencyKey: input.idempotencyKey,
    loanId: input.loanId,
    kind: input.kind,
    status: input.status,
    summary: input.summary,
    createdAt: input.now,
    updatedAt: input.now,
  };
}

export function applyAutomation(state: State, write: AutomationWrite): State {
  if (write.outcome === "duplicate" || !write.event) return state;
  const index = state.automations.findIndex((event) => event.id === write.event?.id);
  const automations = [...state.automations];
  if (index === -1) automations.push(write.event);
  else automations[index] = write.event;
  const audits = [...state.audits];
  if (write.event.status === "sent" || write.event.kind === "workflow_error") {
    const already = state.audits.some(
      (event) => event.entityId === write.event?.id && event.action === `automation.${write.event.status}`,
    );
    if (!already) {
      audits.push({
        id: createId("audit"),
        actorId: "system",
        action: `automation.${write.event.status}`,
        entityType: "automation",
        entityId: write.event.id,
        summary: write.event.summary,
        createdAt: write.event.updatedAt,
      });
    }
  }
  return { ...state, automations, audits };
}

export function nextDelivery(
  item: OutboxItem,
  result: { ok: true } | { ok: false; error: string },
  now: number,
): { item: OutboxItem; retryInMs?: number } {
  const attempts = item.attempts + 1;
  if (result.ok) {
    return {
      item: {
        ...item,
        status: "delivered",
        payload: "",
        attempts,
        lastError: undefined,
        updatedAt: now,
      },
    };
  }
  const lastError = sanitizeLogMessage(result.error);
  if (attempts >= MAX_DELIVERY_ATTEMPTS) {
    return { item: { ...item, status: "failed", attempts, lastError, updatedAt: now } };
  }
  const retryInMs = Math.min(30_000 * 2 ** (attempts - 1), 15 * 60_000);
  return { item: { ...item, status: "pending", attempts, lastError, updatedAt: now }, retryInMs };
}
