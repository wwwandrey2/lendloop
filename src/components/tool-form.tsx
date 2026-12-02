"use client";

import { useState, type ReactNode } from "react";
import { CATEGORIES, CONDITIONS } from "../../convex/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export type ToolDraft = {
  name: string;
  category: string;
  condition: string;
  description: string;
};

export function ToolForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
}: {
  initial?: ToolDraft;
  submitLabel: string;
  pending: boolean;
  onSubmit: (draft: ToolDraft) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ToolDraft>(
    initial ?? { name: "", category: "power", condition: "good", description: "" },
  );
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        void onSubmit(draft).catch((reason: unknown) => {
          setError(reason instanceof Error ? reason.message : "Could not save the listing.");
        });
      }}
    >
      <Field label="Name" htmlFor="tool-name">
        <Input
          id="tool-name"
          value={draft.name}
          maxLength={80}
          required
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" htmlFor="tool-category">
          <Select
            id="tool-category"
            value={draft.category}
            onChange={(value) => setDraft({ ...draft, category: value })}
            options={CATEGORIES.map((item) => ({ value: item.id, label: item.label }))}
          />
        </Field>
        <Field label="Condition" htmlFor="tool-condition">
          <Select
            id="tool-condition"
            value={draft.condition}
            onChange={(value) => setDraft({ ...draft, condition: value })}
            options={CONDITIONS.map((item) => ({ value: item.id, label: item.label }))}
          />
        </Field>
      </div>
      <Field label="Short description" htmlFor="tool-description">
        <Textarea
          id="tool-description"
          value={draft.description}
          maxLength={400}
          required
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
        />
      </Field>
      {error ? <p className="text-sm text-clay">{error}</p> : null}
      <Button type="submit" variant="moss" disabled={pending}>
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}

export function BorrowForm({
  pending,
  onSubmit,
}: {
  pending: boolean;
  onSubmit: (startDate: string, endDate: string) => Promise<void>;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        void onSubmit(startDate, endDate).catch((reason: unknown) => {
          setError(reason instanceof Error ? reason.message : "Could not open the request.");
        });
      }}
    >
      <p className="text-sm text-muted">Dates are calendar dates in UTC. Today is {today}. A loan can run up to 30 days.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="From" htmlFor="borrow-start">
          <Input id="borrow-start" type="date" min={today} value={startDate} required onChange={(event) => setStartDate(event.target.value)} />
        </Field>
        <Field label="Until" htmlFor="borrow-end">
          <Input id="borrow-end" type="date" min={startDate} value={endDate} required onChange={(event) => setEndDate(event.target.value)} />
        </Field>
      </div>
      {error ? <p className="text-sm text-clay">{error}</p> : null}
      <Button type="submit" variant="moss" disabled={pending}>
        {pending ? "Sending…" : "Request these dates"}
      </Button>
    </form>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function Select({
  id,
  value,
  onChange,
  options,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
