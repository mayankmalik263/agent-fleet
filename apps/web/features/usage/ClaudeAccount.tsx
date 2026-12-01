"use client";
import { UserCheck, UserX } from "lucide-react";
import { useSystemStatus } from "@/hooks/queries";
import type { JsonObject, SystemStatus } from "@/lib/types";

const PLAN_NAMES: Record<string, string> = { pro: "Claude Pro", max: "Claude Max", team: "Claude Team", enterprise: "Claude Enterprise" };

export interface ClaudeAccountInfo {
  signedIn: boolean;
  plan: string | null;
  email: string | null;
}

function isObject(value: unknown): value is JsonObject {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** The Claude account that runs use, from the local Claude Code login (GET /system/status). */
export function claudeAccount(status: SystemStatus | undefined): ClaudeAccountInfo | null {
  const provider = status?.providers.find((p) => p.provider === "claude_code_local");
  if (!provider) return null;
  const auth = isObject(provider.details["auth"]) ? provider.details["auth"] : {};
  const plan = typeof auth["subscriptionType"] === "string" ? auth["subscriptionType"].toLowerCase() : "";
  return {
    signedIn: auth["loggedIn"] === true,
    plan: plan ? (PLAN_NAMES[plan] ?? `Claude ${plan[0].toUpperCase()}${plan.slice(1)}`) : null,
    email: typeof auth["email"] === "string" ? auth["email"] : null,
  };
}

/** Header chip: "Runs use: Claude Pro · you@example.com". Each person uses their own Claude login. */
export function ClaudeAccountChip() {
  const status = useSystemStatus({ refetchInterval: 60_000 });
  const account = claudeAccount(status.data);
  if (!account) return null;
  if (!account.signedIn) {
    return (
      <span className="af-chip border-red/50 text-red" title="Open a terminal and run: claude auth login">
        <UserX aria-hidden size={12} /> Claude Code is not signed in
      </span>
    );
  }
  return (
    <span
      className="af-chip"
      title="Runs use your own Claude subscription through the Claude Code login on this computer. No API key is needed."
      aria-label={`Runs use ${account.plan ?? "your Claude account"}${account.email ? ` of ${account.email}` : ""}`}
    >
      <UserCheck aria-hidden size={12} className="text-green" />
      <span className="text-fg-2">Runs use:</span> {account.plan ?? "your Claude account"}
      {account.email ? <span className="max-w-[200px] truncate text-fg-3">· {account.email}</span> : null}
    </span>
  );
}
