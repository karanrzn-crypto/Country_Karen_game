#!/bin/bash
# نگه‌دارندهٔ حیات سرور بازی — هر بار اجرا: اگر سرور مرده باشد، بازسازیش می‌کند
LOG=/home/z/my-project/game/dev.log
GAME=/home/z/my-project/game

# ۱) سرور زنده است؟
if curl -s -o /dev/null --max-time 8 http://localhost:3000; then
  echo "ALIVE $(date '+%H:%M:%S')"
  exit 0
fi

echo "DEAD at $(date '+%F %T') — restarting..."

# ۲) وابستگی‌ها پاک شده‌اند؟
if [ ! -d "$GAME/node_modules" ] || [ ! -x "$GAME/node_modules/.bin/next" ]; then
  echo "node_modules missing — running npm ci..."
  cd "$GAME" && npm ci --no-audit --no-fund >> "$LOG" 2>&1
fi

# ۳) هر فرایند قدیمی روی پورت ۳۰۰۰ را بکش
fuser -k 3000/tcp 2>/dev/null
sleep 2

# ۴) سرور را جدا از نشست بالا بیاور
cd "$GAME"
setsid nohup npm run dev -- -H 0.0.0.0 -p 3000 >> "$LOG" 2>&1 &
sleep 15

# ۵) تأیید نهایی
if curl -s -o /dev/null --max-time 8 http://localhost:3000; then
  echo "RESTARTED OK $(date '+%H:%M:%S')"
  exit 0
else
  echo "RESTART FAILED — see $LOG"
  exit 1
fi
