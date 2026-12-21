"use client";
// ─── مرز خطای رندر (BUG-REP-01) ─────────────────────────────────────────────
// هر خطای رندر داخل بازی، به‌جای صفحهٔ خاکستری پیش‌فرض Next.js، این صفحهٔ
// فارسی را با «جزئیات خودِ باگ» نشان می‌دهد تا کاربر و توسعه‌دهنده بفهمند
// دقیقاً چه چیزی شکسته است.
import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // باگ باید گزارش شود، نه پنهان
    console.error("[فرمانروا/باگ-رندر]", error);
  }, [error]);

  const copyReport = () => {
    const report = [
      "=== گزارش باگ فرمانروا ===",
      `زمان: ${new Date().toISOString()}`,
      `پیام: ${error.message}`,
      `digest: ${error.digest ?? "—"}`,
      "",
      "پشتهٔ فراخوانی:",
      error.stack ?? "بدون پشته",
    ].join("\n");
    try { navigator.clipboard.writeText(report); } catch { /* کلیپ‌بورد مسدود است */ }
  };

  return (
    <div dir="rtl" className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-right"
      style={{ background: "linear-gradient(180deg,#0a1120,#101d33)", color: "#e6edf7", fontFamily: "Tahoma, sans-serif" }}>
      <div className="text-6xl">🐞</div>
      <h1 className="text-2xl font-black text-amber-300">یک باگ در نمایش بازی پیدا شد</h1>
      <p className="max-w-lg text-sm leading-7 text-slate-400">
        بازی با خطای رندر متوقف شد — اما به‌جای صفحهٔ سفید، خودِ خطا اینجاست تا گزارش شود.
        معمولاً دکمهٔ «تلاش دوباره» مشکل را حل می‌کند؛ ذخیرهٔ ماه قبل شما محفوظ است.
      </p>

      <div className="w-full max-w-2xl rounded-xl border border-red-800/60 bg-red-950/30 p-4 text-xs">
        <div className="mb-1 font-bold text-red-300">جزئیات باگ (برای گزارش):</div>
        <div className="font-mono break-all leading-6 text-red-200" dir="ltr">
          {error.message || "پیام نامشخص"}
        </div>
        {error.digest && (
          <div className="mt-2 font-mono text-[10px] text-slate-400" dir="ltr">digest: {error.digest}</div>
        )}
        <details className="mt-2">
          <summary className="cursor-pointer text-[10px] text-slate-500">پشتهٔ کامل خطا</summary>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-4 text-slate-400" dir="ltr">
            {error.stack ?? "—"}
          </pre>
        </details>
      </div>

      <div className="flex gap-2">
        <button onClick={reset}
          className="rounded-xl px-8 py-3 text-sm font-black"
          style={{ background: "linear-gradient(135deg,#e8c268,#caa244)", color: "#201703" }}>
          تلاش دوباره ⟳
        </button>
        <button onClick={() => location.reload()}
          className="rounded-xl border border-slate-600 bg-slate-800 px-6 py-3 text-sm font-bold text-slate-200">
          بارگذاری کامل صفحه
        </button>
        <button onClick={copyReport}
          className="rounded-xl border border-slate-700 bg-slate-900 px-6 py-3 text-sm font-bold text-slate-300">
          📋 کپی گزارش باگ
        </button>
      </div>
    </div>
  );
}
