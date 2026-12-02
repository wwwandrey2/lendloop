import { canonicalize } from "./hmac";
import { categoryLabel, firstName } from "./text";
import type { Loan, LoanEvent, State, Tool, User } from "./types";

export type LoanEventPayload = {
  v: 1;
  event: `loan.${LoanEvent}`;
  idempotencyKey: string;
  loanId: string;
  toolName: string;
  category: string;
  status: Loan["status"];
  startDate: string;
  endDate: string;
  notify: {
    role: "lender" | "borrower";
    email: string;
    name: string;
  };
};

export function buildLoanEventPayload(input: {
  loan: Loan;
  tool: Tool;
  recipient: User;
  role: "lender" | "borrower";
  event: LoanEvent;
}): LoanEventPayload {
  return {
    v: 1,
    event: `loan.${input.event}`,
    idempotencyKey: `loan:${input.loan.id}:${input.event}`,
    loanId: input.loan.id,
    toolName: input.tool.name,
    category: categoryLabel(input.tool.category),
    status: input.loan.status,
    startDate: input.loan.startDate,
    endDate: input.loan.endDate,
    notify: {
      role: input.role,
      email: input.recipient.email,
      name: firstName(input.recipient.name),
    },
  };
}

export function encodePayload(payload: LoanEventPayload): string {
  return canonicalize(payload);
}

export function recipientFor(state: State, loan: Loan, role: "lender" | "borrower"): User | undefined {
  const id = role === "lender" ? loan.lenderId : loan.borrowerId;
  return state.users.find((user) => user.id === id);
}
