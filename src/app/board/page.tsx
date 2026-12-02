import { Suspense } from "react";
import { BoardScreen } from "@/components/screens";

export default function BoardPage() {
  return (
    <Suspense fallback={null}>
      <BoardScreen />
    </Suspense>
  );
}
