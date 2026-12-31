// React Query hooks for accounts, chats, usage, schedules and projects.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { wb, type AccountRead, type ChatRead } from "@/lib/workbench";

export const wbKeys = {
  accounts: ["wb", "accounts"] as const,
  usage: (days: number) => ["wb", "usage", days] as const,
  now: ["wb", "now"] as const,
  chatsAll: ["wb", "chats"] as const,
  chats: (archived: boolean) => ["wb", "chats", archived] as const,
  chat: (id: string) => ["wb", "chat", id] as const,
  schedules: ["wb", "schedules"] as const,
  projects: ["wb", "projects"] as const,
  project: (folder: string) => ["wb", "project", folder] as const,
};

/** All accounts. While a check runs, it asks again soon. */
export function useAccounts() {
  return useQuery({
    queryKey: wbKeys.accounts,
    queryFn: wb.accounts,
    refetchInterval: (q) => (q.state.data?.accounts.some((a) => a.checking || a.status === "checking") ? 2_000 : 30_000),
  });
}

export function useAccountList(): AccountRead[] {
  return useAccounts().data?.accounts ?? [];
}

export function useUsage(days: number) {
  return useQuery({
    queryKey: wbKeys.usage(days),
    queryFn: () => wb.usage(days),
    refetchInterval: (q) => (q.state.data && !q.state.data.ready ? 4_000 : 60_000),
    placeholderData: (before) => before,
  });
}

export function useNowWorking() {
  return useQuery({ queryKey: wbKeys.now, queryFn: wb.now, refetchInterval: 4_000 });
}

export function useChats(archived = false) {
  return useQuery({ queryKey: wbKeys.chats(archived), queryFn: () => wb.chats(archived), refetchInterval: 4_000 });
}

const isOpen = (chat: ChatRead | undefined) => !!chat?.turns.some((t) => t.status === "running" || t.status === "queued");

/** One chat. While an answer comes in, it reads the chat again about once a second. */
export function useChat(id: string) {
  return useQuery({
    queryKey: wbKeys.chat(id),
    queryFn: () => wb.chat(id),
    refetchInterval: (q) => (isOpen(q.state.data) ? 900 : 6_000),
  });
}

export function useSchedules() {
  return useQuery({ queryKey: wbKeys.schedules, queryFn: wb.schedules, refetchInterval: 30_000 });
}

export function useProjects() {
  return useQuery({ queryKey: wbKeys.projects, queryFn: wb.projects, refetchInterval: 30_000 });
}

export function useProject(folder: string) {
  return useQuery({ queryKey: wbKeys.project(folder), queryFn: () => wb.project(folder), staleTime: 60_000 });
}

/** A change through the API. After it, the workspace data loads again. */
export function useChange<A, R>(fn: (arg: A) => Promise<R>, done?: (result: R, arg: A) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, arg) => done?.(result, arg),
    onSettled: () => void client.invalidateQueries({ queryKey: ["wb"] }),
  });
}

/** The time now, for texts such as "4 min ago". */
export function useClock(everyMs = 20_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}
