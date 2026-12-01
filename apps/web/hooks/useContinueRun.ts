"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import type { RunContinue } from "@/lib/types";
import { queryKeys } from "./queries";

/**
 * POST /api/v1/runs/{id}/continue, then show the new run.
 * A follow-up is a new run that continues the conversation in the same folder.
 */
export function useContinueRun(runId: string) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return useMutation({
    mutationFn: (body: RunContinue) => api.continueRun(runId, body),
    onSuccess: (run) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.runsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.overview });
      const params = new URLSearchParams(searchParams.toString());
      params.set("run", run.id);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
  });
}
