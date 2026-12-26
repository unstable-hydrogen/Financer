import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk } from "next/font/google";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";
import { AppSetup, OfflineNotice } from "@/components/app-setup";
import "./globals.css";

const text = Hanken_Grotesk({ variable: "--font-text", subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = {
  title: { default: "Financer", template: "%s · Financer" },
  description: "Track savings, goals, lending and reminders in one private place.",
  applicationName: "Financer",
  appleWebApp: { capable: true, title: "Financer", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  // Uses the whole screen. The styles keep content clear of notches and the home bar.
  viewportFit: "cover",
  themeColor: "#0d0e0f", // --background in the dark theme, which is the default
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={`${text.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full">
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange nonce={nonce}>
          <AppSetup />
          {children}
          <OfflineNotice />
        </ThemeProvider>
      </body>
    </html>
  );
}
