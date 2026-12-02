import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canonicalize, REPLAY_WINDOW_MS, signPayload, verifySignature } from "./hmac";

const secret = "test-secret";
const timestamp = "1700000000000";
const now = 1_700_000_000_000;

describe("hmac", () => {
  it("canonicalizes object keys", () => {
    assert.equal(canonicalize({ b: 1, a: { d: true, c: "x" } }), '{"a":{"c":"x","d":true},"b":1}');
  });

  it("accepts a valid signature", async () => {
    const body = { event: "loan.requested", loanId: "loan_1" };
    const signature = await signPayload(secret, timestamp, canonicalize(body));
    const result = await verifySignature({ secret, timestamp, signature, body, now });
    assert.deepEqual(result, { ok: true });
  });

  it("rejects a tampered payload", async () => {
    const body = { event: "loan.requested", loanId: "loan_1" };
    const signature = await signPayload(secret, timestamp, canonicalize(body));
    const result = await verifySignature({
      secret,
      timestamp,
      signature,
      body: { event: "loan.requested", loanId: "loan_2" },
      now,
    });
    assert.deepEqual(result, { ok: false, reason: "mismatch" });
  });

  it("rejects a signature from a different secret", async () => {
    const body = { ok: true };
    const signature = await signPayload("other-secret", timestamp, canonicalize(body));
    const result = await verifySignature({ secret, timestamp, signature, body, now });
    assert.deepEqual(result, { ok: false, reason: "mismatch" });
  });

  it("rejects an expired timestamp", async () => {
    const body = { ok: true };
    const signature = await signPayload(secret, timestamp, canonicalize(body));
    const result = await verifySignature({
      secret,
      timestamp,
      signature,
      body,
      now: now + REPLAY_WINDOW_MS + 1,
    });
    assert.deepEqual(result, { ok: false, reason: "expired" });
  });

  it("accepts a timestamp on the window boundary", async () => {
    const body = { ok: true };
    const signature = await signPayload(secret, timestamp, canonicalize(body));
    const result = await verifySignature({
      secret,
      timestamp,
      signature,
      body,
      now: now + REPLAY_WINDOW_MS,
    });
    assert.deepEqual(result, { ok: true });
  });

  it("rejects a missing signature and a malformed timestamp", async () => {
    const body = { ok: true };
    assert.deepEqual(
      await verifySignature({ secret, timestamp: null, signature: "ab", body, now }),
      { ok: false, reason: "missing" },
    );
    assert.deepEqual(
      await verifySignature({ secret, timestamp: "soon", signature: "ab", body, now }),
      { ok: false, reason: "malformed" },
    );
  });
});
