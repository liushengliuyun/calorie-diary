import { useCallback, useEffect, useRef, useState } from "react";
import { FolderOpen, Plus, Search, X } from "lucide-react";
import { api, errMsg, type Category, type Food, type TagCount } from "../api";
import { fmtInt, fmtNum } from "../lib/format";
import { FoodEditorSheet } from "../components/FoodEditorSheet";
import { CategoryManagerSheet } from "../components/CategoryManagerSheet";
import { useToast } from "../components/Toast";

function macrosLine(f: Food): string {
  const parts: string[] = [];
  if (f.protein != null) parts.push(`蛋白 ${fmtNum(f.protein)}g`);
  if (f.fat != null) parts.push(`脂肪 ${fmtNum(f.fat)}g`);
  if (f.carbs != null) parts.push(`碳水 ${fmtNum(f.carbs)}g`);
  return parts.join(" · ");
}

export function FoodsPage() {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [foods, setFoods] = useState<Food[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState<{ food: Food | null; initialName?: string } | null>(null);
  const [catMgrOpen, setCatMgrOpen] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query), 180);
    return () => window.clearTimeout(t);
  }, [query]);

  const fetchMeta = useCallback(() => {
    api
      .listCategories()
      .then((list) => {
        setCategories(list);
        setCategoryId((cur) => (cur != null && !list.some((c) => c.id === cur) ? null : cur));
      })
      .catch((e) => toast(errMsg(e), "error"));
    api
      .listTags()
      .then((list) => {
        setTags(list);
        setTag((cur) => (cur != null && !list.some((t) => t.tag === cur) ? null : cur));
      })
      .catch((e) => toast(errMsg(e), "error"));
  }, [toast]);

  const fetchFoods = useCallback(() => {
    const id = ++reqId.current;
    setLoading(true);
    api
      .listFoods({ query: debouncedQuery, categoryId, tag })
      .then((list) => {
        if (id === reqId.current) {
          setFoods(list);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (id === reqId.current) {
          setLoading(false);
          toast(errMsg(e), "error");
        }
      });
  }, [debouncedQuery, categoryId, tag, toast]);

  useEffect(() => {
    fetchMeta();
  }, [fetchMeta]);

  useEffect(() => {
    fetchFoods();
  }, [fetchFoods]);

  const hasFilter = query.trim() !== "" || categoryId !== null || tag !== null;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">食材库</h1>
          <p className="page-sub">
            {loading ? "加载中…" : hasFilter ? `筛选出 ${foods.length} 种食材` : `共 ${foods.length} 种食材`}
          </p>
        </div>
        <div className="head-actions">
          <button className="pill-btn" onClick={() => setCatMgrOpen(true)}>
            <FolderOpen size={16} /> 分类
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => setEditor({ food: null })}>
            <Plus size={16} /> 新建
          </button>
        </div>
      </header>

      <div className="search-box">
        <Search size={18} className="search-icon" />
        <input
          className="search-input"
          value={query}
          placeholder="搜索名称或标签，如 鸡蛋 / 高蛋白"
          onChange={(e) => setQuery(e.target.value)}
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
          全部分类
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            className={`chip${categoryId === c.id ? " active" : ""}`}
            onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}
          >
            {c.name}
          </button>
        ))}
      </div>

      <div className="chip-row tags-row">
        <button className={`chip chip-tag${tag === null ? " active" : ""}`} onClick={() => setTag(null)}>
          全部标签
        </button>
        {tags.map((t) => (
          <button
            key={t.tag}
            className={`chip chip-tag${tag === t.tag ? " active" : ""}`}
            onClick={() => setTag(tag === t.tag ? null : t.tag)}
          >
            #{t.tag}
          </button>
        ))}
      </div>

      <div className="food-list">
        {loading && foods.length === 0 && <div className="empty-inline">加载中…</div>}
        {!loading && foods.length === 0 && (
          <div className="card empty-card">
            <p className="empty-title">没有符合条件的食材</p>
            <p className="empty-sub">换个关键词，或者新建一个自己的食材。</p>
            <button
              className="btn btn-soft"
              onClick={() => setEditor({ food: null, initialName: query.trim() })}
            >
              <Plus size={16} /> 新建食材
            </button>
          </div>
        )}
        {foods.map((f) => {
          const macros = macrosLine(f);
          return (
            <button
              className="food-row card"
              key={f.id}
              onClick={() => setEditor({ food: f })}
            >
              <span className="food-main">
                <span className="food-name">
                  {f.name}
                  {!f.builtin && <span className="badge">自建</span>}
                </span>
                <span className="food-meta">
                  {f.category_name ?? "未分类"}
                  {macros ? ` · ${macros}` : ""}
                </span>
                {f.tags.length > 0 && (
                  <span className="food-tags">
                    {f.tags.slice(0, 4).map((t) => (
                      <span className="tag" key={t}>
                        {t}
                      </span>
                    ))}
                    {f.tags.length > 4 && <span className="tag more">+{f.tags.length - 4}</span>}
                  </span>
                )}
              </span>
              <span className="food-kcal">
                <b>{fmtInt(f.kcal)}</b>
                <small>大卡/100克</small>
              </span>
            </button>
          );
        })}
      </div>

      {editor && (
        <FoodEditorSheet
          open
          food={editor.food}
          initialName={editor.initialName}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            toast(editor.food ? "食材已更新" : "食材已添加");
            fetchFoods();
            fetchMeta();
          }}
          onDeleted={() => {
            setEditor(null);
            toast("食材已删除");
            fetchFoods();
            fetchMeta();
          }}
        />
      )}

      <CategoryManagerSheet
        open={catMgrOpen}
        onClose={() => setCatMgrOpen(false)}
        onChanged={() => {
          fetchMeta();
          fetchFoods();
        }}
      />
    </div>
  );
}
