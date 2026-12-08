import T from "../i18n/T";
import { useState } from "react";
import "./BarChart.css";

const short = (n) => new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const full = (n) => Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });

// One series, one colour; the title names it. The exact numbers are also in the report tables.
export default function BarChart({ title, data, unit = "", horizontal = false }) {
  const [active, setActive] = useState(null);
  const max = Math.max(...data.map((d) => d.value), 0);
  const total = data.reduce((s, d) => s + d.value, 0);
  const format = (v) => (unit === "₹" ? `₹${full(v)}` : `${full(v)} ${unit}`.trim());
  const hover = (d) => ({
    onMouseEnter: () => setActive(d), onMouseLeave: () => setActive(null),
    onFocus: () => setActive(d), onBlur: () => setActive(null),
    tabIndex: 0, "aria-label": `${d.label}: ${format(d.value)}`,
  });

  return (
    <figure className="chart">
      <figcaption>
        <b>{title}</b>
        <span>{active ? `${active.label}: ${format(active.value)}` : `Total ${format(total)}`}</span>
      </figcaption>
      {max <= 0 ? <p className="ops-empty"><T>No data in these dates.</T></p> : horizontal ? (
        <ul className="chart-rows">
          {data.map((d) => (
            <li key={d.label} {...hover(d)}>
              <span className="chart-name" title={d.label}>{d.label}</span>
              <span className="chart-track"><i style={{ width: `${Math.max((d.value / max) * 100, 0)}%` }} /></span>
              <span className="chart-value">{short(d.value)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div className="chart-columns">
            <span className="chart-max">{short(max)}</span>
            {data.map((d) => (
              <span key={d.label} className="chart-column" {...hover(d)}>
                <i style={{ height: `${Math.max((d.value / max) * 100, 0)}%` }} />
              </span>
            ))}
          </div>
          <div className="chart-axis"><span>{data[0]?.label}</span><span>{data[data.length - 1]?.label}</span></div>
        </>
      )}
    </figure>
  );
}
