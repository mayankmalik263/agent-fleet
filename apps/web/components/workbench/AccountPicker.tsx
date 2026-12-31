"use client";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { fullest, isUsable, STATUS_TEXT, type AccountChoice, type AccountRead } from "@/lib/workbench";
import { BrandMark } from "./BrandMark";
import { Rings } from "./Meter";

const modelLabel = (account: AccountRead, model: string) => account.models.find((m) => m.id === model)?.label ?? model;

/** The first account that can work now, else the first one. An account that is checked now counts, so the choice does not jump. */
export function firstAccount(accounts: AccountRead[]): AccountRead | undefined {
  return accounts.find(isUsable) ?? accounts.find((a) => a.enabled);
}

/** The pill "Claude work · sonnet". It opens a list of all accounts with what each has left, and the models. */
export function AccountPicker({
  accounts,
  value,
  onChange,
  up = false,
}: {
  accounts: AccountRead[];
  value: AccountChoice;
  onChange: (value: AccountChoice) => void;
  up?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const account = accounts.find((a) => a.id === value.account_id);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="af-btn max-w-[260px]"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`Account: ${account ? account.label : "none"}${value.model ? `, model ${value.model}` : ""}`}
        onClick={() => setOpen((v) => !v)}
      >
        {account ? <BrandMark engine={account.engine} /> : null}
        <span className="truncate">{account ? account.label : "Choose an account"}</span>
        {account && value.model ? <span className="truncate text-fg-3">· {modelLabel(account, value.model)}</span> : null}
        <ChevronDown aria-hidden size={14} className="shrink-0 text-fg-3" />
      </button>
      {open ? (
        <div
          id={listId}
          role="group"
          aria-label="Accounts and models"
          className={`af-card absolute right-0 z-30 w-[min(340px,calc(100vw-2rem))] overflow-hidden shadow-2xl max-sm:right-auto max-sm:left-0 ${up ? "bottom-full mb-2" : "top-full mt-2"}`}
        >
          <ul className="max-h-[260px] overflow-y-auto p-1.5">
            {accounts.map((a) => {
              const limit = fullest(a);
              const chosen = a.id === value.account_id;
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    className="af-row w-full disabled:opacity-50"
                    aria-pressed={chosen}
                    disabled={!isUsable(a) && a.status !== "full"}
                    onClick={() => onChange({ account_id: a.id, model: chosen ? value.model : "" })}
                  >
                    <Rings account={a} size={24} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate text-fg">
                        <BrandMark engine={a.engine} size={13} /> {a.label}
                      </span>
                      <span className="block truncate text-[12px] text-fg-3">
                        {!a.enabled ? "Switched off" : a.status !== "ready" ? STATUS_TEXT[a.status] : limit ? `${Math.round(limit.used_pct)}% used, ${limit.label.toLowerCase()}` : "Does not say its limits"}
                      </span>
                    </span>
                    {chosen ? <Check aria-hidden size={15} className="text-primary" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {account ? (
            <div className="border-t border-line-soft p-3">
              <ModelSelect account={account} value={value.model} onChange={(model) => onChange({ ...value, model })} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ModelSelect({ account, value, onChange }: { account: AccountRead; value: string; onChange: (model: string) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-[13px] text-fg-3">
        Model
      </label>
      <select id={id} className="af-input min-w-0 flex-1" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">The usual one</option>
        {value && !account.models.some((m) => m.id === value) ? <option value={value}>{value}</option> : null}
        {account.models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Two small selects (account and model) for forms and lists. */
export function AccountSelect({
  accounts,
  value,
  onChange,
  name,
  noOpus = false,
  auto,
  autoEngine,
}: {
  accounts: AccountRead[];
  value: AccountChoice | null;
  onChange: (value: AccountChoice | null) => void;
  /** Said to screen readers: "Account for coder-app". */
  name: string;
  /** Agents of a team run never use Opus. */
  noOpus?: boolean;
  /** Text of the choice "none", for example "Automatic". */
  auto?: string;
  /** The tool that "Automatic" means now. */
  autoEngine?: string;
}) {
  const account = accounts.find((a) => a.id === value?.account_id);
  const models = (account?.models ?? []).filter((m) => !noOpus || !/opus|fable/i.test(m.id));
  return (
    <span className="flex flex-wrap items-center gap-2">
      {account || autoEngine ? <BrandMark engine={account?.engine ?? autoEngine ?? ""} /> : null}
      <select
        aria-label={`Account for ${name}`}
        className="af-input min-w-0"
        value={value?.account_id ?? ""}
        onChange={(e) => onChange(e.target.value ? { account_id: e.target.value, model: "" } : null)}
      >
        {auto !== undefined || !account ? <option value="">{auto ?? "Choose an account"}</option> : null}
        {accounts.map((a) => (
          <option key={a.id} value={a.id} disabled={!a.enabled || a.status === "signed_out" || a.status === "not_installed"}>
            {a.label}
            {a.status === "full" ? " (no room left)" : ""}
          </option>
        ))}
      </select>
      {account && value ? (
        <select
          aria-label={`Model for ${name}`}
          className="af-input min-w-0"
          value={value.model}
          onChange={(e) => onChange({ account_id: value.account_id, model: e.target.value })}
        >
          <option value="">Usual model</option>
          {value.model && !models.some((m) => m.id === value.model) ? <option value={value.model}>{value.model}</option> : null}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      ) : null}
    </span>
  );
}
