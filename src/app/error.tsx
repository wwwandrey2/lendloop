"use client";

import { Button } from "@/components/ui/button";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      <h1 className="font-serif text-4xl">That didn’t load</h1>
      <p className="mt-3 text-muted">{error.message || "Something went wrong. Try again."}</p>
      <Button className="mt-6" type="button" onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
