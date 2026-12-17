import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { TrendBucket } from "../api";
import { weekdayCN, monthDayCN } from "../lib/date";
import { fmtInt } from "../lib/format";

type Props = {
  buckets: TrendBucket[];
  granularity: "day" | "month";
  goal: number | null;
};

const H = 200;
const PAD = { top: 16, right: 10, bottom: 24, left: 38 };

function niceStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const s = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return s * mag;
}

function barPath(x: number, top: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  const bottom = top + h;
  return `M${x},${bottom} L${x},${top + rr} Q${x},${top} ${x + rr},${top} L${x + w - rr},${top} Q${x + w},${top} ${x + w},${top + rr} L${x + w},${bottom} Z`;
}

function bucketLabel(key: string, granularity: "day" | "month", weekMode: boolean) {
  if (granularity === "month") return `${key.slice(0, 4)}年${Number(key.slice(5))}月`;
  if (weekMode) return `${monthDayCN(key)} ${weekdayCN(key)}`;
  return monthDayCN(key);
}

export function TrendChart({ buckets, granularity, goal }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setActive(null);
  }, [buckets]);

  const n = buckets.length;
  const plotW = Math.max(40, width - PAD.left - PAD.right);
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, n);
  const barW = Math.max(2, Math.min(20, band * 0.62));
  const weekMode = granularity === "day" && n <= 7;

  const { yMax, ticks } = useMemo(() => {
    const maxVal = Math.max(
      ...buckets.map((b) => b.kcal),
      goal ?? 0,
      100,
    );
    const step = niceStep(maxVal / 3);
    const yMax = Math.max(step, Math.ceil(maxVal / step - 1e-9) * step);
    const count = Math.round(yMax / step);
    const ticks = Array.from({ length: count + 1 }, (_, i) => i * step);
    return { yMax, ticks, step };
  }, [buckets, goal]);

  const y = (v: number) => PAD.top + plotH * (1 - v / yMax);

  const xLabelIdx = useMemo(() => {
    if (granularity === "month") {
      if (band < 21) return buckets.map((_, i) => i).filter((i) => i % 2 === 0);
      return buckets.map((_, i) => i);
    }
    if (n <= 7) return buckets.map((_, i) => i);
    const idx = [0, 6, 13, 20];
    if (n - 1 >= 0 && !idx.includes(n - 1)) idx.push(n - 1);
    return idx.filter((i) => i < n);
  }, [buckets, n, granularity, band]);

  const anyOver = goal != null && buckets.some((b) => b.kcal > goal);
  const activeBucket = active != null ? buckets[active] : null;

  // Tooltip placement in wrapper coordinates.
  let tipStyle: CSSProperties | null = null;
  if (active != null && activeBucket) {
    const cx = PAD.left + band * (active + 0.5);
    const left = Math.min(Math.max(cx, 64), Math.max(64, width - 64));
    const barTop = y(activeBucket.kcal);
    const placeBelow = barTop < 64;
    const top = placeBelow ? barTop + 12 : Math.max(2, barTop - 58);
    tipStyle = { left, top };
  }

  return (
    <div className="chart-wrap" ref={wrapRef}>
      <svg
        width={width}
        height={H}
        viewBox={`0 0 ${width} ${H}`}
        role="img"
        aria-label={granularity === "month" ? "每月摄入热量柱状图" : "每日摄入热量柱状图"}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setActive(null);
        }}
      >
        {/* gridlines + y ticks */}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"}
              strokeWidth={1}
            />
            <text
              x={PAD.left - 6}
              y={y(t) + 3.5}
              textAnchor="end"
              className="chart-tick"
            >
              {fmtInt(t)}
            </text>
          </g>
        ))}

        {/* goal reference line */}
        {goal != null && goal > 0 && goal <= yMax && (
          <g>
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={y(goal)}
              y2={y(goal)}
              stroke="var(--muted)"
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          </g>
        )}

        {/* bars */}
        {buckets.map((b, i) => {
          if (b.kcal <= 0) return null;
          const x = PAD.left + band * i + (band - barW) / 2;
          const barTop = y(b.kcal);
          const h = Math.max(1.5, PAD.top + plotH - barTop);
          const over = goal != null && b.kcal > goal;
          return (
            <path
              key={b.key}
              d={barPath(x, PAD.top + plotH - h, barW, h, 4)}
              fill={over ? "var(--critical)" : "var(--series-1)"}
              opacity={active != null && active !== i ? 0.45 : 1}
            />
          );
        })}

        {/* goal label drawn above the bars, with a surface halo for legibility */}
        {goal != null && goal > 0 && goal <= yMax && (
          <text
            x={PAD.left + plotW - 2}
            y={y(goal) - 5 < PAD.top + 4 ? y(goal) + 12 : y(goal) - 5}
            textAnchor="end"
            className="chart-goal-label"
          >
            目标 {fmtInt(goal)}
          </text>
        )}

        {/* x labels */}
        {xLabelIdx.map((i) => {
          const key = buckets[i]?.key ?? "";
          const text = granularity === "month"
            ? `${Number(key.slice(5))}月`
            : weekMode
              ? weekdayCN(key).slice(1)
              : `${fromDay(key)}日`;
          return (
            <text
              key={key}
              x={PAD.left + band * (i + 0.5)}
              y={H - 6}
              textAnchor="middle"
              className="chart-tick"
            >
              {text}
            </text>
          );
        })}

        {/* hover / tap hit areas */}
        {buckets.map((b, i) => (
          <rect
            key={b.key}
            x={PAD.left + band * i}
            y={PAD.top}
            width={band}
            height={plotH}
            fill="transparent"
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") setActive(i);
            }}
            onPointerDown={() => setActive((cur) => (cur === i ? null : i))}
          />
        ))}
      </svg>

      {active != null && activeBucket && tipStyle && (
        <div className="chart-tooltip" style={tipStyle}>
          <div className="tt-title">{bucketLabel(activeBucket.key, granularity, weekMode)}</div>
          <div className="tt-value">
            {fmtInt(activeBucket.kcal)} 大卡
            <span className="tt-sub">
              {activeBucket.entries > 0 ? ` · ${activeBucket.entries} 条` : " · 无记录"}
            </span>
          </div>
        </div>
      )}

      {anyOver && (
        <div className="chart-legend">
          <span className="legend-item">
            <i className="swatch" style={{ background: "var(--series-1)" }} />
            未超目标
          </span>
          <span className="legend-item">
            <i className="swatch" style={{ background: "var(--critical)" }} />
            超出目标
          </span>
        </div>
      )}
    </div>
  );
}

function fromDay(key: string) {
  return Number(key.slice(8, 10));
}
