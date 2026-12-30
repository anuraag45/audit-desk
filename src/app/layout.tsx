import type { Metadata } from "next";
import { Bricolage_Grotesque, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

// display: "optional" (not "swap"): the font is preloaded and used when it is ready within the browser's short block
// period; otherwise the page keeps the fallback font for that view. With "swap" the text re-flowed when the web font
// arrived late, which showed up as a layout shift (0.021 in a throttled run, up to 0.12 in one cold Lighthouse run).
// See docs/lighthouse.md.
// Bricolage Grotesque is a variable font; only the weights used (500 and 800) are needed.
const display = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  weight: ["500", "800"],
  display: "optional",
});

const body = IBM_Plex_Sans({
  variable: "--font-plex",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "optional",
});

export const metadata: Metadata = {
  title: "Audit Desk",
  description: "Website audit reports",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
