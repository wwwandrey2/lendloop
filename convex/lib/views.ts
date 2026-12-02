import { daysBetween, relativeTime, todayUtc } from "./time";
import { categoryLabel, conditionLabel, firstName } from "./text";
import { assertCanViewAll, reminderKey } from "./rules";
import type {
  AutomationEvent,
  Availability,
  Loan,
  LoanStatus,
  Role,
  State,
  Tool,
  Viewer,
} from "./types";

export type PublicTool = {
  name: string;
  category: string;
};

export type BoardTool = {
  id: string;
  name: string;
  category: Tool["category"];
  categoryLabel: string;
  condition: Tool["condition"];
  conditionLabel: string;
  description: string;
  availability: Availability;
  ownerFirstName: string;
  ownerTrusted: boolean;
  mine: boolean;
};

export type ListingCard = {
  id: string;
  name: string;
  category: Tool["category"];
  categoryLabel: string;
  condition: Tool["condition"];
  conditionLabel: string;
  description: string;
  availability: Availability;
};

export type LoanCard = {
  id: string;
  toolId: string;
  toolName: string;
  categoryLabel: string;
  status: LoanStatus;
  startDate: string;
  endDate: string;
  overdue: boolean;
  daysOverdue: number;
  counterpartyFirstName: string;
  automation: string | null;
};

export type AdminSnapshot = {
  loans: Array<{
    id: string;
    toolName: string;
    status: LoanStatus;
    startDate: string;
    endDate: string;
    overdue: boolean;
    borrowerFirstName: string;
    lenderFirstName: string;
    lenderTrusted: boolean;
    automation: string | null;
  }>;
  listings: Array<{
    id: string;
    name: string;
    categoryLabel: string;
    ownerFirstName: string;
    removed: boolean;
    onLoan: boolean;
  }>;
  neighbors: Array<{
    id: string;
    firstName: string;
    role: Role;
    trusted: boolean;
    listings: number;
  }>;
  audits: Array<{ id: string; action: string; summary: string; when: string }>;
  automations: Array<{ id: string; kind: string; status: string; summary: string; when: string }>;
  outbox: Array<{ id: string; event: string; status: string; attempts: number; lastError?: string }>;
};

export type OverdueLoan = {
  loanId: string;
  toolName: string;
  endDate: string;
  daysOverdue: number;
  idempotencyKey: string;
  notify: { email: string; name: string };
};

export function availabilityOf(loans: Loan[], toolId: string, today: string): Availability {
  const approved = loans.filter((loan) => loan.toolId === toolId && loan.status === "approved");
  if (approved.some((loan) => loan.startDate <= today)) return "on_loan";
  if (approved.length > 0) return "reserved";
  return "available";
}

export function isOverdue(loan: Loan, today: string): boolean {
  return loan.status === "approved" && loan.endDate < today;
}

export function publicCatalog(state: State, now: number): PublicTool[] {
  const today = todayUtc(now);
  return state.tools
    .filter((tool) => !tool.removedAt && availabilityOf(state.loans, tool.id, today) === "available")
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((tool) => ({ name: tool.name, category: categoryLabel(tool.category) }));
}

export function board(state: State, viewer: Viewer, now: number): BoardTool[] {
  const today = todayUtc(now);
  return state.tools
    .filter((tool) => !tool.removedAt)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((tool) => {
      const owner = state.users.find((user) => user.id === tool.ownerId);
      return {
        id: tool.id,
        name: tool.name,
        category: tool.category,
        categoryLabel: categoryLabel(tool.category),
        condition: tool.condition,
        conditionLabel: conditionLabel(tool.condition),
        description: tool.description,
        availability: availabilityOf(state.loans, tool.id, today),
        ownerFirstName: firstName(owner?.name ?? ""),
        ownerTrusted: owner?.trusted ?? false,
        mine: tool.ownerId === viewer.id,
      };
    });
}

export function myListings(state: State, viewer: Viewer, now: number): ListingCard[] {
  const today = todayUtc(now);
  return state.tools
    .filter((tool) => tool.ownerId === viewer.id && !tool.removedAt)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((tool) => ({
      id: tool.id,
      name: tool.name,
      category: tool.category,
      categoryLabel: categoryLabel(tool.category),
      condition: tool.condition,
      conditionLabel: conditionLabel(tool.condition),
      description: tool.description,
      availability: availabilityOf(state.loans, tool.id, today),
    }));
}

export function myRequests(state: State, viewer: Viewer, now: number): LoanCard[] {
  return loanCards(
    state,
    state.loans.filter((loan) => loan.borrowerId === viewer.id),
    "lender",
    now,
  );
}

export function incomingRequests(state: State, viewer: Viewer, now: number): LoanCard[] {
  return loanCards(
    state,
    state.loans.filter((loan) => loan.lenderId === viewer.id),
    "borrower",
    now,
  );
}

export function adminSnapshot(state: State, viewer: Viewer, now: number): AdminSnapshot {
  assertCanViewAll(viewer);
  const today = todayUtc(now);
  const loans = [...state.loans].sort((a, b) => b.updatedAt - a.updatedAt).map((loan) => {
    const tool = state.tools.find((item) => item.id === loan.toolId);
    const borrower = state.users.find((user) => user.id === loan.borrowerId);
    const lender = state.users.find((user) => user.id === loan.lenderId);
    return {
      id: loan.id,
      toolName: tool?.name ?? "Removed tool",
      status: loan.status,
      startDate: loan.startDate,
      endDate: loan.endDate,
      overdue: isOverdue(loan, today),
      borrowerFirstName: firstName(borrower?.name ?? ""),
      lenderFirstName: firstName(lender?.name ?? ""),
      lenderTrusted: lender?.trusted ?? false,
      automation: automationLine(latestAutomation(state, loan.id), now),
    };
  });
  const listings = [...state.tools]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((tool) => ({
      id: tool.id,
      name: tool.name,
      categoryLabel: categoryLabel(tool.category),
      ownerFirstName: firstName(state.users.find((user) => user.id === tool.ownerId)?.name ?? ""),
      removed: Boolean(tool.removedAt),
      onLoan: availabilityOf(state.loans, tool.id, today) === "on_loan",
    }));
  const neighbors = [...state.users]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((user) => ({
      id: user.id,
      firstName: firstName(user.name),
      role: user.role,
      trusted: user.trusted,
      listings: state.tools.filter((tool) => tool.ownerId === user.id && !tool.removedAt).length,
    }));
  const audits = [...state.audits]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 40)
    .map((event) => ({
      id: event.id,
      action: event.action,
      summary: event.summary,
      when: relativeTime(event.createdAt, now),
    }));
  const automations = [...state.automations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 30)
    .map((event) => ({
      id: event.id,
      kind: event.kind,
      status: event.status,
      summary: event.summary,
      when: relativeTime(event.updatedAt, now),
    }));
  const outbox = [...state.outbox]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 30)
    .map((item) => ({
      id: item.id,
      event: item.event,
      status: item.status,
      attempts: item.attempts,
      lastError: item.lastError,
    }));
  return { loans, listings, neighbors, audits, automations, outbox };
}

export function listOverdue(state: State, now: number): OverdueLoan[] {
  const today = todayUtc(now);
  const overdue: OverdueLoan[] = [];
  for (const loan of state.loans) {
    if (!isOverdue(loan, today)) continue;
    const key = reminderKey(loan.id, today);
    const existing = state.automations.find((event) => event.idempotencyKey === key);
    if (existing?.status === "sent") continue;
    if (existing?.status === "claimed" && now - existing.updatedAt <= 15 * 60 * 1000) continue;
    const tool = state.tools.find((item) => item.id === loan.toolId);
    const borrower = state.users.find((user) => user.id === loan.borrowerId);
    if (!tool || !borrower?.email) continue;
    overdue.push({
      loanId: loan.id,
      toolName: tool.name,
      endDate: loan.endDate,
      daysOverdue: daysBetween(loan.endDate, today),
      idempotencyKey: key,
      notify: { email: borrower.email, name: firstName(borrower.name) },
    });
  }
  return overdue.sort((a, b) => b.daysOverdue - a.daysOverdue);
}

function loanCards(state: State, loans: Loan[], counterparty: "lender" | "borrower", now: number): LoanCard[] {
  const today = todayUtc(now);
  return [...loans]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((loan) => {
      const tool = state.tools.find((item) => item.id === loan.toolId);
      const personId = counterparty === "lender" ? loan.lenderId : loan.borrowerId;
      const person = state.users.find((user) => user.id === personId);
      return {
        id: loan.id,
        toolId: loan.toolId,
        toolName: tool?.name ?? "Removed tool",
        categoryLabel: tool ? categoryLabel(tool.category) : "Other",
        status: loan.status,
        startDate: loan.startDate,
        endDate: loan.endDate,
        overdue: isOverdue(loan, today),
        daysOverdue: isOverdue(loan, today) ? daysBetween(loan.endDate, today) : 0,
        counterpartyFirstName: firstName(person?.name ?? ""),
        automation: automationLine(latestAutomation(state, loan.id), now),
      };
    });
}

function latestAutomation(state: State, loanId: string): AutomationEvent | undefined {
  return state.automations
    .filter((event) => event.loanId === loanId && event.kind !== "workflow_error")
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

export function automationLine(event: AutomationEvent | undefined, now: number): string | null {
  if (!event) return null;
  const when = relativeTime(event.updatedAt, now);
  if (event.kind === "overdue_reminder" && event.status === "sent") return `Reminder sent ${when}`;
  if (event.kind === "request_notification" && event.status === "sent") return `Notification sent ${when}`;
  if (event.status === "failed") return `Automation failed ${when}`;
  if (event.status === "claimed") return `Reminder queued ${when}`;
  return null;
}
