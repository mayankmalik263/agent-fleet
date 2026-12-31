import type { Metadata } from "next";
import { Suspense } from "react";
import { PageFallback } from "@/components/shell/PageFallback";
import { ChatsView } from "@/features/chats/ChatsView";

export const metadata: Metadata = { title: "Chats - Agent Fleet" };

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <ChatsView />
    </Suspense>
  );
}
