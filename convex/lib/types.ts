export const CATEGORIES = [
  { id: "power", label: "Power tools" },
  { id: "garden", label: "Garden" },
  { id: "kitchen", label: "Kitchen" },
  { id: "camping", label: "Camping" },
  { id: "bikes", label: "Bikes" },
  { id: "other", label: "Other" },
] as const;

export type ToolCategory = (typeof CATEGORIES)[number]["id"];

export const CONDITIONS = [
  { id: "excellent", label: "Excellent" },
  { id: "good", label: "Good" },
  { id: "fair", label: "Fair" },
  { id: "worn", label: "Worn" },
] as const;

export type ToolCondition = (typeof CONDITIONS)[number]["id"];

export type Role = "member" | "admin";
export type LoanStatus = "pending" | "approved" | "declined" | "returned" | "cancelled";
export type LoanEvent = "requested" | "approved" | "declined" | "returned" | "cancelled";
export type Availability = "available" | "on_loan" | "reserved";

export type Viewer = {
  id: string;
  role: Role;
};

export type User = {
  id: string;
  token: string;
  email: string;
  name: string;
  role: Role;
  trusted: boolean;
  createdAt: number;
  updatedAt: number;
};

export type Tool = {
  id: string;
  ownerId: string;
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
  removedAt?: number;
  createdAt: number;
  updatedAt: number;
};

export type Loan = {
  id: string;
  toolId: string;
  borrowerId: string;
  lenderId: string;
  status: LoanStatus;
  startDate: string;
  endDate: string;
  createdAt: number;
  updatedAt: number;
  decidedAt?: number;
  returnedAt?: number;
};

export type AuditEvent = {
  id: string;
  actorId: string;
  action: string;
  entityType: "tool" | "loan" | "user" | "automation";
  entityId: string;
  summary: string;
  createdAt: number;
};

export type AutomationKind = "request_notification" | "overdue_reminder" | "workflow_error";
export type AutomationStatus = "claimed" | "sent" | "failed";

export type AutomationEvent = {
  id: string;
  idempotencyKey: string;
  loanId?: string;
  kind: AutomationKind;
  status: AutomationStatus;
  summary: string;
  createdAt: number;
  updatedAt: number;
};

export type OutboxItem = {
  id: string;
  idempotencyKey: string;
  loanId: string;
  event: LoanEvent;
  payload: string;
  status: "pending" | "delivered" | "failed";
  attempts: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
};

export type State = {
  users: User[];
  tools: Tool[];
  loans: Loan[];
  audits: AuditEvent[];
  automations: AutomationEvent[];
  outbox: OutboxItem[];
};

export type ToolInput = {
  name: string;
  category: string;
  condition: string;
  description: string;
};

export type AuditSeed = {
  actorId: string;
  action: string;
  entityType: AuditEvent["entityType"];
  entityId: string;
  summary: string;
};

export type Notice = {
  loanId: string;
  event: LoanEvent;
  recipient: "lender" | "borrower";
};

export type MutationPlan = {
  newTools: Tool[];
  toolPatches: Array<{ id: string; patch: Partial<Tool> }>;
  newLoans: Loan[];
  loanPatches: Array<{ id: string; patch: Partial<Loan> }>;
  userPatches: Array<{ id: string; patch: Partial<User> }>;
  audits: AuditSeed[];
  notices: Notice[];
};

export class PolicyError extends Error {
  readonly code: "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "INVALID" | "CONFLICT";

  constructor(code: PolicyError["code"], message: string) {
    super(message);
    this.name = "PolicyError";
    this.code = code;
  }
}
