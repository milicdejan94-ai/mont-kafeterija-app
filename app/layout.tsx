import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MONT Management 2.0",
  manifest: "/manifest.webmanifest",
  description: "Interna aplikacija za lager, potrošnju i finansijske izvještaje Mont kafeterije",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="bs">
      <body>{children}</body>
    </html>
  );
}
