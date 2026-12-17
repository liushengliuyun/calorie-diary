import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Table2 } from "lucide-react";
import { api, errMsg, type AnalysisResult, type TrendBucket } from "../api";
import {
  addDaysISO,
  addMonths,
  fromISO,
  monthDayCN,
  monthRange,
  pad2,
  rangeLabel,
  todayISO,
  weekRange,
  yearRange,
} from "../lib/date";
import { fmtInt, fmtPercent } from "../lib/format";
import { TrendChart } from "../components/TrendChart";
import { BreakdownList } from "../components/BreakdownList";
import { useToast } from "../components/Toast";

type Period = "week" | "month" | "year";

const PERIODS: { key: Period; label: string }[] = [
  { key: "week", label: "周" },
  { key: "month", label: "月" },
  { key: "year", label: "年" },
];

export function AnalysisPage() {
  const toast = useToast();
  const today = todayISO();
  const [period, setPeriod] = useState<Period>("month");
  const [anchor, setAnchor] = useState(today);
  const [data, setData] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [showTable, setShowTable] = useState(false);
  const reqRef = useRef(0);

  const range = useMemo(() => {
    if (period === "week") return { ...weekRange(anchor), granularity: "day" as const };
    const d = fromISO(anchor);
    if (period === "month") {
      return { ...monthRange(d.getFullYear(), d.getMonth() + 1), granularity: "day" as const };
    }
    return { ...yearRange(d.getFullYear()), granularity: "month" as const };
  }, [period, anchor]);

  const label = useMemo(() => {
    if (period === "week") return rangeLabel(range.from, range.to);
    const d = fromISO(anchor);
    return period === "month" ? `${d.getFullYear()}年${d.getMonth() + 1}月` : `${d.getFullYear()}年`;
  }, [period, anchor, range.from, range.to]);

  const canNext = range.to < today;

  useEffect(() => {
    const id = ++reqRef.current;
    setLoading(true);
    api
      .analyze(range.from, range.to, range.granularity)
      .then((res) => {
        if (id === reqRef.current) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (id === reqRef.current) {
          setLoading(false);
          toast(errMsg(e), "error");
        }
      });
  }, [range.from, range.to, range.granularity, toast]);

  useEffect(() => {
    setShowTable(false);
  }, [period, anchor]);

  const switchPeriod = (p: Period) => {
    setPeriod(p);
    setAnchor(today);
  };

  const shift = (dir: -1 | 1) => {
    const d = fromISO(anchor);
    if (period === "week") {
      setAnchor(addDaysISO(anchor, 7 * dir));
    } else if (period === "month") {
      const t = addMonths(d.getFullYear(), d.getMonth() + 1, dir);
      setAnchor(`${t.year}-${pad2(t.month)}-01`);
    } else {
      setAnchor(`${d.getFullYear() + dir}-01-01`);
    }
  };

  const hasData = !!data && data.entries_count > 0;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">分析</h1>
          <p className="page-sub">按周、月、年查看摄入趋势与构成</p>
        </div>
      </header>

      <div className="segmented" role="tablist" aria-label="统计周期">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            role="tab"
            aria-selected={period === p.key}
            className={period === p.key ? "active" : ""}
            onClick={() => switchPeriod(p.key)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="period-nav">
        <button className="icon-btn" aria-label="上一周期" onClick={() => shift(-1)}>
          <ChevronLeft size={20} />
        </button>
        <span className="period-label">{label}</span>
        <button
          className="icon-btn"
          aria-label="下一周期"
          disabled={!canNext}
          onClick={() => shift(1)}
        >
          <ChevronRight size={20} />
        </button>
      </div>

      {!data && loading && <div className="empty-inline">加载中…</div>}

      {data && (
        <>
          <div className={`card hero-card${loading ? " dim" : ""}`}>
            <span className="eyebrow">总摄入</span>
            <div className="hero-value">
              {fmtInt(data.total_kcal)}
              <span> 大卡</span>
            </div>
            <div className="hero-sub">
              {data.goal
                ? `每日目标 ${fmtInt(data.goal)} 大卡 · 记录日均 ${fmtInt(data.avg_per_logged_day)} 大卡`
                : `记录日均 ${fmtInt(data.avg_per_logged_day)} 大卡`}
            </div>
            <div className="stat-grid">
              <div className="stat">
                <span className="stat-label">记录日均</span>
                <span className="stat-value">
                  {fmtInt(data.avg_per_logged_day)}
                  <small> 大卡</small>
                </span>
                <span className="stat-sub">按全部天数平均 {fmtInt(data.avg_per_calendar_day)}</span>
              </div>
              <div className="stat">
                <span className="stat-label">记录天数</span>
                <span className="stat-value">
                  {data.days_logged}
                  <small> / {data.days_in_range} 天</small>
                </span>
                <span className="stat-sub">共 {data.entries_count} 条记录</span>
              </div>
              <div className="stat">
                <span className="stat-label">
                  <CircleCheck size={14} className="ic-good" /> 达标天数
                </span>
                <span className="stat-value">
                  {data.days_within_goal}
                  <small> 天</small>
                </span>
                <span className="stat-sub">当日未超目标</span>
              </div>
              <div className="stat">
                <span className="stat-label">
                  <CircleAlert size={14} className="ic-bad" /> 超标天数
                </span>
                <span className="stat-value">
                  {data.days_over_goal}
                  <small> 天</small>
                </span>
                <span className="stat-sub">当日超出目标</span>
              </div>
            </div>
          </div>

          {!hasData ? (
            <div className="card empty-card">
              <p className="empty-title">这个时间段还没有饮食记录</p>
              <p className="empty-sub">先在「今日」页记录吃过的食物，这里就会出现趋势和分类统计。</p>
            </div>
          ) : (
            <>
              <div className="card chart-card">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">
                      {data.granularity === "month" ? "每月摄入" : "每日摄入"}
                    </h2>
                    <p className="card-sub">单位：大卡</p>
                  </div>
                  <button
                    className={`pill-btn sm${showTable ? " active" : ""}`}
                    onClick={() => setShowTable((v) => !v)}
                  >
                    <Table2 size={15} /> {showTable ? "图表" : "明细"}
                  </button>
                </div>
                {showTable ? (
                  <TrendTable buckets={data.trend} granularity={data.granularity} />
                ) : (
                  <TrendChart
                    buckets={data.trend}
                    granularity={data.granularity}
                    goal={data.goal}
                  />
                )}
              </div>

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">分类构成</h2>
                    <p className="card-sub">按食材分类统计摄入热量与占比</p>
                  </div>
                </div>
                <BreakdownList rows={data.by_category} tone="accent" foldAfter={8} />
              </div>

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">标签构成</h2>
                    <p className="card-sub">按食材标签统计摄入热量与占比</p>
                  </div>
                </div>
                <BreakdownList rows={data.by_tag} tone="blue" foldAfter={10} />
                <p className="hint">一道食物可以带多个标签，各项占比之和可能超过 100%。</p>
              </div>

              <div className="card">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">食材排行</h2>
                    <p className="card-sub">摄入热量最高的食材（前 10）</p>
                  </div>
                </div>
                <div className="rank-list">
                  {data.top_foods.slice(0, 10).map((f, i) => (
                    <div className="rank-row" key={f.name}>
                      <span className={`rank-no${i < 3 ? " top" : ""}`}>{i + 1}</span>
                      <span className="rank-main">
                        <span className="rank-name">{f.name}</span>
                        <span className="rank-meta">
                          {f.count} 次 · 共 {fmtInt(f.grams)} 克 · {fmtPercent(f.percent)}
                        </span>
                      </span>
                      <span className="rank-kcal">
                        {fmtInt(f.kcal)}
                        <small> 大卡</small>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function TrendTable({
  buckets,
  granularity,
}: {
  buckets: TrendBucket[];
  granularity: "day" | "month";
}) {
  const rows = buckets.filter((b) => b.entries > 0 || b.kcal > 0);
  if (rows.length === 0) return <div className="empty-inline">暂无记录</div>;
  return (
    <div className="trend-table-wrap">
      <table className="trend-table">
        <thead>
          <tr>
            <th>{granularity === "month" ? "月份" : "日期"}</th>
            <th className="num">热量（大卡）</th>
            <th className="num">条数</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.key}>
              <td>
                {granularity === "month"
                  ? `${b.key.slice(0, 4)}年${Number(b.key.slice(5))}月`
                  : monthDayCN(b.key)}
              </td>
              <td className="num">{fmtInt(b.kcal)}</td>
              <td className="num">{b.entries}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
