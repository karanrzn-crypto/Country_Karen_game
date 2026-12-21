export const COMMODITIES = ["oil", "gas", "food", "ore", "tech", "gold"] as const;
export const MKT_BOUNDS2: Record<string, [number, number]> = {
  // گاز بر مبنای دلار بر MMBtu (واحد واقع‌گرایانهٔ جهانی؛ ۱٫۵=کف رکود، ۳۵=بحران ۲۰۲۲)
  oil: [22, 240], gas: [1.5, 35], food: [55, 260], ore: [45, 240], tech: [60, 320], gold: [900, 4200],
};
