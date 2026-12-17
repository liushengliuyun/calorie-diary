import type { BreakdownRow } from "../api";
import { fmtInt, fmtPercent } from "../lib/format";

type Props = {
  rows: BreakdownRow[];
  tone?: "accent" | "blue";
  foldAfter?: number;
  emptyText?: string;
};

/** Ranked horizontal bars; rows beyond `foldAfter` are folded into 其他. */
export function BreakdownList({
  rows,
  tone = "accent",
  foldAfter = 8,
  emptyText = "暂无数据",
}: Props) {
  if (rows.length === 0) return <div className="empty-inline">{emptyText}</div>;

  let display = rows;
  if (rows.length > foldAfter + 1) {
    const rest = rows.slice(foldAfter);
    const other: BreakdownRow = {
      name: "其他",
      kcal: rest.reduce((s, r) => s + r.kcal, 0),
      grams: rest.reduce((s, r) => s + r.grams, 0),
      count: rest.reduce((s, r) => s + r.count, 0),
      percent: rest.reduce((s, r) => s + r.percent, 0),
    };
    display = [...rows.slice(0, foldAfter), other];
  }

  return (
    <div className="breakdown">
      {display.map((r, i) => {
        const untagged = r.name === "未打标签";
        const w = Math.max(0, Math.min(100, r.percent));
        return (
          <div className="bd-row" key={`${r.name}-${i}`}>
            <div className="bd-top">
              <span className="bd-name">{r.name}</span>
              <span className="bd-val">
                {fmtInt(r.kcal)} 大卡 <em>{fmtPercent(r.percent)}</em>
              </span>
            </div>
            <div className="bd-track">
              {w > 0 && (
                <div
                  className={`bd-fill tone-${tone}${untagged ? " muted" : ""}`}
                  style={{ width: `${w}%` }}
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
