import { Suspense } from "react";
import { PublicScreen } from "@/components/screens";

export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <PublicScreen />
    </Suspense>
  );
}
