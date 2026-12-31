import type { Metadata } from "next";
import { Suspense } from "react";
import { PageFallback } from "@/components/shell/PageFallback";
import { AccountsView } from "@/features/accounts/AccountsView";

export const metadata: Metadata = { title: "Accounts - Agent Fleet" };

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <AccountsView />
    </Suspense>
  );
}
