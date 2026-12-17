import { useEffect, useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { api, errMsg, type Category } from "../api";
import { Sheet } from "./Sheet";

type Props = {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
};

export function CategoryManagerSheet({ open, onClose, onChanged }: Props) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => api.listCategories().then(setCategories).catch((e) => setError(errMsg(e)));

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNewName("");
    setEditingId(null);
    setDeletingId(null);
    reload();
  }, [open]);

  const changed = () => {
    reload();
    onChanged();
  };

  const add = async () => {
    setError(null);
    const n = newName.trim();
    if (!n) return;
    setBusy(true);
    try {
      await api.addCategory(n);
      setNewName("");
      changed();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const rename = async (id: number) => {
    setError(null);
    setBusy(true);
    try {
      await api.renameCategory(id, editName.trim());
      setEditingId(null);
      changed();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    setError(null);
    setBusy(true);
    try {
      await api.deleteCategory(id);
      setDeletingId(null);
      changed();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} title="管理分类" onClose={onClose}>
      <div className="cat-manager">
        <div className="tag-input-row">
          <input
            className="input"
            value={newName}
            maxLength={20}
            placeholder="新分类名称，如 我的轻食"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
          <button className="btn btn-primary" onClick={add} disabled={busy || !newName.trim()}>
            <Plus size={16} /> 添加
          </button>
        </div>
        {error && <div className="form-error">{error}</div>}

        <div className="cat-list">
          {categories.map((c) => (
            <div className="cat-row" key={c.id}>
              {editingId === c.id ? (
                <>
                  <input
                    className="input"
                    value={editName}
                    maxLength={20}
                    autoFocus
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        rename(c.id);
                      }
                    }}
                  />
                  <button
                    className="icon-btn accent"
                    aria-label="保存名称"
                    disabled={busy}
                    onClick={() => rename(c.id)}
                  >
                    <Check size={18} />
                  </button>
                  <button className="icon-btn" aria-label="取消" onClick={() => setEditingId(null)}>
                    <X size={18} />
                  </button>
                </>
              ) : deletingId === c.id ? (
                <>
                  <span className="cat-name">
                    {c.food_count > 0 ? `${c.name}（${c.food_count} 种食材将变为未分类）` : `删除「${c.name}」？`}
                  </span>
                  <button
                    className="btn btn-danger btn-sm"
                    disabled={busy}
                    onClick={() => remove(c.id)}
                  >
                    确认删除
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setDeletingId(null)}>
                    取消
                  </button>
                </>
              ) : (
                <>
                  <span className="cat-name">{c.name}</span>
                  <span className="cat-count">{c.food_count}</span>
                  <button
                    className="icon-btn"
                    aria-label={`重命名分类 ${c.name}`}
                    onClick={() => {
                      setEditingId(c.id);
                      setEditName(c.name);
                    }}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label={`删除分类 ${c.name}`}
                    onClick={() => setDeletingId(c.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
        <p className="hint">删除分类不会删除食材，它们会被移到「未分类」。</p>
      </div>
    </Sheet>
  );
}
