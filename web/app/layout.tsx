import "./globals.css"; // <-- this wires Tailwind in
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Universal Transcoder", description: "…" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
