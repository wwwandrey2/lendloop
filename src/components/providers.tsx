"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { ConvexReactClient } from "convex/react";
import { useEffect, useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { Toaster } from "sonner";
import { api } from "../../convex/_generated/api";
import { clientMode } from "@/lib/utils";

export function Providers({ children }: { children: ReactNode }) {
  const mode = clientMode();
  return (
    <>
      {mode === "convex" ? <ClerkConvexProvider>{children}</ClerkConvexProvider> : children}
      <Toaster position="top-center" />
    </>
  );
}

function ClerkConvexProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL || "https://placeholder.convex.cloud"));
  return (
    <ClerkProvider>
      <ConvexProviderWithClerk client={client} useAuth={useAuth}>
        <SyncUser />
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}

function SyncUser() {
  const sync = useMutation(api.users.sync);
  const { isSignedIn } = useAuth();
  useEffect(() => {
    if (isSignedIn) void sync({});
  }, [isSignedIn, sync]);
  return null;
}
