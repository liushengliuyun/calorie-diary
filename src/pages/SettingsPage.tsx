import { useEffect, useState } from "react";
import { Camera, Info, RotateCcw, Save, Target } from "lucide-react";
import { api, errMsg } from "../api";
import { parseNumber } from "../lib/format";
import { useToast } from "../components/Toast";

const PRESETS = [1500, 1800, 2000, 2200];

const AI_BASE_DEFAULT = "https://open.bigmodel.cn/api/paas/v4";
const AI_MODEL_DEFAULT = "glm-4v-flash";
const AI_PRESETS = [
  { key: "zhipu-4v", label: "智谱 GLM-4V-Flash（免费·稳定）", base: AI_BASE_DEFAULT, model: "glm-4v-flash" },
  { key: "zhipu-46v", label: "智谱 GLM-4.6V-Flash（免费·更准）", base: AI_BASE_DEFAULT, model: "glm-4.6v-flash" },
  {
    key: "dashscope",
    label: "阿里云百炼 Qwen-VL",
    base: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-vl-plus",
  },
];

export function SettingsPage() {
  const toast = useToast();
  const [goal, setGoal] = useState("");
  const [effective, setEffective] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [aiBase, setAiBase] = useState(AI_BASE_DEFAULT);
  const [aiModel, setAiModel] = useState(AI_MODEL_DEFAULT);
  const [aiKey, setAiKey] = useState("");
  const [aiShowKey, setAiShowKey] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);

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
    api
      .getSetting("ai_base_url")
      .then((v) => {
        if (v && v.trim()) setAiBase(v.trim());
      })
      .catch(() => {});
    api
      .getSetting("ai_model")
      .then((v) => {
        if (v && v.trim()) setAiModel(v.trim());
      })
      .catch(() => {});
    api
      .getSetting("ai_api_key")
      .then((v) => {
        if (v) setAiKey(v);
      })
      .catch(() => {});
  }, []);

  const saveAi = async () => {
    const base = aiBase.trim();
    const model = aiModel.trim();
    if (!/^https?:\/\/.+/.test(base)) {
      toast("接口地址需以 http:// 或 https:// 开头", "error");
      return;
    }
    if (!model) {
      toast("请填写模型名称", "error");
      return;
    }
    setAiSaving(true);
    try {
      await api.setSetting("ai_base_url", base);
      await api.setSetting("ai_model", model);
      await api.setSetting("ai_api_key", aiKey.trim());
      setAiBase(base);
      setAiModel(model);
      setAiKey(aiKey.trim());
      toast("拍照识别设置已保存");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setAiSaving(false);
    }
  };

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
          <Camera size={18} /> 拍照识别（AI）
        </h2>
        <p className="setting-note">
          在「今日」页拍照或选图后，照片会发送到下面配置的识别服务来估算食物与热量。API Key 仅保存在本机。
        </p>
        <div className="chip-row">
          {AI_PRESETS.map((p) => (
            <button
              key={p.key}
              className={`chip${aiBase.trim() === p.base && aiModel.trim() === p.model ? " active" : ""}`}
              onClick={() => {
                setAiBase(p.base);
                setAiModel(p.model);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="field">
          <span className="field-label">
            接口地址 <small>Base URL，OpenAI 兼容格式</small>
          </span>
          <input
            className="input"
            value={aiBase}
            placeholder={AI_BASE_DEFAULT}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => setAiBase(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">模型</span>
          <input
            className="input"
            value={aiModel}
            placeholder={AI_MODEL_DEFAULT}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => setAiModel(e.target.value)}
          />
        </label>
        <div className="field">
          <span className="field-label">
            API Key <small>仅保存在本机</small>
          </span>
          <div className="tag-input-row">
            <input
              className="input"
              type={aiShowKey ? "text" : "password"}
              value={aiKey}
              placeholder="粘贴你的 API Key"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setAiKey(e.target.value)}
            />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAiShowKey((v) => !v)}>
              {aiShowKey ? "隐藏" : "显示"}
            </button>
          </div>
        </div>
        <button className="btn btn-primary" onClick={saveAi} disabled={aiSaving}>
          <Save size={16} /> {aiSaving ? "保存中…" : "保存识别设置"}
        </button>
        <p className="hint">
          当前：{aiKey.trim() ? "已填写 API Key" : "未填写 API Key（拍照识别不可用）"} · 模型{" "}
          {aiModel.trim() || AI_MODEL_DEFAULT}。智谱 GLM-4V-Flash 免费且较稳定（默认）；GLM-4.6V-Flash
          更新更准，但高峰期可能提示访问量过大（会自动重试几次）；也可以换成阿里云百炼（Qwen-VL，有新人免费额度）或其它 OpenAI
          兼容的视觉模型服务。
        </p>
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
        <div className="version-line">热量日记 v1.1.1</div>
      </section>
    </div>
  );
}
