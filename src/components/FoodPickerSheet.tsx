import { useEffect, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { api, errMsg, type Category, type Food } from "../api";
import { fmtInt } from "../lib/format";
import { Sheet } from "./Sheet";

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  onPicked: (food: Food) => void;
  onCreateNew: (query: string) => void;
};

export function FoodPickerSheet({ open, title, onClose, onPicked, onCreateNew }: Props) {
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [foods, setFoods] = useState<Food[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCategoryId(null);
    setError(null);
    api.listCategories().then(setCategories).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    api
      .listFoods({ query, categoryId })
      .then((list) => {
        if (!cancelled) {
          setFoods(list);
          setError(null);
        }
      })
      .catch((e) => {
        if (!cancelled) setError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, query, categoryId]);

  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <div className="picker">
        <div className="search-box">
          <Search size={18} className="search-icon" />
          <input
            className="search-input"
            value={query}
            placeholder="搜索食材名称或标签"
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {query && (
            <button className="search-clear" aria-label="清空搜索" onClick={() => setQuery("")}>
              <X size={16} />
            </button>
          )}
        </div>

        <div className="chip-row">
          <button
            className={`chip${categoryId === null ? " active" : ""}`}
            onClick={() => setCategoryId(null)}
          >
            全部
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              className={`chip${categoryId === c.id ? " active" : ""}`}
              onClick={() => setCategoryId(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>

        {error && <div className="form-error">{error}</div>}

        <div className="picker-list">
          {loading && foods.length === 0 && <div className="empty-inline">加载中…</div>}
          {!loading && foods.length === 0 && (
            <div className="picker-empty">
              <p>没有找到匹配的食材</p>
              <button className="btn btn-soft" onClick={() => onCreateNew(query.trim())}>
                <Plus size={16} /> 新建食材{query.trim() ? `「${query.trim()}」` : ""}
              </button>
            </div>
          )}
          {foods.map((f) => (
            <button className="pick-row" key={f.id} onClick={() => onPicked(f)}>
              <span className="pick-main">
                <span className="pick-name">{f.name}</span>
                <span className="pick-meta">
                  {f.category_name ?? "未分类"}
                  {f.tags.length > 0 ? ` · ${f.tags.slice(0, 3).join(" ")}` : ""}
                  {f.log_count > 0 ? ` · 已记 ${f.log_count} 次` : ""}
                </span>
              </span>
              <span className="pick-kcal">
                <b>{fmtInt(f.kcal)}</b>
                <small>大卡/100克</small>
              </span>
            </button>
          ))}
        </div>

        {!loading && foods.length > 0 && (
          <button className="btn btn-soft full" onClick={() => onCreateNew(query.trim())}>
            <Plus size={16} /> 新建食材
          </button>
        )}
        {foods.length > 0 && (
          <div className="hint center">食材热量均按每 100 克计，添加时再按实际克数换算</div>
        )}
      </div>
    </Sheet>
  );
}
