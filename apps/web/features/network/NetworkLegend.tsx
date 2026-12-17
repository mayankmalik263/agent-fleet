/** Legend of the formation: colour is state only, and each state also has a word. */
const ITEMS = [
  { label: "Planned", style: { border: "1.5px dashed var(--af-border)" } },
  { label: "Working", style: { border: "1.5px solid var(--af-live)" } },
  { label: "Waits for you", style: { border: "1.5px solid var(--af-orange)" } },
  { label: "Done", style: { border: "1.5px solid var(--af-green)" } },
  { label: "Failed", style: { border: "1.5px solid var(--af-red)" } },
] as const;

export function NetworkLegend() {
  return (
    <div aria-label="Legend" role="group" className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-[12px] text-fg-2">
      {ITEMS.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-2">
          <i aria-hidden className="inline-block h-2.5 w-3.5 rounded-[3px]" style={item.style} />
          {item.label}
        </span>
      ))}
      <span className="inline-flex items-center gap-2">
        <svg aria-hidden width="22" height="8">
          <line x1="0" y1="4" x2="22" y2="4" style={{ stroke: "var(--af-edge)" }} strokeWidth="1.5" />
          <line x1="2" y1="4" x2="9" y2="4" style={{ stroke: "var(--af-live)" }} strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        Work in flight
      </span>
    </div>
  );
}
