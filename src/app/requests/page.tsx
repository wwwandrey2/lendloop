import { Suspense } from "react";
import { RequestsScreen } from "@/components/screens";

export default function RequestsPage() {
  return (
    <Suspense fallback={null}>
      <RequestsScreen />
    </Suspense>
  );
}
