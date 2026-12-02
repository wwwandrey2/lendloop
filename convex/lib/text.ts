import { CATEGORIES, CONDITIONS, type ToolCategory, type ToolCondition } from "./types";

export function categoryLabel(category: ToolCategory): string {
  return CATEGORIES.find((item) => item.id === category)?.label ?? category;
}

export function conditionLabel(condition: ToolCondition): string {
  return CONDITIONS.find((item) => item.id === condition)?.label ?? condition;
}

export function firstName(name: string): string {
  const part = name.trim().split(/\s+/)[0];
  return part || "Neighbor";
}

/** Strip addresses and phone numbers before anything is written to an error log. */
export function sanitizeLogMessage(input: string): string {
  const cleaned = input
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, "[redacted-phone]")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Workflow failed";
  return cleaned.slice(0, 300);
}

export function createId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}
