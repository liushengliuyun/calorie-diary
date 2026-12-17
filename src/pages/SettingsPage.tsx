import { useEffect, useState } from "react";
import { Info, RotateCcw, Target } from "lucide-react";
import { api, errMsg } from "../api";
import { parseNumber } from "../lib/format";
import { useToast } from "../components/Toast";

const PRESETS = [1500, 1800, 2000, 2200];

export function SettingsPage() {
  const toast = useToast();
  const [goal, setGoal] = useState("");
  const [effective, setEffective] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    api
      .getSetting("daily_goal")
      .then((v) => {
        if (v) {
          setGoal(v);
          const n = parseNumber(v);
          if (n != null) setEffective(n);
        }
      })
      .catch(() => {});
  }, []);

  const saveGoal = async (raw: string) => {
    const n = parseNumber(raw);
    if (n == null || n < 500 || n > 10000) {
      toast("每日目标请填写 500~10000 之间的数字", "error");
      return;
    }
    const rounded = Math.round(n);
    setBusy(true);
    try {
      await api.setSetting("daily_goal", String(rounded));
      setGoal(String(rounded));
      setEffective(rounded);
      toast("每日目标已保存");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    setRestoring(true);
    try {
      const n = await api.restoreBuiltinFoods();
      toast(n > 0 ? `已恢复 ${n} 种内置食材` : "内置食材都在，无需恢复");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">设置</h1>
          <p className="page-sub">目标与数据管理</p>
        </div>
      </header>

      <section className="card setting-card">
        <h2 className="setting-title">
          <Target size={18} /> 每日热量目标
        </h2>
        <p className="setting-note">
          用于「今日」页的进度环和分析页的达标统计。{effective != null && `当前生效：${effective} 大卡/天。`}
        </p>
        <div className="goal-row">
          <input
            className="input input-lg"
            inputMode="numeric"
            value={goal}
            placeholder="1800"
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveGoal(goal);
            }}
          />
          <button className="btn btn-primary" onClick={() => saveGoal(goal)} disabled={busy}>
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
        <div className="chip-row">
          {PRESETS.map((p) => (
            <button
              key={p}
              className={`chip${effective === p ? " active" : ""}`}
              onClick={() => saveGoal(String(p))}
            >
              {p} 大卡
            </button>
          ))}
        </div>
      </section>

      <section className="card setting-card">
        <h2 className="setting-title">
          <RotateCcw size={18} /> 食材库数据
        </h2>
        <p className="setting-note">
          恢复被删除或隐藏的内置食材，自建食材和已有记录不受影响。删除已被记录过的食材时，历史记录会继续保留，只是不再出现在食材库中。
        </p>
        <button className="btn btn-soft" onClick={restore} disabled={restoring}>
          <RotateCcw size={16} /> {restoring ? "恢复中…" : "恢复内置食材"}
        </button>
      </section>

      <section className="card setting-card">
        <h2 className="setting-title">
          <Info size={18} /> 关于与说明
        </h2>
        <ul className="info-list">
          <li>所有数据仅保存在本机，不需要联网，也不会上传。</li>
          <li>热量单位默认为大卡（kcal），食材热量按每 100 克可食部记录。</li>
          <li>
            内置食材的热量为常见参考值（参考《中国食物成分表》及 USDA），仅供日常估算；可在食材库中随时修改，或添加自己的食材和标签。
          </li>
        </ul>
        <div className="version-line">热量日记 v1.0.0</div>
      </section>
    </div>
  );
}
