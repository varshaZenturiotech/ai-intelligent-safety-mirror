import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Intelligent Safety Mirror",
  description: "Browser-based visual safety-awareness mirror prototype",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        suppressHydrationWarning
        className="min-h-screen bg-slate-950 text-slate-100 antialiased"
      >
        {children}
      </body>
    </html>
  );
}
