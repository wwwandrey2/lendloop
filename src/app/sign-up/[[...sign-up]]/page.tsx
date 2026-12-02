import { Suspense } from "react";
import { SignUpScreen } from "@/components/sign-up-screen";

export default function SignUpPage() {
  return (
    <Suspense fallback={null}>
      <SignUpScreen />
    </Suspense>
  );
}
