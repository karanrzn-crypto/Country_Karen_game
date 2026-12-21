import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Vazirmatn } from "next/font/google";
import "./globals.css";
import ErrorReporter from "@/components/ErrorReporter";

const vazir = Vazirmatn({
  variable: "--font-vazir",
  subsets: ["arabic", "latin"],
});

export const metadata: Metadata = {
  title: "فرمانروا — شبیه‌ساز استراتژی کلان",
  description: "بازی استراتژی کلان روی نقشهٔ واقعی زمین: اقتصاد، دیپلماسی، جنگ و سیاست داخلی برای ۱۷۳ کشور",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className={`${vazir.variable} h-full antialiased`}>
      <body className="min-h-full bg-[#0a1120] font-sans" style={{ fontFamily: "var(--font-vazir), Tahoma, sans-serif" }}>
        {children}
        <ErrorReporter />
      </body>
    </html>
  );
}
