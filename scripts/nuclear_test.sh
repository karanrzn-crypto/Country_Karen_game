#!/bin/bash
# حلقهٔ تسلیح هسته‌ای: زمان ← رفع رویداد ← کلیک برنامهٔ هسته‌ای (IIFE eval)
for round in $(seq 1 10); do
  # ۱) اگر رویداد تصمیم باز است، گزینهٔ دوم را انتخاب کن
  agent-browser eval "(() => { const ov = document.querySelector('.fixed.inset-0 .rounded-2xl'); if (ov) { const b = ov.querySelectorAll('button'); if (b[1]) b[1].click(); } return 'ok'; })()" >/dev/null 2>&1
  sleep 0.5
  # ۲) سرعت ۳
  agent-browser eval "(() => { const s = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '⏭'); if (s) s.click(); return 'ok'; })()" >/dev/null 2>&1
  sleep 12
  # ۳) توقف
  agent-browser eval "(() => { const p = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '⏸'); if (p) p.click(); return 'ok'; })()" >/dev/null 2>&1
  # ۴) کلیک هسته‌ای تا ۱۲ بار
  for i in $(seq 1 12); do
    OUT=$(agent-browser eval "(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('پیشبرد برنامه')); if (b && !b.disabled) { b.click(); return 'clicked'; } return 'stop'; })()" 2>/dev/null)
    echo "$OUT" | grep -q clicked || break
    sleep 0.35
  done
  # ۵) وضعیت
  STATUS=$(agent-browser eval "(() => document.body.innerText.includes('قدرت هسته‌ای ✓') ? 'ARMED' : (document.body.innerText.match(/پیشرفت: [^\\\\s]+/g) || ['?'])[0]; })()" 2>/dev/null)
  echo "round $round: $STATUS"
  [ "$STATUS" = "ARMED" ] && break
done