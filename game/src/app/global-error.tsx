"use client";
// ─── مرز خطای سطح ریشه (BUG-REP-02) ────────────────────────────────────────
// اگر خودِ layout ریشه بشکند، Next.js صفحهٔ خاکستری «Application error»
// نشان می‌دهد؛ این فایل آن را با نسخهٔ فارسی و خودِ پیام خطا جایگزین می‌کند.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="fa" dir="rtl">
      <body style={{ background: "#0a1120", color: "#e6edf7", fontFamily: "Tahoma, sans-serif" }}>
        <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 24, textAlign: "center" }}>
          <div style={{ fontSize: 48 }}>🛠</div>
          <h1 style={{ color: "#e8c268", fontSize: 22, fontWeight: 900, margin: 0 }}>خطای بحرانی در هستهٔ صفحه</h1>
          <p style={{ color: "#8fa3bf", fontSize: 13, maxWidth: 480, lineHeight: 1.9, margin: 0 }}>
            خودِ اسکلت صفحه دچار خطا شده است. پیام دقیق خطا در ادامه آمده است؛ با دکمهٔ زیر می‌توانید دوباره تلاش کنید.
          </p>
          <div dir="ltr" style={{ background: "rgba(127,29,29,0.25)", border: "1px solid rgba(153,27,27,0.6)", borderRadius: 12, padding: "12px 16px", fontSize: 12, color: "#fca5a5", fontFamily: "monospace", maxWidth: 640, wordBreak: "break-all" }}>
            {error.message || "پیام نامشخص"}
            {error.digest ? ` (digest: ${error.digest})` : ""}
          </div>
          <button onClick={reset}
            style={{ background: "linear-gradient(135deg,#e8c268,#caa244)", color: "#201703", fontWeight: 800, border: "none", borderRadius: 12, padding: "12px 32px", fontSize: 14, cursor: "pointer" }}>
            تلاش دوباره ⟳
          </button>
        </div>
      </body>
    </html>
  );
}
