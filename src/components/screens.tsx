"use client";

import { SignIn, useAuth, useClerk } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import type { AdminSnapshot, BoardTool, ListingCard, LoanCard, PublicTool } from "../../convex/lib/views";
import { EmptyBlock, ErrorBlock, LoadingBlock, StatusPill } from "@/components/feedback";
import { Shell, type ShellUser } from "@/components/shell";
import { BorrowForm, ToolForm, type ToolDraft } from "@/components/tool-form";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { localCall } from "@/lib/local-client";
import { clientMode, errorMessage } from "@/lib/utils";

const HINTS: Record<string, string> = {
  user_maya: "Admin. Priya is waiting on your drill.",
  user_sam: "Your tent is overdue with Jonah.",
  user_priya: "You asked Maya for the cordless drill.",
  user_jonah: "The tent you borrowed from Sam is overdue.",
};

export function PublicScreen() {
  const mode = clientMode();
  if (mode === "unconfigured") return <Setup />;
  if (mode === "convex") return <ConvexPublic />;
  return <LocalPublic />;
}

export function BoardScreen() {
  return <Mode local={<LocalBoard />} convex={<ConvexBoard />} />;
}
export function ListingsScreen() {
  return <Mode local={<LocalListings />} convex={<ConvexListings />} />;
}
export function RequestsScreen() {
  return <Mode local={<LocalRequests />} convex={<ConvexRequests />} />;
}
export function IncomingScreen() {
  return <Mode local={<LocalIncoming />} convex={<ConvexIncoming />} />;
}
export function AdminScreen() {
  return <Mode local={<LocalAdmin />} convex={<ConvexAdmin />} />;
}
export function SignInScreen() {
  const mode = clientMode();
  if (mode === "convex") return <ClerkSignIn />;
  if (mode === "unconfigured") return <Setup />;
  return <LocalSignIn />;
}

function Mode({ local, convex }: { local: ReactNode; convex: ReactNode }) {
  const mode = clientMode();
  if (mode === "convex") return convex;
  if (mode === "local") return local;
  return <Setup />;
}

function useLocalResource<T>(op: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await localCall<T>(op));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  }, [op]);
  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);
  return { data, error, loading, reload };
}

function useSignOut() {
  const router = useRouter();
  return async () => {
    await localCall("signOut");
    router.push("/");
    router.refresh();
  };
}

async function act(op: string, args: Record<string, unknown>, reload: () => Promise<void>, success: string) {
  await localCall(op, args);
  toast.success(success);
  await reload();
}

function LocalPublic() {
  const resource = useLocalResource<PublicTool[]>("publicTools");
  const session = useLocalResource<ShellUser | null>("session");
  const signOut = useSignOut();
  return (
    <Shell user={session.data ?? null} onSignOut={session.data ? () => void signOut() : undefined}>
      <Hero signedIn={Boolean(session.data)} />
      {resource.loading ? <LoadingBlock label="Checking the board…" /> : null}
      {resource.error ? <ErrorBlock message={resource.error} onRetry={() => void resource.reload()} /> : null}
      {resource.data && resource.data.length === 0 ? (
        <EmptyBlock title="The board is clear" body="Nothing is free to borrow right now. Sign in to list a tool from the garage." />
      ) : null}
      {resource.data && resource.data.length > 0 ? <PublicList tools={resource.data} /> : null}
    </Shell>
  );
}

function LocalBoard() {
  const resource = useLocalResource<{ user: ShellUser; tools: BoardTool[] }>("board");
  const signOut = useSignOut();
  const [category, setCategory] = useState("all");
  const [borrow, setBorrow] = useState<BoardTool | null>(null);
  const [pending, setPending] = useState(false);
  const tools = (resource.data?.tools ?? []).filter((tool) => category === "all" || tool.category === category);
  return (
    <Shell user={resource.data?.user ?? null} onSignOut={() => void signOut()}>
      <PageTitle kicker="The whole street" title="Tools on the board" body="Filter by category. Ask for a date range when a tool isn’t yours." />
      <CategoryFilter value={category} onChange={setCategory} />
      {resource.loading ? <LoadingBlock label="Loading the board…" /> : null}
      {resource.error ? <ErrorBlock message={resource.error} onRetry={() => void resource.reload()} /> : null}
      {resource.data && tools.length === 0 ? <EmptyBlock title="Nothing in this category" body="Try another filter, or list something of your own." /> : null}
      <div className="mt-6 grid gap-4">
        {tools.map((tool) => (
          <article key={tool.id} className="rounded-3xl border border-line bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-serif text-2xl">{tool.name}</h2>
                <p className="mt-1 text-sm text-muted">
                  {tool.categoryLabel} · {tool.conditionLabel}
                  {tool.mine ? " · Your listing" : ` · ${tool.ownerFirstName}`}
                  {tool.ownerTrusted ? " · Trusted lender" : ""}
                </p>
              </div>
              <StatusPill value={tool.availability} />
            </div>
            <p className="mt-3 max-w-2xl text-ink/90">{tool.description}</p>
            {!tool.mine ? (
              <Button className="mt-4" type="button" variant="outline" onClick={() => setBorrow(tool)}>
                {tool.availability === "on_loan" ? "Request other dates" : "Request to borrow"}
              </Button>
            ) : null}
          </article>
        ))}
      </div>
      <Dialog open={Boolean(borrow)} onOpenChange={(open) => !open && setBorrow(null)} title={borrow ? `Borrow the ${borrow.name}` : "Borrow"} description="The lender approves or declines. You can’t borrow your own listing.">
        <BorrowForm
          pending={pending}
          onSubmit={async (startDate, endDate) => {
            if (!borrow) return;
            setPending(true);
            try {
              await act("requestLoan", { toolId: borrow.id, startDate, endDate }, resource.reload, "Request sent to the lender.");
              setBorrow(null);
            } finally {
              setPending(false);
            }
          }}
        />
      </Dialog>
    </Shell>
  );
}

function LocalListings() {
  const resource = useLocalResource<{ user: ShellUser; listings: ListingCard[] }>("listings");
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ListingCard | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Shell user={resource.data?.user ?? null} onSignOut={() => void signOut()}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle kicker="Your garage" title="My listings" body="Create, edit, and remove only the tools you listed. A tool that’s out on loan stays listed until you mark it returned." />
        <Button type="button" onClick={() => setOpen(true)}>List a tool</Button>
      </div>
      {resource.loading ? <LoadingBlock label="Loading your listings…" /> : null}
      {resource.error ? <ErrorBlock message={resource.error} onRetry={() => void resource.reload()} /> : null}
      {resource.data && resource.data.listings.length === 0 ? (
        <EmptyBlock title="You haven’t listed a tool yet" body="Put a drill, a tent, or a Dutch oven on the board." />
      ) : null}
      <div className="mt-6 grid gap-4">
        {resource.data?.listings.map((tool) => (
          <article key={tool.id} className="rounded-3xl border border-line bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-serif text-2xl">{tool.name}</h2>
                <p className="mt-1 text-sm text-muted">{tool.categoryLabel} · {tool.conditionLabel}</p>
              </div>
              <StatusPill value={tool.availability} />
            </div>
            <p className="mt-3">{tool.description}</p>
            <div className="mt-4 flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(tool)}>Edit</Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => void act("removeTool", { toolId: tool.id }, resource.reload, "Listing removed.").catch((reason) => toast.error(errorMessage(reason)))}
              >
                Remove
              </Button>
            </div>
          </article>
        ))}
      </div>
      <Dialog open={open} onOpenChange={setOpen} title="List a tool" description="Name, category, condition, and a short description. Neighbors will see this once they’re signed in.">
        <ToolForm
          submitLabel="Put it on the board"
          pending={pending}
          onSubmit={async (draft) => {
            setPending(true);
            try {
              await act("createTool", draft, resource.reload, "Listing is on the board.");
              setOpen(false);
            } finally {
              setPending(false);
            }
          }}
        />
      </Dialog>
      <Dialog open={Boolean(editing)} onOpenChange={(next) => !next && setEditing(null)} title="Edit listing">
        {editing ? (
          <ToolForm
            initial={editing}
            submitLabel="Save changes"
            pending={pending}
            onSubmit={async (draft: ToolDraft) => {
              setPending(true);
              try {
                await act("updateTool", { toolId: editing.id, ...draft }, resource.reload, "Listing updated.");
                setEditing(null);
              } finally {
                setPending(false);
              }
            }}
          />
        ) : null}
      </Dialog>
    </Shell>
  );
}

function LocalRequests() {
  const resource = useLocalResource<{ user: ShellUser; loans: LoanCard[] }>("requests");
  const signOut = useSignOut();
  return (
    <Shell user={resource.data?.user ?? null} onSignOut={() => void signOut()}>
      <PageTitle kicker="What you asked for" title="My requests" body="Cancel a request while it’s still pending. Overdue loans stay here until the lender marks them returned." />
      <LoanList
        loading={resource.loading}
        error={resource.error}
        loans={resource.data?.loans}
        emptyTitle="No requests yet"
        emptyBody="When you ask to borrow something, it shows up here."
        onRetry={() => void resource.reload()}
        counterpartyLabel="Lender"
        action={(loan) =>
          loan.status === "pending" ? (
            <Button type="button" variant="outline" size="sm" onClick={() => void act("cancel", { loanId: loan.id }, resource.reload, "Request cancelled.").catch((reason) => toast.error(errorMessage(reason)))}>
              Cancel request
            </Button>
          ) : null
        }
      />
    </Shell>
  );
}

function LocalIncoming() {
  const resource = useLocalResource<{ user: ShellUser; loans: LoanCard[] }>("incoming");
  const signOut = useSignOut();
  return (
    <Shell user={resource.data?.user ?? null} onSignOut={() => void signOut()}>
      <PageTitle kicker="Your tools" title="Incoming requests" body="Approve or decline requests for tools you listed. Mark a loan returned when it’s back." />
      <LoanList
        loading={resource.loading}
        error={resource.error}
        loans={resource.data?.loans}
        emptyTitle="No one is waiting"
        emptyBody="Requests for your tools will land here."
        onRetry={() => void resource.reload()}
        counterpartyLabel="Borrower"
        action={(loan) => (
          <div className="flex flex-wrap gap-2">
            {loan.status === "pending" ? (
              <>
                <Button type="button" size="sm" variant="moss" onClick={() => void act("approve", { loanId: loan.id }, resource.reload, "Request approved.").catch((reason) => toast.error(errorMessage(reason)))}>Approve</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => void act("decline", { loanId: loan.id }, resource.reload, "Request declined.").catch((reason) => toast.error(errorMessage(reason)))}>Decline</Button>
              </>
            ) : null}
            {loan.status === "approved" ? (
              <Button type="button" size="sm" onClick={() => void act("return", { loanId: loan.id }, resource.reload, "Marked returned.").catch((reason) => toast.error(errorMessage(reason)))}>Mark returned</Button>
            ) : null}
          </div>
        )}
      />
    </Shell>
  );
}

function LocalAdmin() {
  const resource = useLocalResource<{ user: ShellUser; snapshot: AdminSnapshot }>("admin");
  const signOut = useSignOut();
  const snapshot = resource.data?.snapshot;
  return (
    <Shell user={resource.data?.user ?? null} onSignOut={() => void signOut()}>
      <PageTitle kicker="Moderation" title="Admin" body="Remove any listing, review every loan, and mark a neighbor as a trusted lender. Approval still belongs to the person who listed the tool." />
      {resource.loading ? <LoadingBlock label="Loading the admin desk…" /> : null}
      {resource.error ? <ErrorBlock message={resource.error} onRetry={() => void resource.reload()} /> : null}
      {snapshot ? (
        <div className="mt-8 space-y-10">
          <section>
            <h2 className="font-serif text-2xl">All loans</h2>
            {snapshot.loans.length === 0 ? <EmptyBlock title="No loans yet" body="Requests will show up here." /> : null}
            <div className="mt-4 grid gap-3">
              {snapshot.loans.map((loan) => (
                <div key={loan.id} className="rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{loan.toolName}</p>
                    <div className="flex gap-2">
                      {loan.overdue ? <StatusPill value="overdue" /> : null}
                      <StatusPill value={loan.status} />
                    </div>
                  </div>
                  <p className="mt-1 text-muted">
                    {loan.borrowerFirstName} borrowed from {loan.lenderFirstName}
                    {loan.lenderTrusted ? " (trusted)" : ""} · {loan.startDate} to {loan.endDate}
                  </p>
                  {loan.automation ? <p className="mt-1 text-moss-deep">{loan.automation}</p> : null}
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2 className="font-serif text-2xl">Listings</h2>
            <div className="mt-4 grid gap-3">
              {snapshot.listings.map((listing) => (
                <div key={listing.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3">
                  <div>
                    <p className="font-semibold">{listing.name}</p>
                    <p className="text-sm text-muted">{listing.categoryLabel} · {listing.ownerFirstName}{listing.removed ? " · Removed" : ""}{listing.onLoan ? " · On loan" : ""}</p>
                  </div>
                  {!listing.removed ? (
                    <Button type="button" variant="danger" size="sm" onClick={() => void act("removeTool", { toolId: listing.id }, resource.reload, "Listing removed.").catch((reason) => toast.error(errorMessage(reason)))}>
                      Remove
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2 className="font-serif text-2xl">Neighbors</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {snapshot.neighbors.map((neighbor) => (
                <div key={neighbor.id} className="rounded-2xl border border-line bg-card px-4 py-3">
                  <p className="font-semibold">{neighbor.firstName}</p>
                  <p className="text-sm text-muted">{neighbor.role === "admin" ? "Admin" : "Member"} · {neighbor.listings} listings</p>
                  <Button
                    className="mt-3"
                    type="button"
                    size="sm"
                    variant={neighbor.trusted ? "outline" : "moss"}
                    onClick={() => void act("setTrusted", { userId: neighbor.id, trusted: !neighbor.trusted }, resource.reload, neighbor.trusted ? "Trusted lender removed." : "Marked as a trusted lender.").catch((reason) => toast.error(errorMessage(reason)))}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {neighbor.trusted ? "Remove trusted lender" : "Mark as trusted"}
                  </Button>
                </div>
              ))}
            </div>
          </section>
          <section>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-2xl">Automation</h2>
              <Button type="button" variant="outline" size="sm" onClick={() => void act("retry", {}, resource.reload, "Retry queued.").catch((reason) => toast.error(errorMessage(reason)))}>
                Retry failed deliveries
              </Button>
            </div>
            {snapshot.automations.length === 0 ? <EmptyBlock title="No workflow events yet" body="Notifications and reminders will show up here without email addresses." /> : null}
            <ul className="mt-4 space-y-2">
              {snapshot.automations.map((event) => (
                <li key={event.id} className="rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                  <span className="font-semibold">{event.summary}</span>
                  <span className="text-muted"> · {event.kind.replaceAll("_", " ")} · {event.status} · {event.when}</span>
                </li>
              ))}
            </ul>
            {snapshot.outbox.length > 0 ? (
              <ul className="mt-4 space-y-2 text-sm text-muted">
                {snapshot.outbox.map((item) => (
                  <li key={item.id}>
                    Delivery {item.event} · {item.status}
                    {item.attempts ? ` · ${item.attempts} attempts` : ""}
                    {item.lastError ? ` · ${item.lastError}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          <section>
            <h2 className="font-serif text-2xl">Audit log</h2>
            {snapshot.audits.length === 0 ? <EmptyBlock title="No sensitive changes yet" body="Approvals, removals, and trust changes are recorded here." /> : null}
            <ul className="mt-4 space-y-2">
              {snapshot.audits.map((event) => (
                <li key={event.id} className="rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                  <span className="font-semibold">{event.summary}</span>
                  <span className="text-muted"> · {event.action} · {event.when}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}
    </Shell>
  );
}

function LocalSignIn() {
  const resource = useLocalResource<Array<{ id: string; name: string; role: "member" | "admin" }>>("neighbors");
  const params = useSearchParams();
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  return (
    <Shell user={null}>
      <PageTitle kicker="Maple Court" title="Sign in to lend or borrow" body="This preview lets you step into a neighbor. A real deployment uses Clerk, and the role still comes from Convex, not from the button you press." />
      {resource.loading ? <LoadingBlock label="Finding neighbors…" /> : null}
      {resource.error ? <ErrorBlock message={resource.error} onRetry={() => void resource.reload()} /> : null}
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {resource.data?.map((person) => (
          <button
            key={person.id}
            type="button"
            disabled={pending !== null}
            onClick={() => {
              setPending(person.id);
              void localCall("signIn", { userId: person.id })
                .then(() => router.push(params.get("next") || "/board"))
                .catch((reason) => {
                  toast.error(errorMessage(reason));
                  setPending(null);
                });
            }}
            className="rounded-3xl border border-line bg-card p-5 text-left hover:border-moss"
          >
            <p className="font-serif text-2xl">{person.name}</p>
            <p className="mt-1 text-sm text-muted">{person.role === "admin" ? "Admin" : "Member"}</p>
            <p className="mt-3 text-sm">{HINTS[person.id] ?? "Browse the board and make a request."}</p>
            <p className="mt-4 text-sm font-semibold text-moss">{pending === person.id ? "Signing in…" : "Continue"}</p>
          </button>
        ))}
      </div>
    </Shell>
  );
}

function LoanList({
  loading,
  error,
  loans,
  emptyTitle,
  emptyBody,
  onRetry,
  counterpartyLabel,
  action,
}: {
  loading: boolean;
  error: string | null;
  loans: LoanCard[] | undefined;
  emptyTitle: string;
  emptyBody: string;
  onRetry: () => void;
  counterpartyLabel: string;
  action: (loan: LoanCard) => ReactNode;
}) {
  if (loading) return <LoadingBlock label="Loading requests…" />;
  if (error) return <ErrorBlock message={error} onRetry={onRetry} />;
  if (loans && loans.length === 0) return <EmptyBlock title={emptyTitle} body={emptyBody} />;
  return (
    <div className="mt-6 grid gap-4">
      {loans?.map((loan) => (
        <article key={loan.id} className="rounded-3xl border border-line bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl">{loan.toolName}</h2>
              <p className="mt-1 text-sm text-muted">
                {loan.categoryLabel} · {counterpartyLabel} {loan.counterpartyFirstName} · {loan.startDate} to {loan.endDate}
              </p>
            </div>
            <div className="flex gap-2">
              {loan.overdue ? <StatusPill value="overdue" /> : null}
              <StatusPill value={loan.status} />
            </div>
          </div>
          {loan.overdue ? <p className="mt-3 text-sm text-clay">{loan.daysOverdue} day{loan.daysOverdue === 1 ? "" : "s"} past the return date.</p> : null}
          {loan.automation ? <p className="mt-2 text-sm text-moss-deep">{loan.automation}</p> : null}
          <div className="mt-4">{action(loan)}</div>
        </article>
      ))}
    </div>
  );
}

function CategoryFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const options = [
    { id: "all", label: "All" },
    { id: "power", label: "Power" },
    { id: "garden", label: "Garden" },
    { id: "kitchen", label: "Kitchen" },
    { id: "camping", label: "Camping" },
    { id: "bikes", label: "Bikes" },
    { id: "other", label: "Other" },
  ];
  return (
    <div className="mt-6 flex gap-2 overflow-x-auto" role="group" aria-label="Filter by category">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onChange(option.id)}
          className={`rounded-full px-3 py-1.5 text-sm font-semibold ${value === option.id ? "bg-moss text-white" : "bg-card text-ink border border-line"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function PublicList({ tools }: { tools: PublicTool[] }) {
  return (
    <ol className="mt-8 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-card">
      {tools.map((tool, index) => (
        <li key={`${tool.name}-${tool.category}`} className="flex items-baseline justify-between gap-4 px-5 py-4">
          <span className="font-serif text-xl">
            <span className="mr-3 text-sm text-muted">{String(index + 1).padStart(2, "0")}</span>
            {tool.name}
          </span>
          <span className="text-sm text-muted">{tool.category}</span>
        </li>
      ))}
    </ol>
  );
}

function Hero({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="mb-10 max-w-2xl">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-moss">Neighborhood tool library</p>
      <h1 className="mt-3 font-serif text-5xl leading-none tracking-tight sm:text-6xl">Borrow what you need. Lend what you don’t.</h1>
      <p className="mt-4 text-lg text-muted">
        LendLoop is a board for tools that would otherwise sit in the garage. Available tools are listed here by name and category only.
      </p>
      <div className="mt-6">
        {signedIn ? (
          <Button asChild>
            <Link href="/board">Go to the board</Link>
          </Button>
        ) : (
          <Button asChild>
            <Link href="/sign-in">Sign in to lend or borrow</Link>
          </Button>
        )}
      </div>
    </section>
  );
}

function PageTitle({ kicker, title, body }: { kicker: string; title: string; body: string }) {
  return (
    <div className="max-w-2xl">
      <p className="text-sm font-semibold uppercase tracking-[0.16em] text-moss">{kicker}</p>
      <h1 className="mt-2 font-serif text-4xl tracking-tight">{title}</h1>
      <p className="mt-3 text-muted">{body}</p>
    </div>
  );
}

export function Setup() {
  return (
    <Shell user={null}>
      <PageTitle
        kicker="Setup"
        title="Connect LendLoop"
        body="Copy .env.example to .env.local. Use Clerk and Convex for a real board, or set the local preview flags to click through without accounts."
      />
      <ul className="mt-6 max-w-xl list-disc space-y-2 pl-5 text-sm text-muted">
        <li>NEXT_PUBLIC_DATA_MODE=convex and NEXT_PUBLIC_AUTH_MODE=clerk, plus the Clerk and Convex keys.</li>
        <li>Or NEXT_PUBLIC_DATA_MODE=local and LENDLOOP_LOCAL_API=1 for this machine only.</li>
      </ul>
    </Shell>
  );
}

function ConvexPublic() {
  const tools = useQuery(api.tools.listPublic);
  const me = useQuery(api.users.me);
  const { signOut } = useClerk();
  const user = me ? { id: me.id, name: me.name, firstName: me.name.split(" ")[0] || me.name, role: me.role, trusted: me.trusted } : null;
  return (
    <Shell user={user} onSignOut={user ? () => void signOut() : undefined}>
      <Hero signedIn={Boolean(user)} />
      {tools === undefined ? <LoadingBlock label="Checking the board…" /> : null}
      {tools && tools.length === 0 ? <EmptyBlock title="The board is clear" body="Nothing is free to borrow right now. Sign in to list a tool." /> : null}
      {tools && tools.length > 0 ? <PublicList tools={tools} /> : null}
    </Shell>
  );
}

function ConvexBoard() {
  return <ConvexGate>{(user) => <ConvexBoardBody user={user} />}</ConvexGate>;
}
function ConvexBoardBody({ user }: { user: ShellUser }) {
  const tools = useQuery(api.tools.listBoard);
  const request = useMutation(api.loans.request);
  const [category, setCategory] = useState("all");
  const [borrow, setBorrow] = useState<BoardTool | null>(null);
  const [pending, setPending] = useState(false);
  const visible = (tools ?? []).filter((tool) => category === "all" || tool.category === category);
  const signOut = useClerk().signOut;
  return (
    <Shell user={user} onSignOut={() => void signOut()}>
      <PageTitle kicker="The whole street" title="Tools on the board" body="Filter by category. Ask for a date range when a tool isn’t yours." />
      <CategoryFilter value={category} onChange={setCategory} />
      {tools === undefined ? <LoadingBlock label="Loading the board…" /> : null}
      {tools && visible.length === 0 ? <EmptyBlock title="Nothing in this category" body="Try another filter, or list something of your own." /> : null}
      <div className="mt-6 grid gap-4">
        {visible.map((tool) => (
          <article key={tool.id} className="rounded-3xl border border-line bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-serif text-2xl">{tool.name}</h2>
                <p className="mt-1 text-sm text-muted">{tool.categoryLabel} · {tool.conditionLabel}{tool.mine ? " · Your listing" : ` · ${tool.ownerFirstName}`}{tool.ownerTrusted ? " · Trusted lender" : ""}</p>
              </div>
              <StatusPill value={tool.availability} />
            </div>
            <p className="mt-3">{tool.description}</p>
            {!tool.mine ? <Button className="mt-4" type="button" variant="outline" onClick={() => setBorrow(tool)}>{tool.availability === "on_loan" ? "Request other dates" : "Request to borrow"}</Button> : null}
          </article>
        ))}
      </div>
      <Dialog open={Boolean(borrow)} onOpenChange={(open) => !open && setBorrow(null)} title={borrow ? `Borrow the ${borrow.name}` : "Borrow"}>
        <BorrowForm
          pending={pending}
          onSubmit={async (startDate, endDate) => {
            if (!borrow) return;
            setPending(true);
            try {
              await request({ toolId: borrow.id, startDate, endDate });
              toast.success("Request sent to the lender.");
              setBorrow(null);
            } catch (reason) {
              throw new Error(errorMessage(reason));
            } finally {
              setPending(false);
            }
          }}
        />
      </Dialog>
    </Shell>
  );
}

function ConvexListings() {
  return (
    <ConvexGate>
      {(user) => <ConvexListingsBody user={user} />}
    </ConvexGate>
  );
}
function ConvexListingsBody({ user }: { user: ShellUser }) {
  const listings = useQuery(api.tools.listMine);
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const signOut = useClerk().signOut;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ListingCard | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Shell user={user} onSignOut={() => void signOut()}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle kicker="Your garage" title="My listings" body="Create, edit, and remove only the tools you listed." />
        <Button type="button" onClick={() => setOpen(true)}>List a tool</Button>
      </div>
      {listings === undefined ? <LoadingBlock label="Loading your listings…" /> : null}
      {listings && listings.length === 0 ? <EmptyBlock title="You haven’t listed a tool yet" body="Put a drill, a tent, or a Dutch oven on the board." /> : null}
      <div className="mt-6 grid gap-4">
        {listings?.map((tool) => (
          <article key={tool.id} className="rounded-3xl border border-line bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 className="font-serif text-2xl">{tool.name}</h2>
              <StatusPill value={tool.availability} />
            </div>
            <p className="mt-1 text-sm text-muted">{tool.categoryLabel} · {tool.conditionLabel}</p>
            <p className="mt-3">{tool.description}</p>
            <div className="mt-4 flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setEditing(tool)}>Edit</Button>
              <Button type="button" size="sm" variant="danger" onClick={() => void remove({ toolId: tool.id }).then(() => toast.success("Listing removed.")).catch((reason) => toast.error(errorMessage(reason)))}>Remove</Button>
            </div>
          </article>
        ))}
      </div>
      <Dialog open={open} onOpenChange={setOpen} title="List a tool">
        <ToolForm pending={pending} submitLabel="Put it on the board" onSubmit={async (draft) => {
          setPending(true);
          try {
            await create(draft);
            toast.success("Listing is on the board.");
            setOpen(false);
          } catch (reason) {
            throw new Error(errorMessage(reason));
          } finally {
            setPending(false);
          }
        }} />
      </Dialog>
      <Dialog open={Boolean(editing)} onOpenChange={(next) => !next && setEditing(null)} title="Edit listing">
        {editing ? (
          <ToolForm initial={editing} pending={pending} submitLabel="Save changes" onSubmit={async (draft) => {
            setPending(true);
            try {
              await update({ toolId: editing.id, ...draft });
              toast.success("Listing updated.");
              setEditing(null);
            } catch (reason) {
              throw new Error(errorMessage(reason));
            } finally {
              setPending(false);
            }
          }} />
        ) : null}
      </Dialog>
    </Shell>
  );
}

function ConvexRequests() {
  return <ConvexGate>{(user) => <ConvexLoanPage user={user} which="mine" />}</ConvexGate>;
}
function ConvexIncoming() {
  return <ConvexGate>{(user) => <ConvexLoanPage user={user} which="incoming" />}</ConvexGate>;
}

function ConvexLoanPage({ user, which }: { user: ShellUser; which: "mine" | "incoming" }) {
  const loans = useQuery(which === "mine" ? api.loans.listMine : api.loans.listIncoming);
  const cancel = useMutation(api.loans.cancel);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const markReturned = useMutation(api.loans.markReturned);
  const signOut = useClerk().signOut;
  const run = async (fn: () => Promise<unknown>, success: string) => {
    try {
      await fn();
      toast.success(success);
    } catch (reason) {
      toast.error(errorMessage(reason));
    }
  };
  return (
    <Shell user={user} onSignOut={() => void signOut()}>
      <PageTitle
        kicker={which === "mine" ? "What you asked for" : "Your tools"}
        title={which === "mine" ? "My requests" : "Incoming requests"}
        body={which === "mine" ? "Cancel a request while it’s still pending." : "Approve, decline, or mark a loan returned."}
      />
      <LoanList
        loading={loans === undefined}
        error={null}
        loans={loans ?? undefined}
        emptyTitle={which === "mine" ? "No requests yet" : "No one is waiting"}
        emptyBody={which === "mine" ? "When you ask to borrow something, it shows up here." : "Requests for your tools will land here."}
        onRetry={() => undefined}
        counterpartyLabel={which === "mine" ? "Lender" : "Borrower"}
        action={(loan) =>
          which === "mine" ? (
            loan.status === "pending" ? (
              <Button type="button" size="sm" variant="outline" onClick={() => void run(() => cancel({ loanId: loan.id }), "Request cancelled.")}>Cancel request</Button>
            ) : null
          ) : (
            <div className="flex flex-wrap gap-2">
              {loan.status === "pending" ? (
                <>
                  <Button type="button" size="sm" variant="moss" onClick={() => void run(() => approve({ loanId: loan.id }), "Request approved.")}>Approve</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void run(() => decline({ loanId: loan.id }), "Request declined.")}>Decline</Button>
                </>
              ) : null}
              {loan.status === "approved" ? <Button type="button" size="sm" onClick={() => void run(() => markReturned({ loanId: loan.id }), "Marked returned.")}>Mark returned</Button> : null}
            </div>
          )
        }
      />
    </Shell>
  );
}

function ConvexAdmin() {
  return <ConvexGate>{(user) => <ConvexAdminBody user={user} />}</ConvexGate>;
}
function ConvexAdminBody({ user }: { user: ShellUser }) {
  const snapshot = useQuery(api.admin.overview);
  const setTrusted = useMutation(api.admin.setTrusted);
  const remove = useMutation(api.tools.remove);
  const retry = useMutation(api.admin.retryDeliveries);
  const signOut = useClerk().signOut;
  const run = async (fn: () => Promise<unknown>, success: string) => {
    try {
      await fn();
      toast.success(success);
    } catch (reason) {
      toast.error(errorMessage(reason));
    }
  };
  return (
    <Shell user={user} onSignOut={() => void signOut()}>
      <PageTitle kicker="Moderation" title="Admin" body="Remove any listing, review every loan, and mark a trusted lender." />
      {snapshot === undefined ? <LoadingBlock label="Loading the admin desk…" /> : null}
      {snapshot ? (
        <div className="mt-8 space-y-8">
          <section>
            <h2 className="font-serif text-2xl">All loans</h2>
            <div className="mt-4 grid gap-3">
              {snapshot.loans.map((loan) => (
                <div key={loan.id} className="rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                  <p className="font-semibold">{loan.toolName}</p>
                  <p className="text-muted">{loan.borrowerFirstName} from {loan.lenderFirstName} · {loan.status}{loan.overdue ? " · overdue" : ""}</p>
                  {loan.automation ? <p className="text-moss-deep">{loan.automation}</p> : null}
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2 className="font-serif text-2xl">Listings</h2>
            <div className="mt-4 grid gap-3">
              {snapshot.listings.filter((listing) => !listing.removed).map((listing) => (
                <div key={listing.id} className="flex items-center justify-between rounded-2xl border border-line bg-card px-4 py-3">
                  <p>{listing.name} · {listing.ownerFirstName}</p>
                  <Button type="button" size="sm" variant="danger" onClick={() => void run(() => remove({ toolId: listing.id }), "Listing removed.")}>Remove</Button>
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2 className="font-serif text-2xl">Neighbors</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {snapshot.neighbors.map((neighbor) => (
                <div key={neighbor.id} className="rounded-2xl border border-line bg-card px-4 py-3">
                  <p className="font-semibold">{neighbor.firstName}</p>
                  <Button className="mt-3" type="button" size="sm" variant={neighbor.trusted ? "outline" : "moss"} onClick={() => void run(() => setTrusted({ userId: neighbor.id, trusted: !neighbor.trusted }), "Trust updated.")}>
                    {neighbor.trusted ? "Remove trusted lender" : "Mark as trusted"}
                  </Button>
                </div>
              ))}
            </div>
          </section>
          <section>
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-2xl">Audit and automation</h2>
              <Button type="button" size="sm" variant="outline" onClick={() => void run(() => retry({}), "Retry queued.")}>Retry failed deliveries</Button>
            </div>
            <ul className="mt-4 space-y-2 text-sm">
              {snapshot.audits.map((event) => <li key={event.id}>{event.summary} · {event.when}</li>)}
              {snapshot.automations.map((event) => <li key={event.id}>{event.summary} · {event.when}</li>)}
            </ul>
          </section>
        </div>
      ) : null}
    </Shell>
  );
}

function ConvexGate({ children }: { children: (user: ShellUser) => ReactNode }) {
  const me = useQuery(api.users.me);
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (isLoaded && !isSignedIn) router.replace("/sign-in");
  }, [isLoaded, isSignedIn, router]);
  if (!isLoaded || me === undefined) {
    return (
      <Shell user={null}>
        <LoadingBlock label="Checking your session…" />
      </Shell>
    );
  }
  if (!me) {
    return (
      <Shell user={null}>
        <EmptyBlock title="Finish signing in" body="Your account hasn’t synced yet. Refresh in a moment." />
      </Shell>
    );
  }
  const user: ShellUser = {
    id: me.id,
    name: me.name,
    firstName: me.name.split(" ")[0] || me.name,
    role: me.role,
    trusted: me.trusted,
  };
  return children(user);
}

function ClerkSignIn() {
  return (
    <Shell user={null}>
      <div className="mx-auto max-w-md">
        <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" />
      </div>
    </Shell>
  );
}
