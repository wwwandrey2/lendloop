const encoder = new TextEncoder();

/** Reject signed requests older or newer than this. */
export const REPLAY_WINDOW_MS = 5 * 60 * 1000;

export type SignatureFailure = "missing" | "malformed" | "expired" | "mismatch";

export function canonicalize(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((entry) => normalize(entry));
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const child = record[key];
    if (child !== undefined) sorted[key] = normalize(child);
  }
  return sorted;
}

export async function signPayload(secret: string, timestamp: string, canonicalBody: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${canonicalBody}`));
  return toHex(mac);
}

export async function verifySignature(options: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  body: unknown;
  now?: number;
  windowMs?: number;
}): Promise<{ ok: true } | { ok: false; reason: SignatureFailure }> {
  const { secret, timestamp, signature } = options;
  if (!timestamp || !signature) return { ok: false, reason: "missing" };
  if (!/^\d+$/.test(timestamp) || !/^[0-9a-f]+$/i.test(signature)) {
    return { ok: false, reason: "malformed" };
  }
  const now = options.now ?? Date.now();
  const windowMs = options.windowMs ?? REPLAY_WINDOW_MS;
  if (Math.abs(now - Number(timestamp)) > windowMs) return { ok: false, reason: "expired" };
  const expected = await signPayload(secret, timestamp, canonicalize(options.body));
  if (!timingSafeEqual(expected, signature.toLowerCase())) return { ok: false, reason: "mismatch" };
  return { ok: true };
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}
