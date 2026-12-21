"use client";
// ─── گزارشگر جهانی باگ‌های ران‌تایم (BUG-REP-03) ────────────────────────────
// window.onerror + unhandledrejection را گوش می‌دهد؛ هر خطای پنهانِ
// جاوااسکریپت (حتی در async) همان لحظه یک اعلان قرمزِ قابل‌بستن با متنِ
// خودِ خطا نشان می‌دهد — دیگر باگ‌ها بی‌صدا صفحه را نمی‌شکنند.
import { useCallback, useEffect, useRef, useState } from "react";

export interface BugReport { id: number; msg: string; src: string; when: string; }

export default function ErrorReporter() {
  const [bugs, setBugs] = useState<BugReport[]>([]);
  const [open, setOpen] = useState(false);
  const nextId = useRef(1);

  const push = useCallback((msg: string, src: string) => {
    const item: BugReport = { id: nextId.current++, msg, src, when: new Date().toLocaleTimeString("fa-IR") };
    setBugs(b => [...b.slice(-7), item]); // حداکثر ۸ باگ اخیر
    setOpen(true);
  }, []);

  useEffect(() => {
    const onErr = (ev: ErrorEvent) => {
      push(ev.message || "خطای ناشناخته", `${ev.filename || "?"}:${ev.lineno ?? "?"}`);
      console.error("[فرمانروا/باگ]", ev.error ?? ev.message);
    };
    const onRej = (ev: PromiseRejectionEvent) => {
      const r = ev.reason;
      push(r instanceof Error ? r.message : String(r ?? "Promise رد شد"), "async");
      console.error("[فرمانروا/باگ-async]", r);
    };
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, [push]);

  if (bugs.length === 0) return null;

  return (
    <div className="fixed bottom-3 right-3 z-[90] max-w-md" dir="rtl">
      {!open ? (
        <button onClick={() => setOpen(true)}
          className="flex items-center gap-2 rounded-xl border border-red-600 bg-red-950/90 px-4 py-2 text-xs font-black text-red-200 shadow-2xl">
          🐞 {new Intl.NumberFormat("fa-IR").format(bugs.length)} باگ شناسایی شد
        </button>
      ) : (
        <div className="glass-solid rounded-2xl border border-red-700/70 p-3 shadow-2xl" style={{ background: "linear-gradient(180deg,rgba(60,15,18,0.95),rgba(35,10,12,0.96))" }}>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-black text-red-300">🐞 گزارش باگ زنده ({new Intl.NumberFormat("fa-IR").format(bugs.length)})</span>
            <div className="flex gap-1">
              <button onClick={() => setBugs([])} className="rounded bg-red-900/70 px-2 py-0.5 text-[10px] text-red-200 hover:bg-red-800">پاک کردن</button>
              <button onClick={() => setOpen(false)} className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700">بستن</button>
            </div>
          </div>
          <div className="max-h-52 space-y-1.5 overflow-y-auto">
            {[...bugs].reverse().map(b => (
              <div key={b.id} className="rounded-lg border border-red-900/60 bg-black/30 p-2">
                <div className="break-all text-[11px] font-bold text-red-100" dir="auto">{b.msg}</div>
                <div className="mt-0.5 text-[9px] text-red-300/70" dir="ltr">{b.src} · {b.when}</div>
              </div>
            ))}
          </div>
          <div className="mt-1.5 text-[9px] leading-4 text-red-300/60">
            این پنجره خودکار باز می‌شود تا هیچ خطایی پنهان نماند. جزئیات کامل در Console مرورگر (F12) است.
          </div>
        </div>
      )}
    </div>
  );
}
