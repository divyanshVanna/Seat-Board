import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Nav } from "@/components/nav";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-jb" });

export const metadata: Metadata = {
  title: "Seat Board",
  description: "See who's on Claude, borrow idle seats, and keep the team unblocked.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body className="font-sans">
        <ClerkProvider
          signInUrl="/signin"
          signUpUrl="/signin"
          appearance={{
            variables: {
              colorPrimary: "oklch(0.51 0.21 285)",
              colorBackground: "#ffffff",
              borderRadius: "0.75rem",
              fontFamily: "var(--font-inter), ui-sans-serif, system-ui, sans-serif",
            },
          }}
        >
          <Nav />
          <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-8 sm:px-6 lg:px-8">{children}</main>
        </ClerkProvider>
      </body>
    </html>
  );
}
