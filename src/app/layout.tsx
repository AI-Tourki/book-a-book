import type { Metadata } from "next";
import { Geist, Libre_Caslon_Text } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const sans = Geist({ variable: "--font-geist", subsets: ["latin"] });
const serif = Libre_Caslon_Text({ variable: "--font-caslon", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = {
  title: "Book a Book",
  description: "Buy a complete book series in one booking, delivered in Kuwait.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`}>
      <body className="mx-auto min-h-dvh max-w-4xl px-4 pb-16">
        <header className="py-6">
          <Link href="/" className="inline-flex min-h-11 items-center font-serif text-lg">Book a Book</Link>
        </header>
        <main className="flex flex-col gap-10">{children}</main>
      </body>
    </html>
  );
}
