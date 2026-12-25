// ─── ذخیره‌سازی بازی (SAV/ARC-008) — localStorage + IndexedDB ──────────────
// مشکل: JSON کامل بازی ۵.۳MB بود و از سهمیهٔ ۵MB localStorage می‌گذشت → ذخیره‌ها
// بی‌صدا شکست می‌خوردند. راه‌حل دو لایه:
//   ۱) سریال‌سازی لاغر: لایهٔ «deep» حذف می‌شود (مقداردهی تنبل در اولین تیک بازسازی می‌شود)
//      و خبرها/اعلان‌ها/دفتر بازار سقف می‌خورند → ~۲.۵MB
//   ۲) IndexedDB به‌عنوان مخزن اصلی (سهمیهٔ صدها مگابایت) + localStorage پشتیبان
"use client";

import type { GameState } from "./types";

const LS_MAIN = "farmanroo_save_v1";
const LS_BAK = "farmanroo_save_v1_bak";
const IDB_NAME = "farmanroo";
const IDB_STORE = "saves";
const IDB_KEY = "main";

/** سریال‌سازی لاغر — بدون تغییر خود شیء بازی */
export function serializeSave(s: GameState): string {
  return JSON.stringify(s, (k, v) => {
    if (k === "deep") return undefined; // بازسازی تنبل در اولین تیک پس از بارگذاری
    if (k === "news" && Array.isArray(v)) return v.slice(0, 80);
    if (k === "notifications" && Array.isArray(v)) return v.slice(-60);
    if (k === "mktLedger" && Array.isArray(v)) return v.slice(-150);
    return v;
  });
}

// ─── IndexedDB (مخزن اصلی) ───
function openIdb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    if (typeof indexedDB === "undefined") return resolve(null);
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore(IDB_STORE); } catch { /* از قبل هست */ } };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      setTimeout(() => resolve(req.readyState === "done" ? req.result ?? null : null), 3000);
    } catch { resolve(null); }
  });
}

async function idbPut(val: unknown): Promise<boolean> {
  const db = await openIdb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(val, IDB_KEY);
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); resolve(false); };
      tx.onabort = () => { db.close(); resolve(false); };
    } catch { resolve(false); }
  });
}

async function idbGet(): Promise<string | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const rq = tx.objectStore(IDB_STORE).get(IDB_KEY);
      rq.onsuccess = () => { db.close(); resolve(typeof rq.result === "string" ? rq.result : null); };
      rq.onerror = () => { db.close(); resolve(null); };
    } catch { resolve(null); }
  });
}

// ─── API عمومی ───
export interface SaveResult { ok: boolean; where: "idb+ls" | "idb" | "ls" | "none"; }

/** ذخیرهٔ کامل: IDB (اصلی) + localStorage (پشتیبان دو-نسله‌ای) */
export async function persistSave(s: GameState): Promise<SaveResult> {
  const json = serializeSave(s);
  const idb = await idbPut(json);
  let ls = false;
  try {
    const prev = localStorage.getItem(LS_MAIN);
    if (prev) localStorage.setItem(LS_BAK, prev);
    localStorage.setItem(LS_MAIN, json);
    ls = true;
  } catch { /* سهمیهٔ LS پر — IDB main است */ }
  return { ok: idb || ls, where: idb && ls ? "idb+ls" : idb ? "idb" : ls ? "ls" : "none" };
}

/** خواندن ذخیره: IDB → localStorage اصلی → بکاپ */
export async function loadSave(): Promise<GameState | null> {
  const idbJson = await idbGet();
  for (const raw of [idbJson, safeGet(LS_MAIN), safeGet(LS_BAK)]) {
    if (!raw) continue;
    try { return JSON.parse(raw) as GameState; } catch { /* نسخهٔ بعدی */ }
  }
  return null;
}

export async function hasAnySave(): Promise<boolean> {
  if (safeGet(LS_MAIN) || safeGet(LS_BAK)) return true;
  return (await idbGet()) !== null;
}

export function wipeSaves(): void {
  try { localStorage.removeItem(LS_MAIN); localStorage.removeItem(LS_BAK); } catch { /* noop */ }
  openIdb().then(db => {
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch { /* noop */ }
  });
}

function safeGet(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}
