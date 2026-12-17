mod commands;
mod db;
mod models;
mod seed;

use std::sync::Mutex;

use rusqlite::Connection;
use tauri::Manager;

pub struct AppState {
    pub db: Mutex<Connection>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(&dir.join("calorie.db"))?;
            app.manage(AppState {
                db: Mutex::new(conn),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_categories,
            commands::add_category,
            commands::rename_category,
            commands::delete_category,
            commands::list_foods,
            commands::add_food,
            commands::update_food,
            commands::delete_food,
            commands::list_tags,
            commands::restore_builtin_foods,
            commands::add_log,
            commands::update_log,
            commands::delete_log,
            commands::get_logs_by_date,
            commands::analyze,
            commands::get_setting,
            commands::set_setting,
            commands::recognize_food_image
        ])
        .run(tauri::generate_context!())
        .expect("error while running 热量日记");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::*;
    use crate::models::FoodInput;
    use std::sync::atomic::{AtomicU32, Ordering};

    static COUNTER: AtomicU32 = AtomicU32::new(0);

    fn test_conn() -> Connection {
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let path = std::env::temp_dir().join(format!(
            "calorie_diary_test_{}_{}.db",
            std::process::id(),
            n
        ));
        let _ = std::fs::remove_file(&path);
        db::open(&path).expect("open test db")
    }

    fn food_by_name(conn: &Connection, name: &str) -> i64 {
        list_foods_impl(conn, Some(name), None, None)
            .unwrap()
            .into_iter()
            .find(|f| f.name == name)
            .unwrap_or_else(|| panic!("seed food not found: {name}"))
            .id
    }

    fn input(name: &str, kcal: f64, tags: &[&str]) -> FoodInput {
        FoodInput {
            name: name.into(),
            category_id: None,
            kcal,
            protein: None,
            fat: None,
            carbs: None,
            note: None,
            tags: tags.iter().map(|s| s.to_string()).collect(),
        }
    }

    #[test]
    fn seed_loads_categories_foods_and_tags() {
        let conn = test_conn();
        let cats = list_categories_impl(&conn).unwrap();
        assert_eq!(cats.len(), seed::SEED_CATEGORIES.len());
        let foods = list_foods_impl(&conn, None, None, None).unwrap();
        assert_eq!(foods.len(), seed::SEED_FOODS.len());
        assert!(foods.iter().all(|f| f.tags.iter().any(|t| t == "高蛋白") || !f.tags.is_empty()));
        assert!(foods.iter().all(|f| f.category_name.is_some()));
        let tags = list_tags_impl(&conn).unwrap();
        assert!(tags.iter().any(|t| t.tag == "高蛋白" && t.count > 5));
        assert_eq!(get_setting_impl(&conn, "daily_goal").unwrap().as_deref(), Some("1800"));
    }

    #[test]
    fn search_matches_name_and_tag() {
        let conn = test_conn();
        let by_name = list_foods_impl(&conn, Some("西兰"), None, None).unwrap();
        assert!(by_name.iter().any(|f| f.name == "西兰花"));
        // Searching a tag returns tagged foods.
        let by_tag_query = list_foods_impl(&conn, Some("维生素C"), None, None).unwrap();
        assert!(by_tag_query.iter().all(|f| f.tags.iter().any(|t| t == "维生素C")));
        assert!(by_tag_query.len() >= 5);
        // LIKE wildcards in user input are treated literally: only names that
        // really contain "%" match; "_" matches nothing.
        let percent = list_foods_impl(&conn, Some("%"), None, None).unwrap();
        assert!(!percent.is_empty() && percent.iter().all(|f| f.name.contains('%')));
        assert!(list_foods_impl(&conn, Some("_"), None, None).unwrap().is_empty());
        let veg = list_categories_impl(&conn).unwrap().into_iter().find(|c| c.name == "蔬菜").unwrap();
        let in_veg = list_foods_impl(&conn, None, Some(veg.id), None).unwrap();
        assert!(!in_veg.is_empty() && in_veg.iter().all(|f| f.category_name.as_deref() == Some("蔬菜")));
        let tagged = list_foods_impl(&conn, None, None, Some("油炸")).unwrap();
        assert!(tagged.iter().all(|f| f.tags.iter().any(|t| t == "油炸")));
        assert!(tagged.iter().any(|f| f.name == "薯条（炸）"));
    }

    #[test]
    fn food_crud_and_category_crud() {
        let conn = test_conn();
        let cat = add_category_impl(&conn, "我的拿手菜").unwrap();
        assert!(add_category_impl(&conn, "我的拿手菜").is_err());
        assert!(add_category_impl(&conn, "  ").is_err());

        let mut fi = input("番茄炒蛋", 86.0, &["家常", "高蛋白", " 高蛋白 ", ""]);
        fi.category_id = Some(cat.id);
        fi.protein = Some(4.6);
        fi.note = Some("自制".into());
        let created = add_food_impl(&conn, &fi).unwrap();
        assert_eq!(created.tags, vec!["家常", "高蛋白"]);
        assert_eq!(created.category_name.as_deref(), Some("我的拿手菜"));
        assert!(!created.builtin);

        let cats = list_categories_impl(&conn).unwrap();
        assert_eq!(cats.iter().find(|c| c.id == cat.id).unwrap().food_count, 1);

        assert!(rename_category_impl(&conn, cat.id, "拿手菜").is_ok());
        let updated = update_food_impl(&conn, created.id, &input("番茄炒蛋（少油）", 80.0, &["家常"])).unwrap();
        assert_eq!(updated.name, "番茄炒蛋（少油）");
        assert_eq!(updated.kcal, 80.0);
        assert_eq!(updated.tags, vec!["家常"]);
        assert!(updated.category_id.is_none());

        // Category deletion keeps foods, moving them to 未分类.
        delete_category_impl(&conn, cat.id).unwrap();
        assert!(list_categories_impl(&conn).unwrap().iter().all(|c| c.id != cat.id));

        // Invalid inputs rejected.
        assert!(add_food_impl(&conn, &input("", 10.0, &[])).is_err());
        assert!(add_food_impl(&conn, &input("x", -1.0, &[])).is_err());
        assert!(add_food_impl(&conn, &input("x", f64::NAN, &[])).is_err());
        let mut bad = input("x", 100.0, &[]);
        bad.protein = Some(-3.0);
        assert!(add_food_impl(&conn, &bad).is_err());

        delete_food_impl(&conn, updated.id).unwrap();
        assert!(delete_food_impl(&conn, updated.id).is_err());
        assert!(list_foods_impl(&conn, Some("番茄炒蛋"), None, None).unwrap().is_empty());
    }

    #[test]
    fn log_lifecycle_and_validation() {
        let conn = test_conn();
        let rice = food_by_name(&conn, "米饭（蒸）");
        let e = add_log_impl(&conn, "2026-03-05", "lunch", rice, 150.0).unwrap();
        assert!((e.kcal - 174.0).abs() < 1e-6);
        assert_eq!(e.food_name, "米饭（蒸）");
        assert_eq!(e.category_name.as_deref(), Some("谷薯主食"));

        let e2 = add_log_impl(&conn, "2026-03-05", "breakfast", food_by_name(&conn, "鸡蛋"), 50.0).unwrap();
        let day = get_logs_by_date_impl(&conn, "2026-03-05").unwrap();
        assert_eq!(day.len(), 2);
        assert_eq!(day[0].meal, "breakfast"); // sorted by meal order
        assert_eq!(day[1].id, e.id);

        let upd = update_log_impl(&conn, e.id, "2026-03-05", "dinner", 200.0).unwrap();
        assert_eq!(upd.meal, "dinner");
        assert!((upd.kcal - 232.0).abs() < 1e-6);
        assert_eq!(e2.meal, "breakfast");

        assert!(add_log_impl(&conn, "2026-03-05", "brunch", rice, 100.0).is_err());
        assert!(add_log_impl(&conn, "2026-3-5", "lunch", rice, 100.0).is_err());
        assert!(add_log_impl(&conn, "2026-03-05", "lunch", rice, 0.0).is_err());
        assert!(add_log_impl(&conn, "2026-03-05", "lunch", rice, -5.0).is_err());
        assert!(add_log_impl(&conn, "2026-03-05", "lunch", 999_999, 100.0).is_err());

        delete_log_impl(&conn, e.id).unwrap();
        assert!(delete_log_impl(&conn, e.id).is_err());
        assert_eq!(get_logs_by_date_impl(&conn, "2026-03-05").unwrap().len(), 1);
    }

    #[test]
    fn editing_food_updates_history_and_deleting_archives() {
        let conn = test_conn();
        let cat = add_category_impl(&conn, "测试类").unwrap();
        let mut fi = input("酸奶碗", 100.0, &["早餐系"]);
        fi.category_id = Some(cat.id);
        let food = add_food_impl(&conn, &fi).unwrap();
        let log = add_log_impl(&conn, "2026-04-01", "breakfast", food.id, 200.0).unwrap();
        assert!((log.kcal - 200.0).abs() < 1e-6);

        // Correcting the food corrects historical entries (join on current food).
        let mut fi2 = input("酸奶碗", 120.0, &["早餐系", "高蛋白"]);
        fi2.category_id = Some(cat.id);
        update_food_impl(&conn, food.id, &fi2).unwrap();
        let day = get_logs_by_date_impl(&conn, "2026-04-01").unwrap();
        assert!((day[0].kcal - 240.0).abs() < 1e-6);

        // Deleting a referenced food archives it: hidden from lists, history intact.
        delete_food_impl(&conn, food.id).unwrap();
        assert!(list_foods_impl(&conn, None, None, Some("早餐系")).unwrap().is_empty());
        let day = get_logs_by_date_impl(&conn, "2026-04-01").unwrap();
        assert_eq!(day.len(), 1);
        assert_eq!(day[0].food_name, "酸奶碗");
        assert!((day[0].kcal - 240.0).abs() < 1e-6);

        let a = analyze_impl(&conn, "2026-04-01", "2026-04-30", "day").unwrap();
        assert!((a.total_kcal - 240.0).abs() < 1e-6);
        let cat_row = a.by_category.iter().find(|r| r.name == "测试类").unwrap();
        assert!((cat_row.kcal - 240.0).abs() < 1e-6);
        let tag_row = a.by_tag.iter().find(|r| r.name == "高蛋白").unwrap();
        assert!((tag_row.kcal - 240.0).abs() < 1e-3);
    }

    #[test]
    fn analysis_by_month_and_year_with_breakdowns() {
        let conn = test_conn();
        let rice = food_by_name(&conn, "米饭（蒸）"); // 116 kcal, 高碳水, 主食
        let chicken = food_by_name(&conn, "鸡胸肉"); // 133 kcal, 高蛋白, 低脂, 减脂友好
        let broccoli = food_by_name(&conn, "西兰花"); // 36 kcal, 低卡, 高纤维, 减脂友好

        // 2026-03-05: 150g rice (174) + 200g chicken (266) = 440
        add_log_impl(&conn, "2026-03-05", "lunch", rice, 150.0).unwrap();
        add_log_impl(&conn, "2026-03-05", "dinner", chicken, 200.0).unwrap();
        // 2026-03-06: 300g broccoli (108), goal 1800 → within goal
        add_log_impl(&conn, "2026-03-06", "lunch", broccoli, 300.0).unwrap();
        // 2026-11-20: 1000g rice (1160) > goal 1800? no; add chicken too to exceed?
        // Keep it simple: 2026-11-20 total 1160 → within goal.
        add_log_impl(&conn, "2026-11-20", "lunch", rice, 1000.0).unwrap();

        let march = analyze_impl(&conn, "2026-03-01", "2026-03-31", "day").unwrap();
        assert_eq!(march.days_in_range, 31);
        assert_eq!(march.days_logged, 2);
        assert_eq!(march.entries_count, 3);
        assert!((march.total_kcal - 548.0).abs() < 1e-6);
        assert!((march.avg_per_logged_day - 274.0).abs() < 1e-6);
        assert_eq!(march.trend.len(), 31);
        assert!((march.trend[4].kcal - 440.0).abs() < 1e-6); // 2026-03-05
        assert!((march.trend[5].kcal - 108.0).abs() < 1e-6); // 2026-03-06
        assert_eq!(march.trend[0].kcal, 0.0);
        assert_eq!(march.goal, Some(1800.0));
        assert_eq!(march.days_within_goal, 2);
        assert_eq!(march.days_over_goal, 0);

        // Category breakdown: 谷薯主食 174, 肉蛋类 266, 蔬菜 108.
        let cat_sum: f64 = march.by_category.iter().map(|r| r.kcal).sum();
        assert!((cat_sum - 548.0).abs() < 1e-6);
        assert_eq!(march.by_category[0].name, "肉蛋类");
        let veg = march.by_category.iter().find(|r| r.name == "蔬菜").unwrap();
        assert!((veg.kcal - 108.0).abs() < 1e-6);
        assert!((veg.percent - 108.0 / 548.0 * 100.0).abs() < 0.01);

        // Tag breakdown: 减脂友好 = chicken 266 + broccoli 108 = 374.
        let lowfat_friendly = march.by_tag.iter().find(|r| r.name == "减脂友好").unwrap();
        assert!((lowfat_friendly.kcal - 374.0).abs() < 1e-6);
        assert_eq!(lowfat_friendly.count, 2);
        let high_carb = march.by_tag.iter().find(|r| r.name == "高碳水").unwrap();
        assert!((high_carb.kcal - 174.0).abs() < 1e-6);
        assert!(march.by_tag.iter().all(|r| r.name != "未打标签"));

        // Top foods ordered by kcal desc.
        assert_eq!(march.top_foods[0].name, "鸡胸肉");
        assert_eq!(march.top_foods[1].name, "米饭（蒸）");
        assert!(!march.top_foods.is_empty());

        // Year view (month granularity).
        let year = analyze_impl(&conn, "2026-01-01", "2026-12-31", "month").unwrap();
        assert_eq!(year.trend.len(), 12);
        assert_eq!(year.trend[2].key, "2026-03");
        assert!((year.trend[2].kcal - 548.0).abs() < 1e-6);
        assert_eq!(year.trend[2].days_logged, 2);
        assert!((year.trend[10].kcal - 1160.0).abs() < 1e-6);
        assert_eq!(year.trend[0].kcal, 0.0);
        assert_eq!(year.days_logged, 3);
        assert!((year.total_kcal - 1708.0).abs() < 1e-6);

        // Errors.
        assert!(analyze_impl(&conn, "2026-03-31", "2026-03-01", "day").is_err());
        assert!(analyze_impl(&conn, "2026-03-01", "2026-03-31", "week").is_err());
        assert!(analyze_impl(&conn, "bad", "2026-03-31", "day").is_err());
        assert!(analyze_impl(&conn, "2000-01-01", "2026-12-31", "month").is_err());
    }

    #[test]
    fn untagged_and_over_goal_are_reported() {
        let conn = test_conn();
        let cat = add_category_impl(&conn, "自定义").unwrap();
        let mut fi = input("神秘料理", 500.0, &[]);
        fi.category_id = Some(cat.id);
        let food = add_food_impl(&conn, &fi).unwrap();
        set_setting_impl(&conn, "daily_goal", "1000").unwrap();
        add_log_impl(&conn, "2026-05-01", "dinner", food.id, 300.0).unwrap(); // 1500 > 1000
        let a = analyze_impl(&conn, "2026-05-01", "2026-05-31", "day").unwrap();
        assert_eq!(a.days_over_goal, 1);
        assert_eq!(a.days_within_goal, 0);
        assert_eq!(a.by_tag.len(), 1);
        assert_eq!(a.by_tag[0].name, "未打标签");
        assert!((a.by_tag[0].kcal - 1500.0).abs() < 1e-6);
        assert_eq!(a.by_category[0].name, "自定义");
    }

    #[test]
    fn restore_builtin_foods_restores_missing_and_archived() {
        let mut c = test_conn();
        let total = list_foods_impl(&c, None, None, None).unwrap().len();

        // Hard-delete an unused built-in food.
        let apple = food_by_name(&c, "苹果");
        delete_food_impl(&c, apple).unwrap();
        assert_eq!(list_foods_impl(&c, None, None, None).unwrap().len(), total - 1);

        // Archive a used built-in food.
        let egg = food_by_name(&c, "鸡蛋");
        add_log_impl(&c, "2026-06-01", "breakfast", egg, 50.0).unwrap();
        delete_food_impl(&c, egg).unwrap();
        assert_eq!(list_foods_impl(&c, None, None, None).unwrap().len(), total - 2);

        let restored = restore_builtin_foods_impl(&mut c).unwrap();
        assert_eq!(restored, 2);
        assert_eq!(list_foods_impl(&c, None, None, None).unwrap().len(), total);
        assert_eq!(get_logs_by_date_impl(&c, "2026-06-01").unwrap().len(), 1);
    }

    #[test]
    fn recognition_parser_handles_loose_model_output() {
        // plain JSON array
        let items =
            parse_recognition_content(r#"[{"name":"米饭","grams":150,"kcal_per_100g":116}]"#)
                .unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(
            items[0],
            RawRecognizedItem { name: "米饭".into(), grams: 150.0, kcal_per_100g: 116.0 }
        );

        // fenced code block + preamble + string numbers with units + nameless item
        let text = "识别结果如下：\n```json\n[{\"name\":\"鸡胸肉\",\"grams\":\"约 120 克\",\"kcal_per_100g\":\"133\"},{\"name\":\"  \",\"grams\":50},{\"name\":\"西兰花\",\"weight\":80,\"kcal\":36}]\n```";
        let items = parse_recognition_content(text).unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].name, "鸡胸肉");
        assert_eq!(items[0].grams, 120.0);
        assert_eq!(items[0].kcal_per_100g, 133.0);
        assert_eq!(items[1].name, "西兰花");
        assert_eq!(items[1].grams, 80.0);

        // object wrapper + clamping
        let wrapped = r#"{"items":[{"name":"苹果","grams":0,"kcal_per_100g":99999}]}"#;
        let items = parse_recognition_content(wrapped).unwrap();
        assert_eq!(items[0].grams, 1.0);
        assert_eq!(items[0].kcal_per_100g, 9000.0);

        // single object without kcal
        let single = parse_recognition_content(r#"{"name":"香蕉","grams":100}"#).unwrap();
        assert_eq!(single[0].name, "香蕉");
        assert_eq!(single[0].kcal_per_100g, 0.0);

        // invalid / empty
        assert!(parse_recognition_content("抱歉，我无法识别").is_err());
        assert!(parse_recognition_content("[]").is_err());
        assert!(parse_recognition_content("[{\"name\":\"\"}]").is_err());
    }

    #[test]
    fn recognition_food_matching_uses_brackets_and_aliases() {
        let conn = test_conn();
        let m = |name: &str| match_food_impl(&conn, name).unwrap().map(|f| f.name);
        assert_eq!(m("米饭").as_deref(), Some("米饭（蒸）"));
        assert_eq!(m("米饭(蒸)").as_deref(), Some("米饭（蒸）"));
        assert_eq!(m(" 米饭 （碗） ").as_deref(), Some("米饭（蒸）"));
        assert_eq!(m("西红柿").as_deref(), Some("番茄"));
        assert_eq!(m("番茄炒蛋"), None);
        assert_eq!(m("煎蛋").as_deref(), Some("鸡蛋"));
        assert_eq!(m("牛奶").as_deref(), Some("全脂牛奶"));
        assert_eq!(m("包菜").as_deref(), Some("卷心菜"));
        assert_eq!(m("苹果（1个）").as_deref(), Some("苹果"));
        assert_eq!(m("苹果").as_deref(), Some("苹果"));
        assert_eq!(m("西兰花").as_deref(), Some("西兰花"));
        assert_eq!(m("不存在的食物"), None);
        assert_eq!(m(""), None);
        // Exact match wins over alias-style partial names.
        assert_eq!(m("番茄酱").as_deref(), Some("番茄酱"));
        assert_eq!(m("鸡蛋黄").as_deref(), Some("鸡蛋黄"));
        assert_eq!(m("鸡胸脯肉").as_deref(), Some("鸡胸肉"));

        // Archived foods are not matched.
        let egg = food_by_name(&conn, "鸡蛋");
        add_log_impl(&conn, "2026-06-01", "breakfast", egg, 50.0).unwrap();
        delete_food_impl(&conn, egg).unwrap();
        assert_eq!(m("煎蛋"), None);
    }

    #[test]
    fn recognition_url_config_and_image_validation() {
        assert_eq!(
            chat_completions_url("https://open.bigmodel.cn/api/paas/v4").unwrap(),
            "https://open.bigmodel.cn/api/paas/v4/chat/completions"
        );
        assert_eq!(
            chat_completions_url("https://x.y/v1/").unwrap(),
            "https://x.y/v1/chat/completions"
        );
        assert_eq!(
            chat_completions_url("https://x.y/v1/chat/completions").unwrap(),
            "https://x.y/v1/chat/completions"
        );
        assert!(chat_completions_url("ftp://x").is_err());
        assert!(chat_completions_url("").is_err());

        assert!(validate_image_base64("").is_err());
        assert!(validate_image_base64("not base64!!").is_err());
        let huge = "A".repeat(8 * 1024 * 1024 + 1);
        assert!(validate_image_base64(&huge).is_err());
        assert!(validate_image_base64("aGVsbG8=").is_ok());

        let conn = test_conn();
        let (base, model, key) = ai_config(&conn).unwrap();
        assert_eq!(base, DEFAULT_AI_BASE_URL);
        assert_eq!(model, DEFAULT_AI_MODEL);
        assert!(key.is_empty());
        set_setting_impl(&conn, "ai_base_url", " https://example.com/v1 ").unwrap();
        set_setting_impl(&conn, "ai_model", "my-vl").unwrap();
        set_setting_impl(&conn, "ai_api_key", " sk-test ").unwrap();
        let (base, model, key) = ai_config(&conn).unwrap();
        assert_eq!(base, "https://example.com/v1");
        assert_eq!(model, "my-vl");
        assert_eq!(key, "sk-test");
    }

    #[test]
    fn recognition_request_body_disables_thinking_only_for_glm_multimodal() {
        let body = build_vision_request_body("glm-4.6v-flash", "aGVsbG8=");
        assert_eq!(body["model"], "glm-4.6v-flash");
        assert_eq!(body["thinking"]["type"], "disabled");
        assert_eq!(body["max_tokens"], 1024);
        assert_eq!(body["stream"], false);
        assert_eq!(
            body["messages"][0]["content"][1]["image_url"]["url"],
            "data:image/jpeg;base64,aGVsbG8="
        );
        assert_eq!(body["messages"][0]["content"][0]["type"], "text");
        assert!(body["messages"][0]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("JSON"));

        let other = build_vision_request_body("qwen-vl-plus", "aGVsbG8=");
        assert!(other.get("thinking").is_none());
        assert_eq!(other["max_tokens"], 1024);
        // GLM-4V-Flash rejects `thinking` and max_tokens > 1024 (verified against the live API).
        let old_glm = build_vision_request_body("glm-4v-flash", "aGVsbG8=");
        assert!(old_glm.get("thinking").is_none());
        // GLM-5.x rejects `thinking: disabled`.
        let glm5 = build_vision_request_body("glm-5.3-flash", "aGVsbG8=");
        assert!(glm5.get("thinking").is_none());
    }

    #[test]
    fn recognition_parses_vision_response_envelopes() {
        // content as a plain string
        let resp = r#"{"choices":[{"message":{"role":"assistant","content":"[{\"name\":\"米饭\",\"grams\":150,\"kcal_per_100g\":116}]"},"finish_reason":"stop"}]}"#;
        let items = parse_vision_response(resp).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].name, "米饭");
        assert_eq!(items[0].grams, 150.0);

        // content as an array of text parts
        let resp2 = r#"{"choices":[{"message":{"content":[{"type":"text","text":"[{\"name\":\"苹果\",\"grams\":120,\"kcal_per_100g\":53}]"}]},"finish_reason":"stop"}]}"#;
        let items2 = parse_vision_response(resp2).unwrap();
        assert_eq!(items2[0].name, "苹果");

        // missing content / truncated / non-JSON
        assert!(parse_vision_response(r#"{"choices":[]}"#).is_err());
        assert!(parse_vision_response(
            r#"{"choices":[{"message":{"content":""},"finish_reason":"length"}]}"#
        )
        .unwrap_err()
        .contains("截断"));
        assert!(parse_vision_response("not json").is_err());
    }

    #[test]
    fn recognition_without_key_fails_before_network() {
        let conn = std::sync::Mutex::new(test_conn());
        let err = tauri::async_runtime::block_on(recognize_food_image_impl(&conn, "aGVsbG8="))
            .unwrap_err();
        assert!(err.contains("API Key"), "unexpected error: {err}");
    }
}
