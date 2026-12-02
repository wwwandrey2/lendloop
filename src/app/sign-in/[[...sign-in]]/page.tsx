import { Suspense } from "react";
import { SignInScreen } from "@/components/screens";

export default function SignInPage() {
  return (
    <Suspense fallback={null}>
      <SignInScreen />
    </Suspense>
  );
}
