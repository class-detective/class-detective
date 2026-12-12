import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Navbar from "@/components/Navbar";
import ServerNavbar from "@/components/ServerNavbar";
import { NavigationGuardProvider } from "@/components/NavigationGuard";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Class Detective",
  description: "Discover courses, build semester plans, and find classes to take with friends at UH.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-screen min-h-dvh flex-col">
        <NavigationGuardProvider>
          <Suspense fallback={<Navbar awaitingServer />}>
            <ServerNavbar />
          </Suspense>
          {children}
        </NavigationGuardProvider>
      </body>
    </html>
  );
}
