# LendLoop

Borrow what you need. Lend what you don’t.

LendLoop is a neighborhood tool board. Neighbors list tools, ask to borrow them for a date range, and the lender approves, declines, or marks the loan returned. n8n sends the notifications and the daily overdue reminders.

## Stack

- Next.js App Router and TypeScript
- Clerk for sign-in
- Convex for data and authorization
- n8n, self-hosted with Docker Compose, for webhooks and the daily schedule

A local preview mode runs the same rules on this machine when Clerk and Convex are not configured. It is not a substitute for the Convex deployment.

## Architecture

```text
Browser
  │  Clerk session (or the local preview cookie)
  ▼
Next.js
  │  public catalog, board, listings, requests, admin
  ▼
Convex functions
  │  identity from the Clerk JWT
  │  role checks, then the shared rules engine
  │  audit row + outbox row in the same mutation
  ▼
signed webhook ──► n8n request workflow ──► signed write-back
scheduled POST ──► Convex /n8n/overdue-loans ──► reminders ──► signed ack
failures ──► n8n error workflow ──► signed, minimized report
```

The rules live in `convex/lib/rules.ts`. Convex mutations load the tables, ask the rules engine for a plan, and persist the diff. The local preview calls that same engine. A member cannot become an admin by hiding a button: `decideApprove`, `decideRemoveTool`, `decideSetTrusted`, and `adminSnapshot` throw before any write.

Relationships use explicit string ids so the engine can run in tests, in the preview, and inside Convex. Convex document ids stay internal.

## Roles

| Action | Member | Admin |
| --- | --- | --- |
| Public catalog (name and category only) | anyone, signed out included | anyone |
| List, edit, delete own listing | yes | yes, for their own tools |
| Remove someone else’s listing | no | yes |
| Remove a listing that is out on loan | no | yes, the loan stays open |
| Request a tool for a date range | yes, not their own tool | yes, not their own tool |
| Approve, decline, mark returned | only as the lender | only as the lender |
| Cancel a pending request | only as the borrower | only as the borrower |
| See every loan | no | yes |
| Mark a trusted lender | no | yes |
| Read the audit log | no | yes |

The first account is a member. Promote an operator with the internal function, which is not in the client API:

```bash
npx convex run --internal users:grantAdmin '{"email":"you@example.com"}'
```

The email has to match the address stored after that person has signed in once.

Trusted lender is a badge, not a role. It does not grant extra permissions.

## Loan rules

- Dates are calendar dates in UTC. The start is not in the past, the end is on or after the start, and the span is at most 30 days.
- A tool has one approved loan for any overlapping range. Other pending requests that overlap are declined when one is approved, and those borrowers are notified.
- Overdue means approved and the end date is before today. The loan stays approved until the lender marks it returned.
- Removing a listing declines its pending requests. An approved loan is left in place so it can still be closed.

## Security and privacy

**Authorization is in Convex.** Every mutation and protected query calls `requireViewer`, which reads the Clerk identity and the user row. The client never sends a role. `users.grantAdmin` is an `internalMutation`.

**Webhooks are signed both ways.** `convex/lib/hmac.ts` computes HMAC-SHA256 over `timestamp + "." + canonical JSON`. Canonical JSON sorts object keys, so a re-serialized body still verifies. Receivers reject a missing signature, a tampered body, and a timestamp outside a five-minute window. n8n code nodes implement the same steps and read `LENDLOOP_HMAC_SECRET` from the environment. The exported workflow JSON contains the variable name, not the secret.

**Write-backs are idempotent.** A request notification uses `loan:{id}:{event}`. An overdue reminder uses `reminder:{loanId}:{utc-date}`. A repeated ack does not insert another row. A reminder claim is a lease: a second worker inside 15 minutes is a duplicate, a failed or expired claim can be taken again, and a sent reminder is not sent again that day.

**Delivery retries.** Convex schedules the webhook and backs off until five attempts, then marks the outbox failed. n8n HTTP nodes retry four times with three seconds between tries. Payloads are cleared after a successful delivery. Admins can retry failed deliveries that still have a payload.

**Logs stay small.** Audit summaries are fixed phrases such as "Borrow request approved". They do not include email addresses. The error workflow keeps the workflow name, execution id, and a message with addresses and phone numbers removed, capped at 300 characters. It does not forward the item payload. The public catalog returns `{ name, category }` only. The signed-in board shows a first name and the trusted badge, not an email.

The notification payload does include the recipient’s email and first name, because that is what delivery needs. That payload is not copied into the audit log.

**Local preview.** `LENDLOOP_LOCAL_API=1` plus `NEXT_PUBLIC_DATA_MODE=local` enables a file-backed board and an httpOnly cookie. Leave those unset in any shared environment. The preview cookie is signed with `LENDLOOP_DEMO_SECRET` when set, or with a process-local key otherwise.

## Local setup

```bash
npm install
cp .env.example .env.local
```

Fill Clerk and Convex values, then:

```bash
npx convex dev
npm run dev
```

The app listens on port 43123.

In the Clerk dashboard, add a JWT template named `convex` using the Convex preset (`aud` is `convex`). Put the issuer URL in `CLERK_JWT_ISSUER_DOMAIN` in both `.env.local` and the Convex dashboard. Also set `LENDLOOP_HMAC_SECRET` and `N8N_LOAN_WEBHOOK_URL` in Convex.

### Local preview without accounts

```bash
NEXT_PUBLIC_DATA_MODE=local
NEXT_PUBLIC_AUTH_MODE=demo
LENDLOOP_LOCAL_API=1
```

Restart `npm run dev` and open the sign-in page. Four neighbors are seeded, including an overdue tent loan and a pending drill request. This mode is labeled in the header.

### n8n

```bash
cp .env.example .env
# set N8N_ENCRYPTION_KEY, LENDLOOP_HMAC_SECRET, and LENDLOOP_CONVEX_SITE_URL
docker compose -f n8n/docker-compose.yml up -d
```

`N8N_BLOCK_ENV_ACCESS_IN_NODE` is false so the code nodes can read the HMAC secret. Keep this n8n instance private.

Import, in order:

1. `n8n/workflows/error-workflow.json`
2. `n8n/workflows/request-notification.json`
3. `n8n/workflows/daily-overdue-reminders.json`

Then open each of the two product workflows, go to **Settings → Error workflow**, and choose **LendLoop error handler**. The sticky note on each canvas says the same thing. n8n assigns new workflow ids on import, so the files cannot hard-wire that link.

The request webhook path is `lendloop/loan-events`. Point `N8N_LOAN_WEBHOOK_URL` at `http://localhost:5678/webhook/lendloop/loan-events` when n8n and Convex can reach that host. From inside Docker, the app on the host is `host.docker.internal`.

The reminder workflow runs every day at 08:00 UTC. **Manual test** runs it once. It claims each reminder before sending, so a retry does not send a second copy for the same loan and day.

To regenerate the JSON after editing `n8n/generate-workflows.mjs`:

```bash
node n8n/generate-workflows.mjs
```

## Scripts

```bash
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
```

## What I would change for production

- Run n8n on a private network. Put the Convex HTTP routes behind the HMAC check only, and rotate `LENDLOOP_HMAC_SECRET` with a short overlap window that accepts the previous key.
- Store the webhook secret in an n8n credential if the instance is shared, instead of process env in code nodes.
- Paginate the board and the admin lists. The rules engine currently reads the working set, which is right for a street and wrong for a city.
- Expire outbox payloads on a schedule even when delivery fails, and keep the audit log append-only with a retention policy.
- Add rate limits on borrow requests and on the HTTP actions.
- Alert from the error workflow to an on-call channel. The workflow already posts a minimized record to Convex.
- Serve the app and Convex over TLS, keep Clerk session cookies default-secure, and do not enable the local preview flags.
