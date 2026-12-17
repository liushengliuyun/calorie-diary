import { useCallback, useEffect, useMemo, useState } from "react";
import { Camera, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { api, errMsg, type Food, type LogEntry, type MealKey } from "../api";
import { addDaysISO, monthDayCN, todayISO, weekdayCN } from "../lib/date";
import { fmtInt, fmtNum, MEALS, mealLabel, parseNumber } from "../lib/format";
import { Sheet } from "../components/Sheet";
import { FoodPickerSheet } from "../components/FoodPickerSheet";
import { FoodEditorSheet } from "../components/FoodEditorSheet";
import { RecognitionSheet } from "../components/RecognitionSheet";
import { useToast } from "../components/Toast";

export function TodayPage() {
  const toast = useToast();
  const today = todayISO();
  const [date, setDate] = useState(today);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [goal, setGoal] = useState(1800);

  const [pickerMeal, setPickerMeal] = useState<MealKey | null>(null);
  const [pendingFood, setPendingFood] = useState<Food | null>(null);
  const [pendingMeal, setPendingMeal] = useState<MealKey>("lunch");
  const [newFoodOpen, setNewFoodOpen] = useState(false);
  const [newFoodName, setNewFoodName] = useState("");
  const [editLog, setEditLog] = useState<LogEntry | null>(null);
  const [recognizeOpen, setRecognizeOpen] = useState(false);

  const loadLogs = useCallback(() => {
    api
      .getLogsByDate(date)
      .then((list) => setLogs(list))
      .catch((e) => toast(errMsg(e), "error"));
  }, [date, toast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    api
      .getSetting("daily_goal")
      .then((v) => {
        const n = v ? Number(v) : NaN;
        if (Number.isFinite(n) && n > 0) setGoal(n);
      })
      .catch(() => {});
  }, []);

  const { total, byMeal } = useMemo(() => {
    const map: Record<MealKey, LogEntry[]> = { breakfast: [], lunch: [], dinner: [], snack: [] };
    let sum = 0;
    for (const l of logs) {
      if (map[l.meal]) map[l.meal].push(l);
      sum += l.kcal;
    }
    return { total: sum, byMeal: map };
  }, [logs]);

  const R = 54;
  const CIRC = 2 * Math.PI * R;
  const ratio = goal > 0 ? Math.min(1, total / goal) : 0;
  const over = total > goal;
  const remaining = Math.max(0, goal - total);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">{date === today ? "今日" : "记录"}</h1>
          <p className="page-sub">{date === today ? "记录今天吃过的食物" : "查看或补记这一天的饮食"}</p>
        </div>
        {date !== today && (
          <button className="pill-btn" onClick={() => setDate(today)}>
            回到今天
          </button>
        )}
      </header>

      <div className="date-nav card">
        <button
          className="icon-btn"
          aria-label="前一天"
          onClick={() => setDate(addDaysISO(date, -1))}
        >
          <ChevronLeft size={20} />
        </button>
        <label className="date-label">
          <span>{monthDayCN(date)} {weekdayCN(date)}</span>
          <input
            type="date"
            className="date-input-hidden"
            value={date}
            max={today}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </label>
        <button
          className="icon-btn"
          aria-label="后一天"
          disabled={date >= today}
          onClick={() => setDate(addDaysISO(date, 1))}
        >
          <ChevronRight size={20} />
        </button>
      </div>

      <div className="card summary-card">
        <div className="ring" role="img" aria-label={`已摄入 ${fmtInt(total)} 大卡，目标 ${fmtInt(goal)} 大卡`}>
          <svg width="136" height="136" viewBox="0 0 136 136">
            <circle cx="68" cy="68" r={R} fill="none" stroke="var(--ring-track)" strokeWidth="12" />
            {total > 0 && (
              <circle
                cx="68"
                cy="68"
                r={R}
                fill="none"
                stroke={over ? "var(--critical)" : "var(--accent)"}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={CIRC}
                strokeDashoffset={CIRC * (1 - ratio)}
                transform="rotate(-90 68 68)"
                className="ring-progress"
              />
            )}
          </svg>
          <div className="ring-center">
            <span className="ring-total">{fmtInt(total)}</span>
            <span className="ring-unit">大卡</span>
          </div>
        </div>
        <div className="summary-info">
          <span className="eyebrow">已摄入</span>
          {total === 0 ? (
            <div className="summary-main">今天还没有记录</div>
          ) : over ? (
            <div className="summary-main over">已超出 {fmtInt(total - goal)} 大卡</div>
          ) : (
            <div className="summary-main">
              还可摄入 <b>{fmtInt(remaining)}</b> 大卡
            </div>
          )}
          <div className="summary-sub">
            每日目标 {fmtInt(goal)} 大卡
          </div>
        </div>
      </div>

      <button className="card scan-btn" onClick={() => setRecognizeOpen(true)}>
        <span className="scan-ic">
          <Camera size={20} />
        </span>
        <span className="scan-text">
          <span className="scan-title">拍照识别食物</span>
          <span className="scan-sub">拍一张照片，AI 帮你识别食材并估算份量与热量</span>
        </span>
        <ChevronRight size={18} className="scan-arrow" />
      </button>

      {MEALS.map((meal) => {
        const entries = byMeal[meal.key];
        const sum = entries.reduce((s, e) => s + e.kcal, 0);
        return (
          <section className="card meal-card" key={meal.key}>
            <div className="meal-head">
              <div className="meal-title">
                <i className={`meal-dot meal-${meal.key}`} />
                {meal.label}
              </div>
              <div className="meal-total">
                {entries.length > 0 ? `${fmtInt(sum)} 大卡` : <span className="muted">未记录</span>}
              </div>
            </div>
            {entries.map((e) => (
              <button className="log-row" key={e.id} onClick={() => setEditLog(e)}>
                <span className="log-main">
                  <span className="log-name">{e.food_name}</span>
                  <span className="log-meta">
                    {fmtNum(e.grams)} 克{e.category_name ? ` · ${e.category_name}` : ""}
                  </span>
                </span>
                <span className="log-kcal">
                  {fmtInt(e.kcal)}
                  <small> 大卡</small>
                </span>
              </button>
            ))}
            <button className="add-row" onClick={() => setPickerMeal(meal.key)}>
              <Plus size={16} /> 添加{meal.label}
            </button>
          </section>
        );
      })}

      <FoodPickerSheet
        open={pickerMeal !== null}
        title={pickerMeal ? `添加到${mealLabel(pickerMeal)}` : "添加食物"}
        onClose={() => setPickerMeal(null)}
        onPicked={(food) => {
          if (pickerMeal) setPendingMeal(pickerMeal);
          setPickerMeal(null);
          setPendingFood(food);
        }}
        onCreateNew={(q) => {
          setNewFoodName(q);
          setNewFoodOpen(true);
        }}
      />

      {newFoodOpen && (
        <FoodEditorSheet
          open
          food={null}
          initialName={newFoodName}
          onClose={() => setNewFoodOpen(false)}
          onSaved={(food) => {
            setNewFoodOpen(false);
            if (pickerMeal) setPendingMeal(pickerMeal);
            setPickerMeal(null);
            setPendingFood(food);
            toast("食材已创建");
          }}
          onDeleted={() => setNewFoodOpen(false)}
        />
      )}

      {pendingFood && (
        <GramsSheet
          key={pendingFood.id}
          food={pendingFood}
          initialDate={date}
          initialMeal={pendingMeal}
          onClose={() => setPendingFood(null)}
          onAdded={() => {
            setPendingFood(null);
            loadLogs();
            toast("已添加记录");
          }}
        />
      )}

      <RecognitionSheet
        open={recognizeOpen}
        date={date}
        onClose={() => setRecognizeOpen(false)}
        onDone={(count, meal) => {
          setRecognizeOpen(false);
          loadLogs();
          toast(`已添加 ${count} 项到${mealLabel(meal)}`);
        }}
      />

      {editLog && (
        <EditLogSheet
          key={editLog.id}
          log={editLog}
          onClose={() => setEditLog(null)}
          onSaved={() => {
            setEditLog(null);
            loadLogs();
            toast("已更新记录");
          }}
          onDeleted={() => {
            setEditLog(null);
            loadLogs();
            toast("已删除记录");
          }}
        />
      )}
    </div>
  );
}

function GramsSheet({
  food,
  initialDate,
  initialMeal,
  onClose,
  onAdded,
}: {
  food: Food;
  initialDate: string;
  initialMeal: MealKey;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [grams, setGrams] = useState("100");
  const [meal, setMeal] = useState<MealKey>(initialMeal);
  const [date, setDate] = useState(initialDate);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = parseNumber(grams);
  const kcal = n != null ? (n * food.kcal) / 100 : 0;
  const today = todayISO();

  const submit = async () => {
    if (n == null || n <= 0 || n > 50000) {
      setError("请输入 0~50000 之间的克数");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.addLog(date, meal, food.id, n);
      onAdded();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <Sheet
      open
      title={`添加到${mealLabel(meal)}`}
      onClose={onClose}
      footer={
        <div className="footer-row">
          <span />
          <div className="footer-actions">
            <button className="btn btn-ghost" onClick={onClose}>
              取消
            </button>
            <button className="btn btn-primary" onClick={submit} disabled={busy}>
              {busy ? "添加中…" : `添加 · ${fmtInt(kcal)} 大卡`}
            </button>
          </div>
        </div>
      }
    >
      <div className="form">
        <div className="picked-food">
          <div className="picked-info">
            <div className="picked-name">{food.name}</div>
            <div className="picked-meta">
              {food.category_name ?? "未分类"} · {fmtInt(food.kcal)} 大卡/100克
              {food.tags.length > 0 ? ` · ${food.tags.slice(0, 3).join(" ")}` : ""}
            </div>
          </div>
          <div className="picked-kcal">
            {fmtInt(kcal)}
            <small> 大卡</small>
          </div>
        </div>

        <label className="field">
          <span className="field-label">
            份量 <small>克</small>
          </span>
          <input
            className="input input-lg"
            inputMode="decimal"
            value={grams}
            autoFocus
            onFocus={(e) => e.target.select()}
            onChange={(e) => setGrams(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
          />
        </label>
        <div className="chip-row">
          {[50, 100, 150, 200, 300].map((g) => (
            <button
              key={g}
              className={`chip${n === g ? " active" : ""}`}
              onClick={() => setGrams(String(g))}
            >
              {g} 克
            </button>
          ))}
        </div>

        <div className="field">
          <span className="field-label">餐次</span>
          <div className="chip-row">
            {MEALS.map((m) => (
              <button
                key={m.key}
                className={`chip${meal === m.key ? " active" : ""}`}
                onClick={() => setMeal(m.key)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <label className="field">
          <span className="field-label">日期</span>
          <input
            className="input"
            type="date"
            value={date}
            max={today}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </label>

        {error && <div className="form-error">{error}</div>}
      </div>
    </Sheet>
  );
}

function EditLogSheet({
  log,
  onClose,
  onSaved,
  onDeleted,
}: {
  log: LogEntry;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const [grams, setGrams] = useState(String(log.grams));
  const [meal, setMeal] = useState<MealKey>(log.meal);
  const [date, setDate] = useState(log.date);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const n = parseNumber(grams);
  const kcal = n != null ? (n * log.kcal_per_100g) / 100 : 0;
  const today = todayISO();

  const save = async () => {
    if (n == null || n <= 0 || n > 50000) {
      setError("请输入 0~50000 之间的克数");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.updateLog(log.id, date, meal, n);
      onSaved();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  const remove = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.deleteLog(log.id);
      onDeleted();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
      setConfirm(false);
    }
  };

  return (
    <Sheet
      open
      title="编辑记录"
      onClose={onClose}
      footer={
        confirm ? (
          <div className="confirm-bar">
            <span className="confirm-text">确定删除这条记录？</span>
            <button className="btn btn-ghost" onClick={() => setConfirm(false)}>
              取消
            </button>
            <button className="btn btn-danger" onClick={remove} disabled={busy}>
              确认删除
            </button>
          </div>
        ) : (
          <div className="footer-row">
            <button className="btn btn-ghost danger-text" onClick={() => setConfirm(true)}>
              删除
            </button>
            <div className="footer-actions">
              <button className="btn btn-ghost" onClick={onClose}>
                取消
              </button>
              <button className="btn btn-primary" onClick={save} disabled={busy}>
                {busy ? "保存中…" : "保存"}
              </button>
            </div>
          </div>
        )
      }
    >
      <div className="form">
        <div className="picked-food">
          <div className="picked-info">
            <div className="picked-name">{log.food_name}</div>
            <div className="picked-meta">
              {log.category_name ?? "未分类"} · {fmtInt(log.kcal_per_100g)} 大卡/100克
            </div>
          </div>
          <div className="picked-kcal">
            {fmtInt(kcal)}
            <small> 大卡</small>
          </div>
        </div>

        <label className="field">
          <span className="field-label">
            份量 <small>克</small>
          </span>
          <input
            className="input input-lg"
            inputMode="decimal"
            value={grams}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setGrams(e.target.value)}
          />
        </label>
        <div className="chip-row">
          {[50, 100, 150, 200, 300].map((g) => (
            <button
              key={g}
              className={`chip${n === g ? " active" : ""}`}
              onClick={() => setGrams(String(g))}
            >
              {g} 克
            </button>
          ))}
        </div>

        <div className="field">
          <span className="field-label">餐次</span>
          <div className="chip-row">
            {MEALS.map((m) => (
              <button
                key={m.key}
                className={`chip${meal === m.key ? " active" : ""}`}
                onClick={() => setMeal(m.key)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <label className="field">
          <span className="field-label">日期</span>
          <input
            className="input"
            type="date"
            value={date}
            max={today}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </label>

        {error && <div className="form-error">{error}</div>}
      </div>
    </Sheet>
  );
}
