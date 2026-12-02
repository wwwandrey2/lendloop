import { Suspense } from "react";
import { AdminScreen } from "@/components/screens";

export default function AdminPage() {
  return (
    <Suspense fallback={null}>
      <AdminScreen />
    </Suspense>
  );
}
