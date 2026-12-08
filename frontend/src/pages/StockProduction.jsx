import { useCallback, useEffect, useState } from "react";
import { useApi, useApiList } from "../api";
import Branches from "../Components/Branches";
import { useAuth } from "../context/AuthContext";
import ExportCsv from "../Components/ExportCsv";
import "./Ops.css";

const TABS = [
  { id: "summary", label: "Stock summary" },
  { id: "production", label: "Production batches" },
  { id: "counts", label: "Stock count" },
  { id: "branches", label: "Branches" },
];

const qty = (v) => Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function useNotice() {
  const [notice, setNotice] = useState({ text: "", error: false });
  const show = useCallback((text, error = false) => setNotice({ text, error }), []);
  const view = notice.text ? <p className={`ops-notice${notice.error ? " error" : ""}`} role="status">{notice.text}</p> : null;
  return [show, view];
}

function Summary() {
  const { request } = useApi();
  const now = new Date();
  const [range, setRange] = useState({ from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) });
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [show, notice] = useNotice();

  useEffect(() => {
    let active = true;
    request(`reports/stock-summary?from=${range.from}&to=${range.to}`)
      .then((data) => { if (active) setRows(data.rows); })
      .catch((error) => { if (active) show(error.message, true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request, range, show]);

  const low = rows.filter((r) => r.low);
  const value = rows.reduce((sum, r) => sum + Number(r.value), 0);

  return (
    <>
      {notice}
      <section className="ops-cards">
        <article><span>Products tracked</span><b>{rows.length}</b></article>
        <article><span>Low stock</span><b>{low.length}</b></article>
        <article><span>Stock value</span><b>₹{qty(value)}</b></article>
      </section>
      <section className="ops-panel">
        <div className="ops-toolbar">
          <label>From<input type="date" value={range.from} onChange={(e) => { setLoading(true); setRange({ ...range, from: e.target.value }); }} /></label>
          <label>To<input type="date" value={range.to} onChange={(e) => { setLoading(true); setRange({ ...range, to: e.target.value }); }} /></label>
          <button className="ops-btn" type="button" onClick={() => window.print()}>Print</button>
          <ExportCsv filename={`stock-${range.from}-to-${range.to}`} />
        </div>
        {loading ? <p className="ops-empty" role="status">Loading stock...</p> : rows.length === 0 ? (
          <p className="ops-empty">No tracked products yet.</p>
        ) : (
          <table className="ops-table">
            <thead><tr>
              <th>Product</th><th className="num">Opening</th><th className="num">Bought in</th><th className="num">Produced</th>
              <th className="num">Returned</th><th className="num">Sold</th><th className="num">Used in production</th>
              <th className="num">Wastage</th><th className="num">Adjustment</th><th className="num">Closing</th><th>Status</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.product_id}>
                <td>{r.product} <small>({r.unit})</small></td>
                <td className="num">{qty(r.opening)}</td><td className="num">{qty(r.purchase)}</td>
                <td className="num">{qty(r.production)}</td><td className="num">{qty(r["return"])}</td>
                <td className="num">{qty(r.sale)}</td><td className="num">{qty(r.consumption)}</td>
                <td className="num">{qty(r.wastage)}</td><td className="num">{qty(r.adjustment)}</td>
                <td className="num"><b>{qty(r.closing)}</b></td>
                <td><span className={`ops-pill ${r.low ? "bad" : "good"}`}>{r.low ? "Reorder" : "OK"}</span></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function Production({ products, canEdit }) {
  const { request } = useApi();
  const { data: batches, reload } = useApiList("production-batches");
  const [show, notice] = useNotice();
  const blank = { date: iso(new Date()), input_product: "", input_quantity: "", output_product: "", output_quantity: "", wastage_quantity: "", notes: "" };
  const [form, setForm] = useState(blank);

  const save = async (event) => {
    event.preventDefault();
    try {
      const batch = await request("production-batches", {
        method: "POST",
        body: JSON.stringify({ ...form, wastage_quantity: form.wastage_quantity || 0 }),
      });
      show(`Batch ${batch.batch_no} saved. Yield ${(Number(batch.yield_ratio) * 100).toFixed(1)}%.`);
      setForm(blank);
      reload();
    } catch (error) { show(error.message, true); }
  };

  const yieldPreview = Number(form.input_quantity) > 0 && form.output_quantity
    ? `${((Number(form.output_quantity) / Number(form.input_quantity)) * 100).toFixed(1)}% yield` : "";

  return (
    <>
      {notice}
      {canEdit && (
        <section className="ops-panel">
          <h2>New production batch</h2>
          <p className="ops-hint">Milk used is taken out of stock and the product made is added. Record what actually came out; yield is never assumed.</p>
          <form className="ops-form" onSubmit={save}>
            <label>Date<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
            <label>Milk / input used<select required value={form.input_product} onChange={(e) => setForm({ ...form, input_product: e.target.value })}>
              <option value="">Choose…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            <label>Input quantity<input required type="number" min="0.01" step="0.01" value={form.input_quantity} onChange={(e) => setForm({ ...form, input_quantity: e.target.value })} /></label>
            <label>Product made<select required value={form.output_product} onChange={(e) => setForm({ ...form, output_product: e.target.value })}>
              <option value="">Choose…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            <label>Output quantity<input required type="number" min="0" step="0.01" value={form.output_quantity} onChange={(e) => setForm({ ...form, output_quantity: e.target.value })} /></label>
            <label>Wastage (of output)<input type="number" min="0" step="0.01" value={form.wastage_quantity} onChange={(e) => setForm({ ...form, wastage_quantity: e.target.value })} /></label>
            <label>Notes<input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
            <button className="ops-btn primary" type="submit">Save batch {yieldPreview && `(${yieldPreview})`}</button>
          </form>
        </section>
      )}
      <section className="ops-panel">
        <h2>Batches</h2>
        <ExportCsv filename="production-batches" />
        {batches.length === 0 ? <p className="ops-empty">No production batches yet.</p> : (
          <table className="ops-table">
            <thead><tr><th>Batch</th><th>Date</th><th>Input</th><th>Output</th><th className="num">Wastage</th><th className="num">Yield</th><th>By</th><th>Notes</th></tr></thead>
            <tbody>{batches.map((b) => (
              <tr key={b.id}>
                <td>{b.batch_no}</td><td>{b.date}</td>
                <td>{qty(b.input_quantity)} {b.input_unit} {b.input_product_name}</td>
                <td>{qty(b.output_quantity)} {b.output_unit} {b.output_product_name}</td>
                <td className="num">{qty(b.wastage_quantity)}</td>
                <td className="num">{b.yield_ratio ? `${(Number(b.yield_ratio) * 100).toFixed(1)}%` : "—"}</td>
                <td>{b.operator_name || "—"}</td><td>{b.notes}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function Counts({ products, canApprove }) {
  const { request } = useApi();
  const { data: counts, reload } = useApiList("stock-counts");
  const [show, notice] = useNotice();
  const blank = { product: "", counted_quantity: "", reason: "" };
  const [form, setForm] = useState(blank);

  const save = async (event) => {
    event.preventDefault();
    try {
      const count = await request("stock-counts", { method: "POST", body: JSON.stringify(form) });
      show(Number(count.variance) === 0 ? "Count matches the system." : `Difference of ${qty(count.variance)} ${count.unit} sent for approval.`);
      setForm(blank);
      reload();
    } catch (error) { show(error.message, true); }
  };

  const decide = async (count, verb) => {
    let reason = count.reason;
    if (verb === "approve" && Number(count.variance) !== 0 && !reason) {
      reason = window.prompt("Reason for the difference (leak, spillage, counting error…)");
      if (!reason) return;
    }
    try {
      await request(`stock-counts/${count.id}/${verb}`, { method: "POST", body: JSON.stringify({ reason }) });
      show(verb === "approve" ? "Approved. Stock adjusted." : "Rejected. Stock unchanged.");
      reload();
    } catch (error) { show(error.message, true); }
  };

  return (
    <>
      {notice}
      <section className="ops-panel">
        <h2>Enter physical count</h2>
        <p className="ops-hint">The system quantity is filled in automatically. A difference only changes stock after the owner or manager approves it.</p>
        <form className="ops-form" onSubmit={save}>
          <label>Product<select required value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })}>
            <option value="">Choose…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
          <label>Counted quantity<input required type="number" min="0" step="0.01" value={form.counted_quantity} onChange={(e) => setForm({ ...form, counted_quantity: e.target.value })} /></label>
          <label>Reason for difference<input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
          <button className="ops-btn primary" type="submit">Save count</button>
        </form>
      </section>
      <section className="ops-panel">
        <h2>Counts</h2>
        <ExportCsv filename="stock-counts" />
        {counts.length === 0 ? <p className="ops-empty">No stock counts yet.</p> : (
          <table className="ops-table">
            <thead><tr><th>Date</th><th>Product</th><th className="num">System</th><th className="num">Counted</th><th className="num">Difference</th><th>Reason</th><th>Status</th>{canApprove && <th>Actions</th>}</tr></thead>
            <tbody>{counts.map((c) => (
              <tr key={c.id}>
                <td>{c.date}</td><td>{c.product_name}</td>
                <td className="num">{qty(c.system_quantity)}</td><td className="num">{qty(c.counted_quantity)}</td>
                <td className="num">{qty(c.variance)} {c.unit}</td><td>{c.reason || "—"}</td>
                <td><span className={`ops-pill ${c.status === "approved" ? "good" : c.status === "pending" ? "warn" : "bad"}`}>{c.status}</span></td>
                {canApprove && <td>{c.status === "pending" && <div className="ops-actions">
                  <button className="ops-btn primary" type="button" onClick={() => decide(c, "approve")}>Approve</button>
                  <button className="ops-btn danger" type="button" onClick={() => decide(c, "reject")}>Reject</button>
                </div>}</td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

export default function StockProduction() {
  const { role } = useAuth();
  const [tab, setTab] = useState("summary");
  const { data: products } = useApiList("products");
  const full = role === "owner" || role === "manager";

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow">STOCK & PRODUCTION</p>
          <h1>Stock & production</h1>
          <p>Raw milk comes in from collections, packets go out with deliveries, and batches turn milk into products.</p>
        </div>
      </header>
      <nav className="ops-tabs" aria-label="Stock sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)} aria-pressed={tab === t.id}>{t.label}</button>
        ))}
      </nav>
      {tab === "summary" && <Summary />}
      {tab === "branches" && <Branches products={products} canEdit={full} />}
      {tab === "production" && <Production products={products} canEdit={full} />}
      {tab === "counts" && <Counts products={products} canApprove={full} />}
    </main>
  );
}
