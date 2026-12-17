export const pad2 = (n: number) => String(n).padStart(2, "0");

export const toISO = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const fromISO = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const todayISO = () => toISO(new Date());

export const addDaysISO = (iso: string, n: number) => {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
};

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export const weekdayCN = (iso: string) => WEEKDAYS[fromISO(iso).getDay()];

export const monthDayCN = (iso: string) => {
  const d = fromISO(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
};

export const fullDateCN = (iso: string) => {
  const d = fromISO(iso);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${weekdayCN(iso)}`;
};

export const daysInMonth = (year: number, month1: number) =>
  new Date(year, month1, 0).getDate();

export const monthRange = (year: number, month1: number) => ({
  from: `${year}-${pad2(month1)}-01`,
  to: `${year}-${pad2(month1)}-${pad2(daysInMonth(year, month1))}`,
});

export const yearRange = (year: number) => ({
  from: `${year}-01-01`,
  to: `${year}-12-31`,
});

/** Week runs Monday → Sunday. */
export const weekRange = (anchorISO: string) => {
  const d = fromISO(anchorISO);
  const offset = (d.getDay() + 6) % 7; // Monday = 0
  const mon = new Date(d);
  mon.setDate(d.getDate() - offset);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  return { from: toISO(mon), to: toISO(sun) };
};

export const addMonths = (year: number, month1: number, delta: number) => {
  const idx = year * 12 + (month1 - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
};

export function rangeLabel(fromISOStr: string, toISOStr: string): string {
  const a = fromISO(fromISOStr);
  const b = fromISO(toISOStr);
  const aTxt =
    a.getFullYear() === b.getFullYear()
      ? `${a.getMonth() + 1}月${a.getDate()}日`
      : `${a.getFullYear()}年${a.getMonth() + 1}月${a.getDate()}日`;
  const bTxt =
    a.getFullYear() === b.getFullYear()
      ? `${b.getMonth() + 1}月${b.getDate()}日`
      : `${b.getFullYear()}年${b.getMonth() + 1}月${b.getDate()}日`;
  return `${aTxt} – ${bTxt}`;
}
