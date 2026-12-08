import T from "../i18n/T";
import { useEffect, useState } from "react";
import { useApi, useApiList } from "../api";
import BarChart from "../Components/BarChart";
import { downloadTable } from "../utils/csv";
import { PERIODS, periodRange } from "../utils/periods";
import "./Ops.css";

const PAGE = 25;
const number = (v) => Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const isNumber = (c) => c.type !== "text";

function useFetch(path) {
  const { request } = useApi();
  const [state, setState] = useState({ path: "", data: null, error: "" });
  useEffect(() => {
    let active = true;
    request(path)
      .then((data) => { if (active) setState({ path, data, error: "" }); })
      .catch((error) => { if (active) setState({ path, data: null, error: error.message }); });
    return () => { active = false; };
  }, [request, path]);
  return state.path === path ? state : { data: null, error: "" };
}

function Charts({ range }) {
  const q = `from=${range.from}&to=${range.to}`;
  const series = useFetch(`reports/series?${q}`);
  const vendors = useFetch(`reports/run/vendor-summary?${q}`);
  const products = useFetch(`reports/run/product-sales?${q}`);
  const money = useFetch(`reports/finance?${q}`);
  const days = series.data?.days || [];
  const daily = (key) => days.map((d) => ({ label: d.date.slice(5), value: Number(d[key]) }));
  const top = (rows, name, value) => (rows || [])
    .map((r) => ({ label: r[name], value: Number(r[value]) }))
    .sort((a, b) => b.value - a.value).slice(0, 8);
  return (
    <>
      {series.error && <p className="ops-notice error">{series.error}</p>}
      <div className="chart-grid">
        <BarChart title="Milk purchased" unit="L" data={daily("milk")} />
        <BarChart title="Sales" unit="₹" data={daily("sales")} />
        <BarChart title="Money received" unit="₹" data={daily("received")} />
        <BarChart title="Expenses" unit="₹" data={daily("expenses")} />
        <BarChart horizontal title="Top vendors by value" unit="₹" data={top(vendors.data?.rows, "vendor", "value")} />
        <BarChart horizontal title="Top products by sales" unit="₹" data={top(products.data?.rows, "name", "value")} />
        <BarChart horizontal title="Expense mix" unit="₹" data={top(money.data?.expense_by_category, "category", "amount")} />
      </div>
    </>
  );
}

function ReportTable({ report, range }) {
  const { data, error } = useFetch(`reports/run/${report.key}?from=${range.from}&to=${range.to}`);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState({ key: "", down: false });
  const [page, setPage] = useState(0);
  if (error) return <p className="ops-notice error">{error}</p>;
  if (!data) return <p className="ops-empty" role="status"><T>Loading…</T></p>;

  const needle = search.toLowerCase();
  let rows = data.rows.filter((r) => !needle || data.columns.some((c) => String(r[c.key] ?? "").toLowerCase().includes(needle)));
  const column = data.columns.find((c) => c.key === sort.key);
  if (column) {
    rows = [...rows].sort((a, b) => (isNumber(column)
      ? Number(a[sort.key]) - Number(b[sort.key])
      : String(a[sort.key]).localeCompare(String(b[sort.key]))) * (sort.down ? -1 : 1));
  }
  const pages = Math.max(Math.ceil(rows.length / PAGE), 1);
  const current = Math.min(page, pages - 1);
  const cell = (row, c) => (isNumber(c) ? number(row[c.key]) : row[c.key] || "—");
  // Totals shown on screen always match the rows that are listed.
  const total = (c) => number(rows.reduce((s, r) => s + Number(r[c.key]), 0));
  const hasTotals = Object.keys(data.totals).length > 0;

  // Export every matching row, not only the page on screen.
  const exportAll = () => {
    const table = document.createElement("table");
    const add = (values) => { const tr = table.insertRow(); values.forEach((v) => { tr.insertCell().textContent = v; }); };
    add(data.columns.map((c) => c.label));
    rows.forEach((r) => add(data.columns.map((c) => String(r[c.key] ?? ""))));
    downloadTable(table, `${report.key}-${range.from}-to-${range.to}`);
  };

  return (
    <section className="ops-panel">
      <h2>{report.name}</h2>
      <p className="ops-hint">{range.from} <T>to</T> {range.to} · {rows.length} <T>row(s)</T></p>
      <div className="ops-toolbar no-print">
        <label><T>Search</T><input value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} /></label>
        <button className="ops-btn" type="button" onClick={exportAll}><T>Export CSV (Excel)</T></button>
        <button className="ops-btn" type="button" onClick={() => window.print()}><T>Print / save PDF</T></button>
      </div>
      {rows.length === 0 ? <p className="ops-empty"><T>Nothing in these dates.</T></p> : (
        <table className="ops-table">
          <thead><tr>{data.columns.map((c) => (
            <th key={c.key} className={isNumber(c) ? "num" : ""} aria-sort={sort.key === c.key ? (sort.down ? "descending" : "ascending") : "none"}>
              <button type="button" className="ops-sort" onClick={() => setSort({ key: c.key, down: sort.key === c.key && !sort.down })}>
                {c.label}{sort.key === c.key ? (sort.down ? " ↓" : " ↑") : ""}
              </button>
            </th>
          ))}</tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i} className={i < current * PAGE || i >= (current + 1) * PAGE ? "ops-offpage" : ""}>
              {data.columns.map((c) => <td key={c.key} className={isNumber(c) ? "num" : ""}>{cell(r, c)}</td>)}
            </tr>
          ))}</tbody>
          {hasTotals && (
            <tfoot><tr>{data.columns.map((c, i) => (
              <td key={c.key} className={isNumber(c) ? "num" : ""}>{c.key in data.totals ? total(c) : i === 0 ? "Total" : ""}</td>
            ))}</tr></tfoot>
          )}
        </table>
      )}
      {pages > 1 && (
        <div className="ops-actions no-print">
          <button className="ops-btn" type="button" disabled={current === 0} onClick={() => setPage(current - 1)}><T>Previous</T></button>
          <span><T>Page</T> {current + 1} <T>of</T> {pages}</span>
          <button className="ops-btn" type="button" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><T>Next</T></button>
        </div>
      )}
    </section>
  );
}

export default function Reports() {
  const { data: reports } = useApiList("reports/list");
  const [selected, setSelected] = useState("charts");
  const [period, setPeriod] = useState("month");
  const [range, setRange] = useState(() => periodRange("month"));
  const report = reports.find((r) => r.key === selected);
  const groups = [...new Set(reports.map((r) => r.group))];

  const choosePeriod = (key) => {
    setPeriod(key);
    if (key !== "custom") setRange(periodRange(key));
  };
  const setDate = (key) => (e) => {
    if (e.target.value) { setPeriod("custom"); setRange({ ...range, [key]: e.target.value }); }
  };

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow"><T>REPORTS</T></p>
          <h1><T>Dashboard & reports</T></h1>
          <p><T>Charts and tables built from saved records.</T></p>
        </div>
      </header>
      <section className="ops-panel no-print">
        <div className="ops-toolbar">
          <label><T>Report</T><select value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="charts">Charts</option>
            {groups.map((g) => (
              <optgroup key={g} label={g}>{reports.filter((r) => r.group === g).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</optgroup>
            ))}
          </select></label>
          <label><T>Period</T><select value={period} onChange={(e) => choosePeriod(e.target.value)}>
            {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></label>
          <label><T>From</T><input type="date" value={range.from} onChange={setDate("from")} /></label>
          <label><T>To</T><input type="date" value={range.to} onChange={setDate("to")} /></label>
        </div>
      </section>
      {report ? <ReportTable key={report.key} report={report} range={range} /> : <Charts range={range} />}
    </main>
  );
}
