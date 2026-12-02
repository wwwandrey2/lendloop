import { createId } from "./text";
import { notificationKey } from "./rules";
import { buildLoanEventPayload, encodePayload, recipientFor } from "./payload";
import type { AuditEvent, Loan, MutationPlan, OutboxItem, State, Tool, User } from "./types";

export function applyPlan(state: State, plan: MutationPlan, now: number): State {
  let users = state.users.map((user) => ({ ...user }));
  let tools = state.tools.map((tool) => ({ ...tool }));
  let loans = state.loans.map((loan) => ({ ...loan }));

  tools = tools.concat(plan.newTools.map((tool) => ({ ...tool })));
  tools = tools.map((tool) => {
    const patch = plan.toolPatches.find((item) => item.id === tool.id);
    return patch ? { ...tool, ...patch.patch } : tool;
  });

  loans = loans.concat(plan.newLoans.map((loan) => ({ ...loan })));
  loans = loans.map((loan) => {
    const patch = plan.loanPatches.find((item) => item.id === loan.id);
    return patch ? { ...loan, ...patch.patch } : loan;
  });

  users = users.map((user) => {
    const patch = plan.userPatches.find((item) => item.id === user.id);
    return patch ? { ...user, ...patch.patch } : user;
  });

  const audits: AuditEvent[] = [
    ...state.audits,
    ...plan.audits.map((audit) => ({
      id: createId("audit"),
      ...audit,
      createdAt: now,
    })),
  ];

  const outbox = [...state.outbox];
  const next: State = { users, tools, loans, audits, automations: state.automations, outbox };
  for (const notice of plan.notices) {
    const item = noticeToOutbox(next, notice, now);
    if (item) outbox.push(item);
  }
  return { ...next, outbox };
}

function noticeToOutbox(state: State, notice: MutationPlan["notices"][number], now: number): OutboxItem | null {
  const loan = state.loans.find((item) => item.id === notice.loanId);
  const tool = loan ? state.tools.find((item) => item.id === loan.toolId) : undefined;
  const recipient = loan ? recipientFor(state, loan, notice.recipient) : undefined;
  if (!loan || !tool || !recipient) return null;
  const idempotencyKey = notificationKey(loan.id, notice.event);
  if (state.outbox.some((item) => item.idempotencyKey === idempotencyKey)) return null;
  return {
    id: createId("out"),
    idempotencyKey,
    loanId: loan.id,
    event: notice.event,
    payload: encodePayload(
      buildLoanEventPayload({
        loan,
        tool,
        recipient,
        role: notice.recipient,
        event: notice.event,
      }),
    ),
    status: "pending",
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function replaceById<T extends { id: string }>(items: T[], next: T): T[] {
  const index = items.findIndex((item) => item.id === next.id);
  if (index === -1) return [...items, next];
  const copy = [...items];
  copy[index] = next;
  return copy;
}

export function changedRecords<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const before = new Map(prev.map((item) => [item.id, JSON.stringify(item)]));
  return next.filter((item) => before.get(item.id) !== JSON.stringify(item));
}

export type { Loan, Tool, User };
