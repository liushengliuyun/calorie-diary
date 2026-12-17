import { invoke } from "@tauri-apps/api/core";

export type Category = {
  id: number;
  name: string;
  sort: number;
  builtin: boolean;
  food_count: number;
};

export type Food = {
  id: number;
  name: string;
  category_id: number | null;
  category_name: string | null;
  kcal: number;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  note: string | null;
  builtin: boolean;
  tags: string[];
  log_count: number;
};

export type FoodInput = {
  name: string;
  category_id: number | null;
  kcal: number;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  note: string | null;
  tags: string[];
};

export type TagCount = { tag: string; count: number };

export type MealKey = "breakfast" | "lunch" | "dinner" | "snack";

export type LogEntry = {
  id: number;
  date: string;
  meal: MealKey;
  food_id: number | null;
  food_name: string;
  grams: number;
  kcal_per_100g: number;
  kcal: number;
  category_name: string | null;
};

export type TrendBucket = {
  key: string;
  kcal: number;
  days_logged: number;
  entries: number;
};

export type BreakdownRow = {
  name: string;
  kcal: number;
  grams: number;
  count: number;
  percent: number;
};

export type RecognizedItem = {
  name: string;
  grams: number;
  kcal_per_100g: number;
  matched: Food | null;
};

export type AnalysisResult = {  from: string;
  to: string;
  granularity: "day" | "month";
  total_kcal: number;
  days_in_range: number;
  days_logged: number;
  entries_count: number;
  avg_per_logged_day: number;
  avg_per_calendar_day: number;
  goal: number | null;
  days_within_goal: number;
  days_over_goal: number;
  trend: TrendBucket[];
  by_category: BreakdownRow[];
  by_tag: BreakdownRow[];
  top_foods: BreakdownRow[];
};

export function errMsg(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return String(e);
}

export const api = {
  listCategories: () => invoke<Category[]>("list_categories"),
  addCategory: (name: string) => invoke<Category>("add_category", { name }),
  renameCategory: (id: number, name: string) => invoke<void>("rename_category", { id, name }),
  deleteCategory: (id: number) => invoke<void>("delete_category", { id }),

  listFoods: (opts: { query?: string; categoryId?: number | null; tag?: string | null } = {}) =>
    invoke<Food[]>("list_foods", {
      query: opts.query && opts.query.trim() ? opts.query.trim() : null,
      categoryId: opts.categoryId ?? null,
      tag: opts.tag ?? null,
    }),
  addFood: (input: FoodInput) => invoke<Food>("add_food", { input }),
  updateFood: (id: number, input: FoodInput) => invoke<Food>("update_food", { id, input }),
  deleteFood: (id: number) => invoke<void>("delete_food", { id }),
  listTags: () => invoke<TagCount[]>("list_tags"),
  restoreBuiltinFoods: () => invoke<number>("restore_builtin_foods"),

  addLog: (date: string, meal: MealKey, foodId: number, grams: number) =>
    invoke<LogEntry>("add_log", { date, meal, foodId, grams }),
  updateLog: (id: number, date: string, meal: MealKey, grams: number) =>
    invoke<LogEntry>("update_log", { id, date, meal, grams }),
  deleteLog: (id: number) => invoke<void>("delete_log", { id }),
  getLogsByDate: (date: string) => invoke<LogEntry[]>("get_logs_by_date", { date }),

  analyze: (from: string, to: string, granularity: "day" | "month") =>
    invoke<AnalysisResult>("analyze", { from, to, granularity }),

  recognizeFoodImage: (imageBase64: string) =>
    invoke<RecognizedItem[]>("recognize_food_image", { imageBase64 }),

  getSetting: (key: string) => invoke<string | null>("get_setting", { key }),
  setSetting: (key: string, value: string) => invoke<void>("set_setting", { key, value }),
};
