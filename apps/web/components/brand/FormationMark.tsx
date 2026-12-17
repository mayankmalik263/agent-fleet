// Logo B "Formation": three chevrons in a V. Source files and rules: docs/brand/.
// This is the heavier small cut, for sizes under 64 px. It uses the current text colour.

const SMALL_CUT =
  "M128.0 24.0 L208.0 104.0 L171.2 140.8 L128.0 97.5 L84.8 140.8 L48.0 104.0Z M74.0 158.0 L118.0 202.0 L94.0 226.0 L74.0 206.1 L54.0 226.0 L30.0 202.0Z M182.0 158.0 L226.0 202.0 L202.0 226.0 L182.0 206.1 L162.0 226.0 L138.0 202.0Z";

export function FormationMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 256 256" width={size} height={size} aria-hidden className={className}>
      <path fill="currentColor" d={SMALL_CUT} />
    </svg>
  );
}

/** One chevron of the mark: the icon of an agent node. */
export function Chevron({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path fill="currentColor" d="M12 4l9 9-3.5 3.5L12 11l-5.5 5.5L3 13z" />
    </svg>
  );
}
