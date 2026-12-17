import { useEffect, useRef, useState } from "react";
import { Camera, Circle, CircleCheck, Image as ImageIcon, Plus, RefreshCw } from "lucide-react";
import { api, errMsg, type Food, type MealKey } from "../api";
import { fmtInt, MEALS, mealLabel, parseNumber } from "../lib/format";
import { prepareImage } from "../lib/image";
import { Sheet } from "./Sheet";
import { FoodEditorSheet } from "./FoodEditorSheet";
import { FoodPickerSheet } from "./FoodPickerSheet";
import { useToast } from "./Toast";

type Phase = "pick" | "recognizing" | "result" | "error";

type Draft = {
  key: number;
  aiName: string;
  grams: string;
  kcalPer100g: number;
  matched: Food | null;
  checked: boolean;
};

type Props = {
  open: boolean;
  date: string;
  onClose: () => void;
  onDone: (count: number, meal: MealKey) => void;
};

function defaultMealByHour(): MealKey {
  const h = new Date().getHours();
  if (h >= 4 && h < 10) return "breakfast";
  if (h >= 10 && h < 15) return "lunch";
  if (h >= 17 && h < 21) return "dinner";
  return "snack";
}

export function RecognitionSheet({ open, date, onClose, onDone }: Props) {
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>("pick");
  const [preview, setPreview] = useState<string | null>(null);
  const [base64, setBase64] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [meal, setMeal] = useState<MealKey>("lunch");
  const [busy, setBusy] = useState(false);
  const [pickerFor, setPickerFor] = useState<number | null>(null);
  const [newFoodKey, setNewFoodKey] = useState<number | null>(null);
  const [newFoodName, setNewFoodName] = useState("");
  const [newFoodKcal, setNewFoodKcal] = useState(0);
  const reqRef = useRef(0);
  const keySeq = useRef(0);

  useEffect(() => {
    reqRef.current += 1; // ignore responses from any previous session
    if (!open) return;
    setPhase("pick");
    setPreview(null);
    setBase64(null);
    setError(null);
    setDrafts([]);
    setBusy(false);
    setPickerFor(null);
    setNewFoodKey(null);
    setMeal(defaultMealByHour());
  }, [open]);

  const runRecognize = async (b64: string) => {
    const id = ++reqRef.current;
    setPhase("recognizing");
    setError(null);
    try {
      const items = await api.recognizeFoodImage(b64);
      if (id !== reqRef.current) return;
      const next: Draft[] = items.map((it) => ({
        key: ++keySeq.current,
        aiName: it.name,
        grams: String(Math.max(1, Math.round(it.grams))),
        kcalPer100g: it.kcal_per_100g,
        matched: it.matched,
        checked: it.matched != null,
      }));
      setDrafts(next);
      setPhase("result");
    } catch (e) {
      if (id !== reqRef.current) return;
      setError(errMsg(e));
      setPhase("error");
    }
  };

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    const id = ++reqRef.current;
    setPhase("recognizing");
    setError(null);
    setDrafts([]);
    try {
      const { base64: b64, previewUrl } = await prepareImage(file);
      if (id !== reqRef.current) return;
      setPreview(previewUrl);
      setBase64(b64);
      await runRecognize(b64);
    } catch (e) {
      if (id !== reqRef.current) return;
      setError(errMsg(e));
      setPhase("error");
    }
  };

  const resetPick = () => {
    reqRef.current += 1;
    setPhase("pick");
    setPreview(null);
    setBase64(null);
    setError(null);
    setDrafts([]);
    setBusy(false);
    setPickerFor(null);
    setNewFoodKey(null);
  };

  const updateDraft = (key: number, patch: Partial<Draft>) =>
    setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const effPer100 = (d: Draft) => (d.matched ? d.matched.kcal : d.kcalPer100g);
  const draftGrams = (d: Draft) => parseNumber(d.grams);
  const draftKcal = (d: Draft) => {
    const g = draftGrams(d);
    return g == null ? 0 : (g * effPer100(d)) / 100;
  };
  const selected = drafts.filter((d) => d.checked);
  const anyInvalid = selected.some((d) => {
    const g = draftGrams(d);
    return g == null || g <= 0 || g > 50000 || !d.matched;
  });
  const totalKcal = selected.reduce((s, d) => s + draftKcal(d), 0);

  const confirm = async () => {
    if (busy || selected.length === 0 || anyInvalid) return;
    setBusy(true);
    let added = 0;
    const failures: string[] = [];
    for (const d of selected) {
      const g = draftGrams(d);
      if (g == null || !d.matched) continue;
      try {
        await api.addLog(date, meal, d.matched.id, g);
        added += 1;
      } catch (e) {
        failures.push(errMsg(e));
      }
    }
    setBusy(false);
    if (added > 0) {
      if (failures.length > 0) {
        toast(`已添加 ${added} 项，${failures.length} 项失败：${failures[0]}`, "error");
      }
      onDone(added, meal);
    } else {
      toast(failures[0] ?? "添加失败，请重试", "error");
    }
  };

  if (!open) return null;

  const draftFor = (key: number | null) => drafts.find((d) => d.key === key) ?? null;
  const pickerDraft = draftFor(pickerFor);
  const editingDraft = draftFor(newFoodKey);

  const title = phase === "result" ? "识别结果" : "拍照识别";

  return (
    <>
      <Sheet
        open
        title={title}
        onClose={onClose}
        footer={
          phase === "result" ? (
            <div className="footer-row">
              <span className="rec-foot-total">
                已选 {selected.length} 项 · <b>{fmtInt(totalKcal)}</b> 大卡
              </span>
              <div className="footer-actions">
                <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
                  取消
                </button>
                <button
                  className="btn btn-primary"
                  onClick={confirm}
                  disabled={busy || selected.length === 0 || anyInvalid}
                >
                  {busy ? "添加中…" : `加入${mealLabel(meal)}`}
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        {phase === "pick" && (
          <div className="rec-pick">
            <div className="rec-intro">
              <div className="rec-intro-ic">
                <Camera size={24} />
              </div>
              <div>
                <div className="rec-intro-title">拍一张照片，AI 帮你估算热量</div>
                <div className="rec-intro-sub">
                  识别照片里的食物并估算克数，结果会先列成草稿，你核对、修改后再加入记录。
                </div>
              </div>
            </div>
            <div className="rec-pick-actions">
              <label className="rec-photo-btn primary">
                <Camera size={22} />
                <span>拍照</span>
                <input
                  className="visually-hidden"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    void handleFile(f);
                  }}
                />
              </label>
              <label className="rec-photo-btn">
                <ImageIcon size={22} />
                <span>从相册选择</span>
                <input
                  className="visually-hidden"
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    void handleFile(f);
                  }}
                />
              </label>
            </div>
            <p className="hint">
              照片会在本机压缩到约 1024 像素后，发送到「设置 → 拍照识别」中配置的识别服务（默认智谱
              GLM-4.6V-Flash）。AI 估算仅供参考，份量请以实际为准。
            </p>
          </div>
        )}

        {phase === "recognizing" && (
          <div className="rec-wait">
            {preview && <img className="rec-preview lg" src={preview} alt="待识别的照片" />}
            <div className="spinner" aria-hidden="true" />
            <p className="rec-wait-text">正在识别食物…</p>
            <p className="hint">通常需要 5~15 秒，请稍候</p>
            <button className="btn btn-ghost btn-sm" onClick={resetPick}>
              取消
            </button>
          </div>
        )}

        {phase === "error" && (
          <div className="rec-wait">
            {preview && <img className="rec-preview lg" src={preview} alt="识别失败的照片" />}
            <div className="form-error rec-error">{error}</div>
            <div className="rec-pick-actions">
              {base64 && (
                <button className="btn btn-primary" onClick={() => void runRecognize(base64)}>
                  <RefreshCw size={16} /> 重试
                </button>
              )}
              <button className="btn btn-soft" onClick={resetPick}>
                重新选择图片
              </button>
            </div>
          </div>
        )}

        {phase === "result" && (
          <div className="rec-result">
            <div className="rec-top">
              {preview && <img className="rec-preview" src={preview} alt="识别的照片" />}
              <div className="rec-top-info">
                <div className="rec-count">识别到 {drafts.length} 种食物</div>
                <div className="rec-sub">
                  AI 估算可能有偏差，请逐项核对名称与份量
                  {drafts.some((d) => !d.matched) ? "；未匹配的项需选择或新建食材" : ""}。
                </div>
                <button className="pill-btn sm" onClick={resetPick}>
                  <RefreshCw size={14} /> 重新识别
                </button>
              </div>
            </div>

            <div className="rec-list">
              {drafts.map((d) => {
                const per = effPer100(d);
                const kcal = draftKcal(d);
                const matched = d.matched;
                const renamed = matched != null && matched.name !== d.aiName;
                return (
                  <div
                    className={`rec-row${d.checked ? " on" : ""}${matched ? "" : " unmatched"}`}
                    key={d.key}
                  >
                    <button
                      className="rec-check"
                      role="checkbox"
                      aria-checked={d.checked}
                      aria-label={`选择 ${d.aiName}`}
                      disabled={!matched}
                      onClick={() => updateDraft(d.key, { checked: !d.checked })}
                    >
                      {d.checked ? <CircleCheck size={22} /> : <Circle size={22} />}
                    </button>
                    <div className="rec-main">
                      <div className="rec-name">
                        {d.aiName}
                        {renamed && <span className="rec-matched">→ {matched!.name}</span>}
                      </div>
                      <div className="rec-meta">
                        {matched
                          ? `匹配食材库 · ${fmtInt(matched.kcal)} 大卡/100克`
                          : per > 0
                            ? `不在食材库 · AI 估算 ${fmtInt(per)} 大卡/100克`
                            : "不在食材库 · 无热量估算"}
                      </div>
                      <div className="rec-row-actions">
                        {matched ? (
                          <button className="link-btn" onClick={() => setPickerFor(d.key)}>
                            更换食材
                          </button>
                        ) : (
                          <>
                            <button className="link-btn" onClick={() => setPickerFor(d.key)}>
                              从食材库选择
                            </button>
                            <button
                              className="link-btn"
                              onClick={() => {
                                setNewFoodName(d.aiName);
                                setNewFoodKcal(d.kcalPer100g);
                                setNewFoodKey(d.key);
                              }}
                            >
                              <Plus size={12} /> 新建食材
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="rec-right">
                      <div className="rec-grams">
                        <input
                          className="input rec-grams-input"
                          inputMode="decimal"
                          value={d.grams}
                          aria-label={`${d.aiName} 的克数`}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => updateDraft(d.key, { grams: e.target.value })}
                        />
                        <span>克</span>
                      </div>
                      <div className="rec-kcal">
                        {fmtInt(kcal)} <small>大卡</small>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="field rec-meal-field">
              <span className="field-label">
                加入餐次 <small>{date}</small>
              </span>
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
          </div>
        )}
      </Sheet>

      {pickerDraft && (
        <FoodPickerSheet
          open
          title={`为「${pickerDraft.aiName}」选择食材`}
          onClose={() => setPickerFor(null)}
          onPicked={(food) => {
            const k = pickerFor;
            setPickerFor(null);
            if (k != null) updateDraft(k, { matched: food, checked: true });
          }}
          onCreateNew={(q) => {
            const k = pickerFor;
            setPickerFor(null);
            if (k != null) {
              setNewFoodName(q || pickerDraft.aiName);
              setNewFoodKcal(pickerDraft.kcalPer100g);
              setNewFoodKey(k);
            }
          }}
        />
      )}

      {editingDraft && (
        <FoodEditorSheet
          open
          food={null}
          initialName={newFoodName}
          initialKcal={newFoodKcal}
          onClose={() => setNewFoodKey(null)}
          onSaved={(food) => {
            const k = newFoodKey;
            setNewFoodKey(null);
            if (k != null) updateDraft(k, { matched: food, checked: true });
            toast("已新建并匹配食材");
          }}
          onDeleted={() => setNewFoodKey(null)}
        />
      )}
    </>
  );
}
