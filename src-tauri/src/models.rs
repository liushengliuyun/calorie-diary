use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct Category {
    pub id: i64,
    pub name: String,
    pub sort: i64,
    pub builtin: bool,
    pub food_count: i64,
}

#[derive(Debug, Serialize, Clone)]
pub struct Food {
    pub id: i64,
    pub name: String,
    pub category_id: Option<i64>,
    pub category_name: Option<String>,
    pub kcal: f64,
    pub protein: Option<f64>,
    pub fat: Option<f64>,
    pub carbs: Option<f64>,
    pub note: Option<String>,
    pub builtin: bool,
    pub tags: Vec<String>,
    pub log_count: i64,
}

#[derive(Debug, Deserialize)]
pub struct FoodInput {
    pub name: String,
    pub category_id: Option<i64>,
    pub kcal: f64,
    pub protein: Option<f64>,
    pub fat: Option<f64>,
    pub carbs: Option<f64>,
    pub note: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
}

/// One food item returned by the vision model for a photo.
/// `matched` is the local food-library entry it was mapped to, if any.
#[derive(Debug, Serialize)]
pub struct RecognizedItem {
    pub name: String,
    pub grams: f64,
    pub kcal_per_100g: f64,
    pub matched: Option<Food>,
}

#[derive(Debug, Serialize)]
pub struct TagCount {
    pub tag: String,
    pub count: i64,
}

#[derive(Debug, Serialize)]
pub struct LogEntry {
    pub id: i64,
    pub date: String,
    pub meal: String,
    pub food_id: Option<i64>,
    pub food_name: String,
    pub grams: f64,
    pub kcal_per_100g: f64,
    pub kcal: f64,
    pub category_name: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct TrendBucket {
    pub key: String,
    pub kcal: f64,
    pub days_logged: i64,
    pub entries: i64,
}

#[derive(Debug, Serialize)]
pub struct BreakdownRow {
    pub name: String,
    pub kcal: f64,
    pub grams: f64,
    pub count: i64,
    pub percent: f64,
}

#[derive(Debug, Serialize)]
pub struct AnalysisResult {
    pub from: String,
    pub to: String,
    pub granularity: String,
    pub total_kcal: f64,
    pub days_in_range: i64,
    pub days_logged: i64,
    pub entries_count: i64,
    pub avg_per_logged_day: f64,
    pub avg_per_calendar_day: f64,
    pub goal: Option<f64>,
    pub days_within_goal: i64,
    pub days_over_goal: i64,
    pub trend: Vec<TrendBucket>,
    pub by_category: Vec<BreakdownRow>,
    pub by_tag: Vec<BreakdownRow>,
    pub top_foods: Vec<BreakdownRow>,
}
