import { useState } from "react";
import { ChartColumn, Salad, Settings, Utensils, type LucideIcon } from "lucide-react";
import { ToastProvider } from "./components/Toast";
import { TodayPage } from "./pages/TodayPage";
import { FoodsPage } from "./pages/FoodsPage";
import { AnalysisPage } from "./pages/AnalysisPage";
import { SettingsPage } from "./pages/SettingsPage";

type Tab = "today" | "foods" | "analysis" | "settings";

const TABS: { key: Tab; label: string; Icon: LucideIcon }[] = [
  { key: "today", label: "今日", Icon: Utensils },
  { key: "foods", label: "食材库", Icon: Salad },
  { key: "analysis", label: "分析", Icon: ChartColumn },
  { key: "settings", label: "设置", Icon: Settings },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("today");

  return (
    <ToastProvider>
      <div className="app">
        <main className="main" key={tab}>
          {tab === "today" && <TodayPage />}
          {tab === "foods" && <FoodsPage />}
          {tab === "analysis" && <AnalysisPage />}
          {tab === "settings" && <SettingsPage />}
        </main>
        <nav className="tabbar" aria-label="主导航">
          {TABS.map(({ key, label, Icon }) => (
            <button
              key={key}
              className={`tab${tab === key ? " active" : ""}`}
              aria-current={tab === key ? "page" : undefined}
              onClick={() => setTab(key)}
            >
              <Icon size={22} strokeWidth={tab === key ? 2.4 : 2} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>
    </ToastProvider>
  );
}
