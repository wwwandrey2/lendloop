"use client";

import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { clientMode } from "@/lib/utils";

export function SignUpScreen() {
  if (clientMode() !== "convex") {
    return (
      <Shell user={null}>
        <h1 className="font-serif text-4xl">Accounts are created in Clerk</h1>
        <p className="mt-3 max-w-md text-muted">
          This preview uses the neighbors already on the board. In a Clerk deployment, new members sign up here and start as members.
        </p>
        <Link href="/sign-in" className="mt-6 inline-block font-semibold text-moss">
          Back to sign in
        </Link>
      </Shell>
    );
  }
  return (
    <Shell user={null}>
      <div className="mx-auto max-w-md">
        <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
      </div>
    </Shell>
  );
}
