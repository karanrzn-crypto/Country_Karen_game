// ─── ماژول نظامی (WBS: MIL/WAR/LOG/URB — ۳۴۸ وظیفه) ─────────────────────
import type { GameState, Country, War, Province } from "./types";
import { clamp, gdpB } from "./economy";
import { nextRand } from "./rng";

const clampP = (v: number, a = 0, b = 100) => clamp(v, a, b);

export function initMilitary(c: Country, rng: () => number): void {
  const big = c.army > 200;
  c.forces = {
    ground: c.army * 0.75, navy: c.army * (big ? 0.12 : 0.06), air: c.army * (c.tech > 1.5 ? 0.18 : 0.1),
    readiness: 55 + rng() * 20, mobilization: 0,
    equipment: 35 + c.tech * 15 + rng() * 10,
    doctrine: c.region === "NA" && c.iso3 !== "USA" ? "defense" : c.army > 800 ? "mass" : c.tech > 2 ? "tech" : "defense",
    procurement: clamp(3 + rng() * 5, 1, 12),
    commanders: 45 + rng() * 25, depots: 45 + rng() * 25,
    conscription: c.govt !== "democracy" || c.army / Math.max(c.pop, 1) > 0.01,
  };
  c.urb = { projects: [], maintenance: 60 + rng() * 15 };
  c.intel = { ops: [], visibility: {}, counterintel: 40 + rng() * 20, secrecy: 45 + rng() * 20 };
  c.env = { renewable: clamp(8 + rng() * 25, 3, 60), pollution: clamp(60 - c.gdpPc * 0.5 + rng() * 15, 5, 95), water: clamp(25 + rng() * 40, 5, 85), forest: clamp(12 + rng() * 35, 2, 65), co2: clamp(14 - c.gdpPc * 0.12 + rng() * 2, 0.4, 22), disasterExp: clamp(30 + rng() * 35, 10, 90) };
  c.tec = {
    lv: { agr: clamp(Math.round(1 + c.tech), 1, 6), ind: clamp(Math.round(1 + c.tech), 1, 6), mil: clamp(Math.round(1 + c.tech * 1.2), 1, 7), inf: clamp(Math.round(c.tech + (c.res.includes("TECH") ? 2 : 0)), 1, 7), nrg: clamp(Math.round(1 + c.tech), 1, 6), med: clamp(Math.round(1 + c.tech), 1, 6) },
    rp: 0, funding: clamp(1 + c.gdpPc * 0.05 + rng(), 0.5, 6), active: [], diffusion: clamp(30 + c.gdpPc * 0.8, 20, 85),
  };
  c.personality = { aggression: rng(), risk: rng(), ideology: rng() * 2 - 1, loyalty: 0.3 + rng() * 0.5 };
}

// ─── قدرت رزمی مؤثر (MIL-FE02/WAR-FE06) ───
export function power(s: GameState, c: Country): number {
  const f = c.forces;
  const total = c.army * (0.6 + f.readiness / 250) * (0.75 + f.equipment / 200);
  return total * (1 + (c.tec.lv.mil - 3) * 0.06) * (f.doctrine === "mass" ? 1.12 : f.doctrine === "tech" ? 1.08 : 1.0) * (1 + (s.wars.find(w => (w.a === c.iso3 || w.b === c.iso3))?.blockade ? -0.08 : 0));
}

function frontPower(s: GameState, attacker: Country, defender: Country, prov: Province): { a: number; b: number } {
  const war = s.wars.find(w => (w.a === attacker.iso3 || w.b === attacker.iso3));
  const blockadePenalty = war?.blockade ? 0.82 : 1; // بلوکاژ دریایی = ضربه به تدارکات (LOG-FE08)
  const pa = power(s, attacker) * (0.72 + attacker.forces.depots / 320) * blockadePenalty;
  let pd = power(s, defender) * 1.25; // دفاع
  if (prov.terrain === "mountain") pd *= 1.35;
  if (prov.terrain === "desert") pd *= 0.85;
  pd *= 0.7 + prov.infra / 180; // استحکامات و زیرساخت
  return { a: pa, b: pd };
}

// ─── حلقهٔ ماهانهٔ جنگ‌ها (WAR-FE01..17) ───
export function warMonthly(s: GameState): void {
  for (let i = s.wars.length - 1; i >= 0; i--) {
    const w = s.wars[i];
    const A = s.countries[w.a], B = s.countries[w.b];
    if (!A || !B) { s.wars.splice(i, 1); continue; }
    w.months += 1;

    // نیروی مؤثر هر طرف: خستگی + بسیج
    const effA = 1 - w.exA / 160, effB = 1 - w.exB / 160;

    // جبهه‌ها (WAR-FE05): فقط اگر هر دو استان دارند
    const provsA = s.provinces[w.a], provsB = s.provinces[w.b];
    if (provsB && provsB.length) {
      if (!w.fronts.length) {
        // جبهه‌های آغازین: استان‌های مرزی مدافع (ساده: ۳ استان پرجمعیت آزاد)
        const free = provsB.filter(p => !p.occupiedBy).sort((a, b) => b.pop - a.pop).slice(0, 3);
        w.fronts = free.map(p => ({ prov: p.id, side: "b" as const, prog: 0, committedA: Math.floor(100 / Math.max(1, free.length)), committedB: Math.floor(100 / Math.max(1, free.length)) }));
      }
      // پيمايش مسیر (WAR-FE02 pathfinding-lite): پس از سقوط، نزدیک‌ترین استان آزادِ «هدف‌نگرفته» را برمی‌گزیند
      for (const f of w.fronts) {
        const prov = provsB.find(p => p.id === f.prov);
        if (prov && prov.occupiedBy === w.a && provsB.filter(p => !p.occupiedBy).length > 0) {
          const fallen = provsB.find(p => p.id === f.prov);
          const targeted = new Set(w.fronts.filter(x => x !== f).map(x => x.prov)); // جلوگیری از همگرایی جبهه‌ها روی یک استان
          const nextP = provsB.filter(p => !p.occupiedBy && !targeted.has(p.id)).sort((a, b) => Math.hypot(a.lon - (fallen?.lon ?? 0), a.lat - (fallen?.lat ?? 0)) - Math.hypot(b.lon - (fallen?.lon ?? 0), b.lat - (fallen?.lat ?? 0)))[0];
          if (nextP) { f.prov = nextP.id; f.prog = 0; }
        }
      }
      for (const f of w.fronts) {
        const prov = provsB.find(p => p.id === f.prov);
        if (!prov) continue;
        if (prov.occupiedBy === w.a) { f.prog = 100; continue; }
        const commitMul = clamp((f.committedA / Math.max(1, f.committedB)) * 0.5 + 0.5, 0.6, 1.6); // برتری نیروی تخصیصی
        const theaterPenalty = 1 - Math.min(0.25, (w.theaters - 1) * 0.12); // چند جبهه = پراکندگی (WAR-FE15)
        const { a: pa, b: pb } = { a: frontPower(s, A, B, prov).a * commitMul * theaterPenalty, b: frontPower(s, A, B, prov).b };
        const drift = ((pa * effA - pb * effB) / Math.max(pa + pb, 1)) * 14 + (nextRand(s) - 0.5) * 4;
        f.prog = clamp(f.prog + drift, -100, 100);
        if (f.prog >= 100) {
          prov.occupiedBy = w.a;
          prov.unrest = clampP(prov.unrest + 25); prov.insurgency = 10;
          s.news.unshift({ id: s.nextId++, day: s.day, cat: "war", text: `🚩 ${A.name} استان «${prov.name}» متعلق به ${B.name} را اشغال کرد.` });
          if (w.a === s.playerIso || w.b === s.playerIso) s.notifications.push({ id: s.nextId++, day: s.day, title: "اشغال استان", body: `${prov.name} (${prov.city}) به اشغال ${A.name} درآمد.`, sev: "critical", read: false });
          w.score = clamp(w.score + 18, -100, 100);
        } else if (f.prog <= -100 && prov.occupiedBy === w.b) {
          // بازپس‌گیری
          const from = provsA?.find(p => p.occupiedBy === w.b);
          if (from) from.occupiedBy = undefined;
          w.score = clamp(w.score - 10, -100, 100);
        }
      }
    }

    // اجرای صف فرمان با تأخیر (WAR-FE04)
    for (let oi = w.orderQueue.length - 1; oi >= 0; oi--) {
      const o = w.orderQueue[oi];
      o.monthsLeft -= 1;
      if (o.monthsLeft <= 0) {
        if (o.kind === "blockade") w.blockade = (o.arg ?? 1) as 1 | 2;
        if (o.kind === "total") { w.aims = "total"; const T2 = s.countries[w.a === s.playerIso ? w.a : w.b]; if (T2) T2.forces.mobilization = clampP(T2.forces.mobilization + 30); }
        w.orderQueue.splice(oi, 1);
        if (w.a === s.playerIso || w.b === s.playerIso) s.news.unshift({ id: s.nextId++, day: s.day, cat: "war", text: "فرمان صادره پس از تأخیر پیوندی، اکنون در جبهه اجرا شد." });
      }
    }
    // شمارش آزمایشگاه‌ها: خوشه‌های جبهه‌ای متفاوت (WAR-FE15)
    if (provsB && w.fronts.length) {
      const lons = w.fronts.map(f2 => provsB.find(p2 => p2.id === f2.prov)?.lon ?? 0);
      const spread = Math.max(...lons) - Math.min(...lons);
      w.theaters = spread > 60 ? 3 : spread > 25 ? 2 : 1;
    }

    // تلفات و فرسایش (WAR-FE07/08/14)
    const engaged = Math.min(A.army, B.army) * (w.aims === "total" ? 1.5 : 1);
    const intensity = 0.022 + (w.aims === "total" ? 0.02 : 0);
    const casA = engaged * intensity * (effB * 1.1) * 0.5;
    const casB = engaged * intensity * (effA * 1.0) * 0.5;
    A.army = Math.max(1, A.army - casA * 0.35); B.army = Math.max(1, B.army - casB * 0.35);
    A.forces.readiness = clampP(A.forces.readiness - 1.2); B.forces.readiness = clampP(B.forces.readiness - 1.2);
    w.casA += casA; w.casB += casB;
    A.pop = Math.max(0.05, A.pop - casB * 0.002 / 1); B.pop = Math.max(0.05, B.pop - casA * 0.002);
    w.exA = clampP(w.exA + (w.aims === "total" ? 1.6 : 1.1) + (casA > A.army * 0.02 ? 0.8 : 0));
    w.exB = clampP(w.exB + (w.aims === "total" ? 1.2 : 0.9) + (casB > B.army * 0.02 ? 0.8 : 0));
    A.approval = clampP(A.approval - 0.7); B.approval = clampP(B.approval - 0.4);
    A.stability = clampP(A.stability - 0.5); B.stability = clampP(B.stability - 0.6);
    A.treasury = Math.max(0, A.treasury - gdpB(A) * 0.0045); B.treasury = Math.max(0, B.treasury - gdpB(B) * 0.0035);

    // چریکی در استان‌های اشغالی (WAR-FE11)
    if (provsB) for (const p of provsB) {
      if (p.occupiedBy === w.a) {
        p.insurgency = clampP(p.insurgency + 3 + p.unrest / 40);
        if (p.insurgency > 60) { A.army = Math.max(1, A.army - 1.5); A.stability = clampP(A.stability - 0.4); w.exA += 0.5; }
        if (p.insurgency > 88 && nextRand(s) < 0.12) {
          p.occupiedBy = undefined; p.insurgency = 40;
          s.news.unshift({ id: s.nextId++, day: s.day, cat: "war", text: `⚔ قیام مردمی: «${p.name}» از اشغال ${A.name} آزاد شد!` });
          w.score = clamp(w.score - 15, -100, 100);
        }
      }
    }

    // خبر جبههٔ بازیکن
    const playerIn = w.a === s.playerIso || w.b === s.playerIso;
    if (playerIn && w.months % 3 === 0) {
      const lead = w.score > 0 ? A.name : B.name;
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "war", text: `گزارش جبهه (${w.months} ماه): برتری با ${lead} · تلفات: ${A.name} ${w.casA.toFixed(0)} هزار / ${B.name} ${w.casB.toFixed(0)} هزار · خستگی جنگی ${w.exA.toFixed(0)}٪/${w.exB.toFixed(0)}٪` });
    }

    // پیشنهاد صلح AI (WAR-FE13) — اگر بازیکن در جنگ است، «همیشه» تصمیم با بازیکن است
    // (پیشتر: جنگِ بازیکنِ در حال بردن، ۵۰٪ در ماه بی‌اجازه تمام می‌شد و فتح ناتمام می‌ماند)
    const wantA = w.exA > 62 || (w.score < -45 && w.months > 10);
    const wantB = w.exB > 62 || (w.score > 45 && w.months > 10);
    if (wantA || wantB) {
      const from: "a" | "b" = wantA ? "a" : "b";
      if (playerIn) {
        // یکی از طرفین بازیکن است → پیشنهاد صلح به‌صورت رویداد تصمیم بازیکن
        if (!w.peaceOffer && !s.pending) {
          const offererIso = from === "a" ? w.b : w.a; // طرفِ مقابلِ خواهانِ صلح، پیشنهاد را می‌دهد
          w.peaceOffer = { from: from === "a" ? "b" : "a", reparations: Math.abs(w.score) > 45 ? gdpB(s.countries[from === "a" ? w.b : w.a]) * 0.03 : 0 };
          s.pending = {
            id: s.nextId++, kind: "peaceOffer", title: "پیشنهاد صلح",
            text: `${s.countries[offererIso]?.name} پیشنهاد آتش‌بس داد${w.peaceOffer.reparations > 0 ? " و حاضر است غرامت بپردازد" : ""}. می‌توانید رد کنید و برای الحاق استان‌ها ادامه دهید.`,
            iso: offererIso, amount: w.peaceOffer.reparations,
            options: [
              { label: "پذیرش آتش‌بس", hint: "پایان جنگ؛ توقف تلفات و خستگی" },
              { label: "ادامهٔ جنگ", hint: "امید به پیروزی قاطع‌تر و الحاق استان‌ها" },
            ],
          };
        }
      } else if (nextRand(s) < 0.5) { settleWar(s, i, Math.abs(w.score) > 40); continue; }
    }
    // تسویهٔ خودکار جنگ‌های AI
    if (!playerIn && ((Math.abs(w.score) > 55 && w.months > 12) || w.months > 42 || (w.exA > 80 && w.exB > 80))) {
      settleWar(s, i, Math.abs(w.score) > 40);
    }
  }
}

// ─── تسویهٔ جنگ با شرایط (WAR-FE13) ───
export function settleWar(s: GameState, idx: number, decisive: boolean): void {
  const w = s.wars[idx];
  const A = s.countries[w.a], B = s.countries[w.b];
  s.wars.splice(idx, 1);
  if (!A || !B) return;
  A.atWar = A.atWar.filter(x => x !== w.b); B.atWar = B.atWar.filter(x => x !== w.a);
  A.rel[w.b] = -45; B.rel[w.a] = -45;
  const winner = w.score > 0 ? A : B, loser = w.score > 0 ? B : A;
  // آزادسازی استان‌های اشغالی مگر شکست قاطع → الحاق یک استان (WAR-FE10)
  const loserProvs = s.provinces[loser.iso3];
  if (loserProvs && Math.abs(w.score) > 65 && decisive) {
    const occ = loserProvs.filter(p => p.occupiedBy === winner.iso3).sort((a, b) => b.pop - a.pop);
    if (occ.length) {
      const ceded = occ[0];
      ceded.occupiedBy = undefined; ceded.iso = winner.iso3; ceded.unrest = 55; ceded.insurgency = 45;
      loserProvs.splice(loserProvs.indexOf(ceded), 1);
      (s.provinces[winner.iso3] ??= []).push(ceded);
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "war", text: `معاهدهٔ صلح: استان «${ceded.name}» رسماً به ${winner.name} واگذار شد.` });
      if (loser.iso3 === s.playerIso) s.notifications.push({ id: s.nextId++, day: s.day, title: "از دست دادن خاک", body: `استان ${ceded.name} در معاهدهٔ صلح به ${winner.name} واگذار شد.`, sev: "critical", read: false });
    }
  }
  for (const iso of [w.a, w.b]) for (const ps of Object.values(s.provinces)) for (const p of ps) if (p.occupiedBy && (p.occupiedBy === w.a || p.occupiedBy === w.b) && p.iso === iso) p.occupiedBy = undefined;
  if (decisive && Math.abs(w.score) > 40) {
    const rep = gdpB(loser) * 0.05;
    loser.treasury = Math.max(0, loser.treasury - rep); winner.treasury += rep * 0.7; loser.debt += rep * 0.3;
    loser.stability = clampP(loser.stability - 8); loser.approval = clampP(loser.approval - 6);
    winner.approval = clampP(winner.approval + 10);
    s.news.unshift({ id: s.nextId++, day: s.day, cat: "war", text: `پایان جنگ ${A.name}–${B.name}: پیروزی ${winner.name}؛ غرامت ${rep.toFixed(0)} میلیارد دلار.` });
  } else {
    s.news.unshift({ id: s.nextId++, day: s.day, cat: "war", text: `آتش‌بس ${A.name}–${B.name} امضا شد؛ بدون برندهٔ قاطع.` });
  }
}

// ─── زیرساخت و شهرسازی (URB-FE02/03/06/08) ───
export function urbMonthly(s: GameState, c: Country): void {
  const provs = s.provinces[c.iso3];
  if (!provs) return;
  // پیشرفت پروژه‌ها
  for (let i = c.urb.projects.length - 1; i >= 0; i--) {
    const p = c.urb.projects[i];
    const pr2 = provs.find(x => x.id === p.prov);
    p.monthsLeft -= pr2 ? (0.7 + pr2.govComp / 150) : 1; // استاندار کارآمدتر = پروژهٔ سریع‌تر
    if (p.monthsLeft <= 0) {
      const prov = provs.find(x => x.id === p.prov);
      if (prov) {
        prov.infra = clampP(prov.infra + 12);
        prov.unrest = clampP(prov.unrest - 12);
        c.infBoost = Math.max(c.infBoost, 8);
      }
      if (c.iso3 === s.playerIso) s.news.unshift({ id: s.nextId++, day: s.day, cat: "econ", text: `✅ پروژهٔ «${p.cat}» در ${provs.find(x => x.id === p.prov)?.name ?? "?"} تکمیل شد.` });
      c.urb.projects.splice(i, 1);
    }
  }
  // فرسایش نگهداشت (URB-FE03)
  const maintTarget = clamp(30 + c.inf * 6, 20, 92);
  c.urb.maintenance += (maintTarget - c.urb.maintenance) * 0.08;
  for (const p of provs) {
    p.infra = clampP(p.infra + (c.urb.maintenance > 55 ? 0.15 : -0.35) * (1 + p.unrest / 120));
    // ناآرامی استانی از ثبات ملی + زیرساخت + فقر (URB-FE08/LAW-FE07)
    const unT = clamp((70 - c.stability) * 0.5 + (55 - p.infra) * 0.28 + (c.popS.poverty - 25) * 0.22 + (p.terrain === "mountain" && c.govt === "authoritarian" ? 8 : 0) + (55 - p.govComp) * 0.06, 0, 100);
    p.unrest += (unT - p.unrest) * 0.07;
    p.govComp = clampP(p.govComp + (c.urb.maintenance > 60 ? 0.2 : -0.15));
    if (!p.occupiedBy) p.insurgency = clampP(p.insurgency - 1.5);
    // رشد شهری (URB-FE06)
    p.pop *= 1 + (c.popS.urbanShare / 100) * 0.0008;
  }
  // ناآرامی استانی بالا به ثبات ملی سرایت می‌کند
  const worst = Math.max(...provs.map(p => p.unrest));
  if (worst > 70 && nextRand(s) < 0.25) {
    c.stability = clampP(c.stability - 2);
    const wp = provs.reduce((a, b) => (a.unrest > b.unrest ? a : b));
    if (c.iso3 === s.playerIso) s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: `تنش در استان ${wp.name}: خواسته‌های خودمختاری و اعتراض به مرکز.` });
    s.chains.push({ id: "reg" + s.monthCount, steps: ["ناآرامی استانی", "فشار خودمختاری"], current: 0, iso: c.iso3 });
  }
}

// ─── تصمیم‌های نظامی AI (MIL-FE12/AIF-FE10) ───
export function aiMilitaryMonthly(s: GameState, c: Country): void {
  const f = c.forces;
  const gdp = gdpB(c);
  const inWar = c.atWar.length > 0;
  // سربازگیری
  if (inWar && c.treasury > gdp * 0.015) {
    c.army += Math.max(1, c.army * 0.03);
    f.mobilization = clampP(f.mobilization + 8);
  } else if (!inWar) {
    f.mobilization = clampP(f.mobilization - 6);
    // تهدید همسایه
    const threat = Object.keys(c.rel).find(o => (c.rel[o] ?? 0) < -50 && s.countries[o] && power(s, s.countries[o]) > power(s, c) * 1.6);
    if (threat && c.treasury > gdp * 0.03) { c.army += Math.max(0.5, c.army * 0.015); f.procurement = clamp(f.procurement + 0.4, 1, 18); }
  }
  // بازیابی آمادگی/تجهیزات
  f.readiness = clampP(f.readiness + (inWar ? -1.5 : 2.2) + (f.procurement > 8 ? 0.5 : -0.3));
  f.equipment = clampP(f.equipment + (f.procurement > 6 ? 0.8 : -0.5));
  f.depots = clampP(f.depots + (c.urb.maintenance > 55 ? 0.4 : -0.3));
  f.commanders = clampP(f.commanders + (c.tec.lv.mil > 5 ? 0.3 : -0.1));
  if (f.equipment < 25 && c.treasury > gdp * 0.04) { c.treasury -= gdp * 0.012; f.equipment = clampP(f.equipment + 6); }
}
