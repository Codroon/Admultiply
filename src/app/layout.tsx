import type { Metadata } from "next";
import { Bricolage_Grotesque, Geist_Mono, Inter } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

/* Two faces, two jobs.

   Inter stays for body and UI, it is the right tool for small text and the
   reason it is everywhere. But Inter Bold at 54px was also the headline, and
   that is the default look of every SaaS site since 2019, which is exactly
   what the landing page felt like.

   Bricolage Grotesque is the display face: variable, drawn for large sizes,
   and with enough character that a headline reads as a deliberate choice
   rather than a system default. It is confined to display type, one constant
   here, so swapping it is a single line.

   Geist Mono is for the small capital labels. Without it `font-mono` fell
   back to whatever the device had, which is a different face on an iPhone,
   a Windows laptop and an Android phone. */
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const display = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
  display: "swap",
  axes: ["opsz"],
});

const mono = Geist_Mono({
  variable: "--font-mono-face",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "AdMultiply, Multiply What Already Works",
  description:
    "Upload 1 winning ad and instantly generate 3 high-performing variations. Fight ad fatigue and scale what works.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-scroll-behavior="smooth"
      className={`${inter.variable} ${display.variable} ${mono.variable}`}
    >
      <body className="min-h-screen antialiased">
        <ThemeProvider
          attribute="class"
          /* One theme for the whole product. Every page opens in whatever the
             visitor's computer or phone is set to. A signed in customer can
             choose light or dark instead, in Settings, and that choice holds
             on every page in this browser, so logging in never changes the
             colour of the screen.

             The key is the one the dashboard's own choice was kept under, so
             a choice already made there still counts. The key the old switch
             on the public pages wrote to is left unread: that switch is gone,
             and there would be no way to undo what it once saved. */
          defaultTheme="system"
          enableSystem
          storageKey="admultiply-workspace-mode"
          /* Suppresses every transition for the one frame the theme class
             flips. Without it the switch animates 67 elements at once and
             takes about a third of a second to settle, which reads as lag.
             Hover and focus transitions are unaffected. */
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
