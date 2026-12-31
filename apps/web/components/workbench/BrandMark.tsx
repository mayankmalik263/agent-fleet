import { engineColor } from "@/lib/workbench";

// Simple shapes of our own, not the logos of the companies. Each tool has its own shape, so colour is never the only sign.
const SHAPES: Record<string, string> = {
  claude: "M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9",
  codex: "M12 3.2l7.6 4.4v8.8L12 20.8l-7.6-4.4V7.6z",
  antigravity: "M12 2.8c.9 5.6 3.6 8.3 9.2 9.2-5.6.9-8.3 3.6-9.2 9.2-.9-5.6-3.6-8.3-9.2-9.2 5.6-.9 8.3-3.6 9.2-9.2z",
  deepseek: "M3 9.5c3-3.4 6-3.4 9 0s6 3.4 9 0M3 16c3-3.4 6-3.4 9 0s6 3.4 9 0",
};

/** The shape and colour of a tool: Claude, ChatGPT, Antigravity or DeepSeek. */
export function BrandMark({ engine, size = 16, title }: { engine: string; size?: number; title?: string }) {
  const solid = engine === "antigravity";
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className="shrink-0"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      fill={solid ? engineColor(engine) : "none"}
      stroke={solid ? "none" : engineColor(engine)}
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={SHAPES[engine] ?? "M6 6h12v12H6z"} />
    </svg>
  );
}
