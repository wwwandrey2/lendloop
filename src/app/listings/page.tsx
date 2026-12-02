import { Suspense } from "react";
import { ListingsScreen } from "@/components/screens";

export default function ListingsPage() {
  return (
    <Suspense fallback={null}>
      <ListingsScreen />
    </Suspense>
  );
}
