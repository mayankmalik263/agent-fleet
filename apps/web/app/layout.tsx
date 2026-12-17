// Our stylesheet comes first: it declares the CSS layer order (React Flow styles sit in @layer xyflow).
import "@/styles/globals.css";
import "@xyflow/react/dist/style.css";
import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans, JetBrains_Mono } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { Sidebar } from "@/components/shell/Sidebar";
import { ApprovalsBanner } from "@/features/approvals/ApprovalsBanner";
import { ActiveRunBar } from "@/features/runs/ActiveRunBar";
import { THEME_SCRIPT } from "@/hooks/useTheme";
import { Providers } from "./providers";

const plex = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: "Agent Fleet",
  description: "Local-first multi-agent orchestration and observability console.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0c0f" },
    { media: "(prefers-color-scheme: light)", color: "#f4f3ef" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme before the first paint, so React sees a different attribute.
    <html lang="en" className={`${plex.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-bg text-fg">
        <Providers>
          <div className="flex min-h-screen flex-col md:h-screen md:flex-row md:overflow-hidden">
            <Suspense fallback={<div className="shrink-0 md:w-14 xl:w-48" />}>
              <Sidebar />
            </Suspense>
            <main id="main" className="flex min-w-0 flex-1 flex-col md:overflow-y-auto">
              <ActiveRunBar />
              <ApprovalsBanner />
              {children}
            </main>
          </div>
        </Providers>
      </body>
    </html>
  );
}
