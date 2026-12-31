// Our stylesheet comes first: it declares the CSS layer order (React Flow styles sit in @layer xyflow).
import "@/styles/globals.css";
import "@xyflow/react/dist/style.css";
import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { Sidebar } from "@/components/shell/Sidebar";
import { ApprovalsBanner } from "@/features/approvals/ApprovalsBanner";
import { TopBar } from "@/features/shell/TopBar";
import { ActiveRunBar } from "@/features/runs/ActiveRunBar";
import { THEME_SCRIPT } from "@/hooks/useTheme";
import { Providers } from "./providers";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Agent Fleet",
  description: "All your AI accounts in one local workspace: chats, team runs, usage.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#1a1a1a" },
    { media: "(prefers-color-scheme: light)", color: "#f6f5f3" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme before the first paint, so React sees a different attribute.
    <html lang="en" className={`${inter.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-bg text-fg">
        <Providers>
          <div className="flex min-h-screen flex-col lg:h-screen lg:flex-row lg:overflow-hidden">
            <Suspense fallback={<div className="shrink-0 lg:w-[272px]" />}>
              <Sidebar />
            </Suspense>
            <main id="main" className="flex min-w-0 flex-1 flex-col lg:overflow-y-auto">
              <TopBar />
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
