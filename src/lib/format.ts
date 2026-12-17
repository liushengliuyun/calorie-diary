import type { MealKey } from "../api";

export const fmtInt = (n: number) => Math.round(n).toLocaleString("zh-CN");

export const fmtNum = (n: number, digits = 1) =>
  (Math.round(n * 10 ** digits) / 10 ** digits).toLocaleString("zh-CN", {
    maximumFractionDigits: digits,
  });

export const fmtPercent = (p: number) => {
  if (p > 0 && p < 0.1) return "<0.1%";
  return `${fmtNum(p, p >= 10 ? 0 : 1)}%`;
};

export const MEALS: { key: MealKey; label: string }[] = [
  { key: "breakfast", label: "早餐" },
  { key: "lunch", label: "午餐" },
  { key: "dinner", label: "晚餐" },
  { key: "snack", label: "加餐" },
];

export const mealLabel = (key: MealKey | string) =>
  MEALS.find((m) => m.key === key)?.label ?? "加餐";

/** Parse a user-entered number; returns null for empty/invalid input. */
export function parseNumber(s: string): number | null {
  const t = s.trim().replace(/，/g, ",").replace(/,/g, ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
