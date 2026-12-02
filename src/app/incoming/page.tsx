import { Suspense } from "react";
import { IncomingScreen } from "@/components/screens";

export default function IncomingPage() {
  return (
    <Suspense fallback={null}>
      <IncomingScreen />
    </Suspense>
  );
}
