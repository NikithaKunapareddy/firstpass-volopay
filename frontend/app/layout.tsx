import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./globals.css";
import "./workspace.css";
import "@/components/ui/orbital-scene.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "FirstPass — Intelligent Supplier Invoice Operations",
  description:
    "Validate invoices, match purchase orders, resolve buyer exceptions, and certify readiness before submission.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className="dark"
      suppressHydrationWarning
    >
      <body className="font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
