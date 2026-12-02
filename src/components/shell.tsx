"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { localCall } from "@/lib/local-client";
import { clientMode } from "@/lib/utils";

const links = [
  { href: "/board", label: "Board" },
  { href: "/listings", label: "My listings" },
  { href: "/requests", label: "My requests" },
  { href: "/incoming", label: "Incoming" },
];

export type ShellUser = {
  id: string;
  name: string;
  firstName: string;
  role: "member" | "admin";
  trusted: boolean;
};

export function Shell({
  user,
  onSignOut,
  children,
}: {
  user: ShellUser | null;
  onSignOut?: () => void;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const mode = clientMode();
  const [fetched, setFetched] = useState<ShellUser | null>(null);
  useEffect(() => {
    if (user || mode !== "local") return;
    let active = true;
    void localCall<ShellUser | null>("session")
      .then((next) => {
        if (active && next) setFetched(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user, mode]);
  const session = user ?? fetched;
  const nav = session ? [...links, ...(session.role === "admin" ? [{ href: "/admin", label: "Admin" }] : [])] : [];

  return (
    <div className="min-h-full">
      <header className="border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4">
          <Link href="/" className="flex items-center gap-2">
            <Mark />
            <span className="font-serif text-2xl tracking-tight">LendLoop</span>
          </Link>
          {nav.length > 0 ? (
            <nav aria-label="Primary" className="flex flex-1 gap-1 overflow-x-auto">
              {nav.map((link) => {
                const active = pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold ${active ? "bg-ink text-paper" : "text-muted hover:bg-sand hover:text-ink"}`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>
          ) : (
            <div className="flex-1" />
          )}
          {session ? (
            <div className="flex items-center gap-3">
              <p className="text-sm">
                <span className="font-semibold">{session.name}</span>
                <span className="text-muted"> · {session.role === "admin" ? "Admin" : "Member"}</span>
              </p>
              {onSignOut ? (
                <button type="button" onClick={onSignOut} className="text-sm font-semibold text-moss hover:text-moss-deep">
                  Sign out
                </button>
              ) : null}
            </div>
          ) : (
            <Link href="/sign-in" className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper">
              Sign in to lend or borrow
            </Link>
          )}
        </div>
      </header>
      {mode === "local" ? (
        <p className="border-b border-line bg-sand px-4 py-2 text-center text-sm text-ink">
          Local preview. Clerk and Convex are not connected, and this board stays on this machine.
        </p>
      ) : null}
      <main className="mx-auto w-full max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}

function Mark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="#1e6b4f" />
      <path d="M9 14a5 5 0 1 1 5 5" fill="none" stroke="#f3eee4" strokeWidth="1.8" />
      <path d="M19 14a5 5 0 1 1-5-5" fill="none" stroke="#f3eee4" strokeWidth="1.8" />
    </svg>
  );
}
