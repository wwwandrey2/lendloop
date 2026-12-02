import { Button } from "@/components/ui/button";

export function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-live="polite">
      <p className="text-sm text-muted">{label}</p>
      <div className="h-20 animate-pulse rounded-2xl bg-sand" />
      <div className="h-20 animate-pulse rounded-2xl bg-sand" />
    </div>
  );
}

export function EmptyBlock({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-3xl border border-dashed border-line bg-card px-6 py-10">
      <h2 className="font-serif text-2xl">{title}</h2>
      <p className="mt-2 max-w-md text-muted">{body}</p>
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-3xl border border-clay/30 bg-card px-6 py-8">
      <h2 className="font-serif text-2xl">That didn’t load</h2>
      <p className="mt-2 max-w-md text-muted">{message}</p>
      <Button className="mt-4" onClick={onRetry} type="button">
        Try again
      </Button>
    </div>
  );
}

export function StatusPill({ value }: { value: string }) {
  const styles: Record<string, string> = {
    available: "bg-moss/10 text-moss-deep",
    on_loan: "bg-clay/10 text-clay",
    reserved: "bg-sand text-ink",
    pending: "bg-sand text-ink",
    approved: "bg-moss/10 text-moss-deep",
    declined: "bg-line text-muted",
    returned: "bg-line text-muted",
    cancelled: "bg-line text-muted",
    overdue: "bg-clay/15 text-clay",
  };
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${styles[value] ?? "bg-sand text-ink"}`}>
      {value.replaceAll("_", " ")}
    </span>
  );
}
