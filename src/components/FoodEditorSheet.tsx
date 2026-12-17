import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { api, errMsg, type Category, type Food, type TagCount } from "../api";
import { parseNumber } from "../lib/format";
import { Sheet } from "./Sheet";

type Props = {
  open: boolean;
  food: Food | null;
  initialName?: string;
  initialKcal?: number;
  onClose: () => void;
  onSaved: (food: Food) => void;
  onDeleted: () => void;
};

export function FoodEditorSheet({ open, food, initialName, initialKcal, onClose, onSaved, onDeleted }: Props) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [allTags, setAllTags] = useState<TagCount[]>([]);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [kcal, setKcal] = useState("");
  const [protein, setProtein] = useState("");
  const [fat, setFat] = useState("");
  const [carbs, setCarbs] = useState("");
  const [note, setNote] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    setBusy(false);
    setTagInput("");
    if (food) {
      setName(food.name);
      setCategoryId(food.category_id);
      setKcal(String(food.kcal));
      setProtein(food.protein != null ? String(food.protein) : "");
      setFat(food.fat != null ? String(food.fat) : "");
      setCarbs(food.carbs != null ? String(food.carbs) : "");
      setNote(food.note ?? "");
      setTags(food.tags);
    } else {
      setName(initialName ?? "");
      setCategoryId(null);
      setKcal(initialKcal != null && initialKcal > 0 ? String(Math.round(initialKcal)) : "");
      setProtein("");
      setFat("");
      setCarbs("");
      setNote("");
      setTags([]);
    }
    api.listCategories().then(setCategories).catch(() => {});
    api.listTags().then(setAllTags).catch(() => {});
  }, [open, food, initialName, initialKcal]);

  const addTag = (raw: string) => {
    const t = raw.trim().replace(/^#/, "");
    if (!t) return;
    if (t.length > 16) {
      setError("单个标签不超过 16 个字");
      return;
    }
    if (tags.includes(t)) {
      setTagInput("");
      return;
    }
    if (tags.length >= 16) {
      setError("标签最多 16 个");
      return;
    }
    setError(null);
    setTags([...tags, t]);
    setTagInput("");
  };

  const submit = async () => {
    setError(null);
    if (!name.trim()) {
      setError("请填写食材名称");
      return;
    }
    const kcalN = parseNumber(kcal);
    if (kcalN == null || kcalN > 9000) {
      setError("热量请填写 0~9000 之间的数字（大卡/100 克）");
      return;
    }
    const macros: { label: string; raw: string; value: number | null }[] = [
      { label: "蛋白质", raw: protein, value: null },
      { label: "脂肪", raw: fat, value: null },
      { label: "碳水", raw: carbs, value: null },
    ];
    for (const m of macros) {
      if (m.raw.trim() === "") continue;
      const v = parseNumber(m.raw);
      if (v == null || v > 1000) {
        setError(`${m.label}请填写 0~1000 之间的数字（克/100 克），或留空`);
        return;
      }
      m.value = v;
    }
    const input = {
      name: name.trim(),
      category_id: categoryId,
      kcal: kcalN,
      protein: macros[0].value,
      fat: macros[1].value,
      carbs: macros[2].value,
      note: note.trim() ? note.trim() : null,
      tags,
    };
    setBusy(true);
    try {
      const saved = food ? await api.updateFood(food.id, input) : await api.addFood(input);
      onSaved(saved);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!food) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteFood(food.id);
      onDeleted();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  const suggestions = allTags
    .map((t) => t.tag)
    .filter((t) => !tags.includes(t))
    .slice(0, 16);

  return (
    <Sheet
      open={open}
      title={food ? "编辑食材" : "新建食材"}
      onClose={onClose}
      footer={
        confirmDelete ? (
          <div className="confirm-bar">
            <span className="confirm-text">
              {food && food.log_count > 0
                ? `已记录 ${food.log_count} 次，删除后历史记录保留`
                : "确定删除该食材？"}
            </span>
            <button className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
              取消
            </button>
            <button className="btn btn-danger" onClick={remove} disabled={busy}>
              确认删除
            </button>
          </div>
        ) : (
          <div className="footer-row">
            {food ? (
              <button className="btn btn-ghost danger-text" onClick={() => setConfirmDelete(true)}>
                删除
              </button>
            ) : (
              <span />
            )}
            <div className="footer-actions">
              <button className="btn btn-ghost" onClick={onClose}>
                取消
              </button>
              <button className="btn btn-primary" onClick={submit} disabled={busy}>
                {busy ? "保存中…" : "保存"}
              </button>
            </div>
          </div>
        )
      }
    >
      <div className="form">
        <label className="field">
          <span className="field-label">名称</span>
          <input
            className="input"
            value={name}
            maxLength={40}
            placeholder="例如：番茄炒蛋"
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <div className="field">
          <span className="field-label">分类</span>
          <div className="chip-row">
            <button
              type="button"
              className={`chip${categoryId === null ? " active" : ""}`}
              onClick={() => setCategoryId(null)}
            >
              未分类
            </button>
            {categories.map((c) => (
              <button
                type="button"
                key={c.id}
                className={`chip${categoryId === c.id ? " active" : ""}`}
                onClick={() => setCategoryId(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>

        <label className="field">
          <span className="field-label">
            热量 <small>大卡 / 100 克</small>
          </span>
          <input
            className="input input-lg"
            inputMode="decimal"
            value={kcal}
            placeholder="0"
            onChange={(e) => setKcal(e.target.value)}
          />
        </label>

        <div className="field">
          <span className="field-label">
            营养素 <small>克 / 100 克，选填</small>
          </span>
          <div className="triple">
            <label className="mini-field">
              <span>蛋白质</span>
              <input
                className="input"
                inputMode="decimal"
                value={protein}
                placeholder="—"
                onChange={(e) => setProtein(e.target.value)}
              />
            </label>
            <label className="mini-field">
              <span>脂肪</span>
              <input
                className="input"
                inputMode="decimal"
                value={fat}
                placeholder="—"
                onChange={(e) => setFat(e.target.value)}
              />
            </label>
            <label className="mini-field">
              <span>碳水</span>
              <input
                className="input"
                inputMode="decimal"
                value={carbs}
                placeholder="—"
                onChange={(e) => setCarbs(e.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="field">
          <span className="field-label">标签</span>
          {tags.length > 0 && (
            <div className="tag-wrap">
              {tags.map((t) => (
                <span className="tag selected" key={t}>
                  {t}
                  <button
                    type="button"
                    aria-label={`移除标签 ${t}`}
                    onClick={() => setTags(tags.filter((x) => x !== t))}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="tag-input-row">
            <input
              className="input"
              value={tagInput}
              maxLength={16}
              placeholder="输入标签，如 高蛋白"
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addTag(tagInput);
                }
              }}
            />
            <button
              type="button"
              className="btn btn-soft"
              onClick={() => addTag(tagInput)}
              disabled={!tagInput.trim()}
            >
              <Plus size={16} /> 添加
            </button>
          </div>
          {suggestions.length > 0 && (
            <div className="tag-wrap suggestions">
              {suggestions.map((t) => (
                <button type="button" key={t} className="tag addable" onClick={() => addTag(t)}>
                  <Plus size={11} /> {t}
                </button>
              ))}
            </div>
          )}
        </div>

        <label className="field">
          <span className="field-label">
            备注 <small>选填</small>
          </span>
          <input
            className="input"
            value={note}
            maxLength={200}
            placeholder="例如：按熟重计算"
            onChange={(e) => setNote(e.target.value)}
          />
        </label>

        {error && <div className="form-error">{error}</div>}
      </div>
    </Sheet>
  );
}
