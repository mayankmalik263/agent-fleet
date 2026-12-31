import type { Metadata } from "next";
import { Suspense } from "react";
import { PageFallback } from "@/components/shell/PageFallback";
import { SchedulesView } from "@/features/schedules/SchedulesView";

export const metadata: Metadata = { title: "Schedules - Agent Fleet" };

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SchedulesView />
    </Suspense>
  );
}
