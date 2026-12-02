import { addDays, todayUtc } from "./time";
import { notificationKey } from "./rules";
import type { State } from "./types";

export function buildSeed(now: number): State {
  const today = todayUtc(now);
  const users = [
    user("user_maya", "Maya Chen", "maya@maplecourt.example", "admin", true, now),
    user("user_sam", "Sam Ortiz", "sam@maplecourt.example", "member", true, now),
    user("user_priya", "Priya Shah", "priya@maplecourt.example", "member", false, now),
    user("user_jonah", "Jonah Hale", "jonah@maplecourt.example", "member", false, now),
  ];
  const tools = [
    tool("tool_drill", "user_maya", "Cordless drill", "power", "excellent", "18V drill with a bit set and two batteries.", now),
    tool("tool_oven", "user_maya", "Dutch oven", "kitchen", "good", "6-quart enamel pot. Fine for bread or a stew.", now),
    tool("tool_shears", "user_sam", "Hedge shears", "garden", "good", "Long-handled shears, freshly oiled.", now),
    tool("tool_tent", "user_sam", "Two-person tent", "camping", "fair", "Freestanding tent with a footprint. Stakes included.", now),
    tool("tool_washer", "user_priya", "Pressure washer", "power", "good", "Electric washer with a 25-foot hose.", now),
    tool("tool_pump", "user_jonah", "Floor pump", "bikes", "excellent", "Track pump with a gauge. Presta and Schrader.", now),
    tool("tool_saw", "user_jonah", "Pruning saw", "garden", "worn", "Folding saw for branches up to a couple of inches.", now),
  ];
  const loans = [
    {
      id: "loan_drill",
      toolId: "tool_drill",
      borrowerId: "user_priya",
      lenderId: "user_maya",
      status: "pending" as const,
      startDate: addDays(today, 3),
      endDate: addDays(today, 6),
      createdAt: now - 2 * 60 * 60 * 1000,
      updatedAt: now - 2 * 60 * 60 * 1000,
    },
    {
      id: "loan_tent",
      toolId: "tool_tent",
      borrowerId: "user_jonah",
      lenderId: "user_sam",
      status: "approved" as const,
      startDate: addDays(today, -5),
      endDate: addDays(today, -1),
      createdAt: now - 6 * 86_400_000,
      updatedAt: now - 5 * 86_400_000,
      decidedAt: now - 5 * 86_400_000,
    },
    {
      id: "loan_washer",
      toolId: "tool_washer",
      borrowerId: "user_maya",
      lenderId: "user_priya",
      status: "returned" as const,
      startDate: addDays(today, -20),
      endDate: addDays(today, -18),
      createdAt: now - 21 * 86_400_000,
      updatedAt: now - 18 * 86_400_000,
      decidedAt: now - 21 * 86_400_000,
      returnedAt: now - 18 * 86_400_000,
    },
    {
      id: "loan_pump",
      toolId: "tool_pump",
      borrowerId: "user_sam",
      lenderId: "user_jonah",
      status: "declined" as const,
      startDate: addDays(today, 1),
      endDate: addDays(today, 2),
      createdAt: now - 26 * 60 * 60 * 1000,
      updatedAt: now - 20 * 60 * 60 * 1000,
      decidedAt: now - 20 * 60 * 60 * 1000,
    },
  ];
  return {
    users,
    tools,
    loans,
    audits: [
      audit("audit_seed_1", "user_priya", "loan.requested", "loan", "loan_drill", "Borrow request opened", now - 2 * 60 * 60 * 1000),
      audit("audit_seed_2", "user_sam", "loan.approved", "loan", "loan_tent", "Borrow request approved", now - 5 * 86_400_000),
    ],
    automations: [
      {
        id: "auto_drill",
        idempotencyKey: notificationKey("loan_drill", "requested"),
        loanId: "loan_drill",
        kind: "request_notification",
        status: "sent",
        summary: "Request notification sent",
        createdAt: now - 2 * 60 * 60 * 1000,
        updatedAt: now - 2 * 60 * 60 * 1000,
      },
    ],
    outbox: [
      {
        id: "out_drill",
        idempotencyKey: notificationKey("loan_drill", "requested"),
        loanId: "loan_drill",
        event: "requested",
        payload: "",
        status: "delivered",
        attempts: 1,
        createdAt: now - 2 * 60 * 60 * 1000,
        updatedAt: now - 2 * 60 * 60 * 1000,
      },
    ],
  };
}

function user(
  id: string,
  name: string,
  email: string,
  role: "member" | "admin",
  trusted: boolean,
  now: number,
): State["users"][number] {
  return { id, token: `demo:${id}`, email, name, role, trusted, createdAt: now, updatedAt: now };
}

function tool(
  id: string,
  ownerId: string,
  name: string,
  category: State["tools"][number]["category"],
  condition: State["tools"][number]["condition"],
  description: string,
  now: number,
): State["tools"][number] {
  return { id, ownerId, name, category, condition, description, createdAt: now, updatedAt: now };
}

function audit(
  id: string,
  actorId: string,
  action: string,
  entityType: "tool" | "loan" | "user" | "automation",
  entityId: string,
  summary: string,
  createdAt: number,
): State["audits"][number] {
  return { id, actorId, action, entityType, entityId, summary, createdAt };
}
