import { useCallback, useEffect, useState } from "react";
import { useApi, useApiList } from "../api";
import { useAuth } from "../context/AuthContext";
import ExportCsv from "../Components/ExportCsv";
import "./Ops.css";

const TABS = [
  { id: "expenses", label: "Expenses" },
  { id: "overview", label: "Profit & cash" },
  { id: "closing", label: "Daily closing" },
];
const KINDS = [["cash", "Cash"], ["upi", "UPI / online"], ["bank", "Bank / cheque"]];
const METHODS = [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank transfer"], ["cheque", "Cheque"]];

const rupees = (v) => `₹${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const iso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthStart = () => iso(new Date(new Date().getFullYear(), new Date().getMonth(), 1));

function useNotice() {
  const [notice, setNotice] = useState({ text: "", error: false });
  const show = useCallback((text, error = false) => setNotice({ text, error }), []);
  const view = notice.text ? <p className={`ops-notice${notice.error ? " error" : ""}`} role="status">{notice.text}</p> : null;
  return [show, view];
}

function Expenses() {
  const { request, downloadFile } = useApi();
  const { data: categories, reload: reloadCategories } = useApiList("expense-categories");
  const { data: expenses, reload } = useApiList("expenses");
  const [show, notice] = useNotice();
  const blank = { date: iso(), category: "", amount: "", method: "cash", payee: "", notes: "" };
  const [form, setForm] = useState(blank);
  const [file, setFile] = useState(null);
  const [fileKey, setFileKey] = useState(0);

  const save = async (event) => {
    event.preventDefault();
    const body = new FormData();
    Object.entries(form).forEach(([k, v]) => body.append(k, v));
    if (file) body.append("attachment", file);
    try {
      await request("expenses", { method: "POST", body });
      setForm(blank);
      setFile(null);
      setFileKey((k) => k + 1);
      show("Expense saved.");
      reload();
    } catch (error) { show(error.message, true); }
  };

  const addCategory = async () => {
    const name = window.prompt("New expense category");
    if (!name) return;
    try {
      await request("expense-categories", { method: "POST", body: JSON.stringify({ name }) });
      reloadCategories();
    } catch (error) { show(error.message, true); }
  };

  const voidExpense = async (expense) => {
    const reason = window.prompt(`Why void this ${rupees(expense.amount)} expense?`);
    if (!reason) return;
    try {
      await request(`expenses/${expense.id}/void`, { method: "POST", body: JSON.stringify({ reason }) });
      show("Expense voided.");
      reload();
    } catch (error) { show(error.message, true); }
  };

  return (
    <>
      {notice}
      <section className="ops-panel">
        <h2>Add expense</h2>
        <form className="ops-form" onSubmit={save}>
          <label>Date<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <label>Category<select required value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            <option value="">Choose…</option>{categories.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <label>Amount<input type="number" required min="0.01" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
          <label>Paid by<select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
            {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></label>
          <label>Paid to<input value={form.payee} onChange={(e) => setForm({ ...form, payee: e.target.value })} /></label>
          <label>Notes<input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          <label>Bill photo or PDF (max 5 MB)<input key={fileKey} type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files[0] || null)} /></label>
          <button className="ops-btn primary" type="submit">Save expense</button>
          <button className="ops-btn" type="button" onClick={addCategory}>New category</button>
        </form>
      </section>
      <section className="ops-panel">
        <h2>Expenses</h2>
        <ExportCsv filename="expenses" />
        {expenses.length === 0 ? <p className="ops-empty">No expenses yet.</p> : (
          <table className="ops-table">
            <thead><tr><th>Date</th><th>Category</th><th>Paid to</th><th>Notes</th><th>Paid by</th><th className="num">Amount</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{expenses.map((x) => (
              <tr key={x.id}>
                <td>{x.date}</td><td>{x.category_name}</td><td>{x.payee || "—"}</td><td>{x.notes}{x.void_reason ? ` (void: ${x.void_reason})` : ""}</td>
                <td>{x.method}</td><td className="num">{rupees(x.amount)}</td>
                <td><span className={`ops-pill ${x.status === "posted" ? "good" : "bad"}`}>{x.status}</span></td>
                <td><div className="ops-actions">
                  {x.has_attachment && <button className="ops-btn" type="button" onClick={() => downloadFile(`expenses/${x.id}/attachment`, "bill").catch((e) => show(e.message, true))}>Bill</button>}
                  {x.status === "posted" && <button className="ops-btn danger" type="button" onClick={() => voidExpense(x)}>Void</button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function Overview({ canSetOpening }) {
  const { request } = useApi();
  const [range, setRange] = useState({ from: monthStart(), to: iso() });
  const [data, setData] = useState(null);
  const [version, setVersion] = useState(0);
  const [show, notice] = useNotice();

  useEffect(() => {
    let active = true;
    request(`reports/finance?from=${range.from}&to=${range.to}`)
      .then((d) => { if (active) setData(d); })
      .catch((error) => { if (active) show(error.message, true); });
    return () => { active = false; };
  }, [request, range, version, show]);

  const setOpening = async (kind, label) => {
    const value = window.prompt(`Opening balance for ${label} (money you had before using the app)`);
    if (value === null || value === "") return;
    try {
      await request("accounts", { method: "PUT", body: JSON.stringify({ [kind]: value }) });
      setVersion((v) => v + 1);
    } catch (error) { show(error.message, true); }
  };

  return (
    <>
      {notice}
      <section className="ops-panel">
        <div className="ops-toolbar">
          <label>From<input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
          <label>To<input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
          <button className="ops-btn" type="button" onClick={() => window.print()}>Print / save PDF</button>
        </div>
      </section>
      {!data ? <p className="ops-empty" role="status">Loading…</p> : (
        <>
          <section className="ops-panel">
            <h2>Profit estimate (by transaction date)</h2>
            <p className="ops-hint">{data.margin_note}</p>
            <section className="ops-cards">
              <article><span>Sales (delivered)</span><b>{rupees(data.sales)}</b></article>
              <article><span>Milk purchased</span><b>{rupees(data.procurement)}</b></article>
              <article><span>Expenses</span><b>{rupees(data.expenses)}</b></article>
              <article><span>Operating margin</span><b>{rupees(data.operating_margin)}</b></article>
              <article><span>Customers owe</span><b>{rupees(data.receivables)}</b></article>
              <article><span>You owe vendors</span><b>{rupees(data.payables)}</b></article>
            </section>
          </section>
          <section className="ops-panel">
            <h2>Cash flow (money actually moved)</h2>
            <ExportCsv filename={`cash-flow-${range.from}-to-${range.to}`} />
            <table className="ops-table">
              <thead><tr><th>Account</th><th className="num">Received</th><th className="num">Paid vendors</th><th className="num">Expenses</th><th className="num">Balance on {range.to}</th>{canSetOpening && <th>Opening</th>}</tr></thead>
              <tbody>{KINDS.map(([k, label]) => (
                <tr key={k}>
                  <td>{label}</td><td className="num">{rupees(data.flows.received[k])}</td><td className="num">{rupees(data.flows.paid_vendors[k])}</td>
                  <td className="num">{rupees(data.flows.expenses[k])}</td><td className="num">{rupees(data.balances[k])}</td>
                  {canSetOpening && <td><button className="ops-btn" type="button" onClick={() => setOpening(k, label)}>Set</button></td>}
                </tr>
              ))}</tbody>
            </table>
            <p>Net cash flow: <b>{rupees(data.net_cash_flow)}</b></p>
          </section>
          <section className="ops-panel">
            <h2>Expenses by category</h2>
            {data.expense_by_category.length === 0 ? <p className="ops-empty">No expenses in these dates.</p> : (
              <table className="ops-table">
                <thead><tr><th>Category</th><th className="num">Amount</th></tr></thead>
                <tbody>{data.expense_by_category.map((c) => <tr key={c.category}><td>{c.category}</td><td className="num">{rupees(c.amount)}</td></tr>)}</tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}

const EXCEPTION_LABELS = {
  pending_deliveries: "Deliveries still pending",
  pending_stock_counts: "Stock counts waiting for approval",
  collections_needing_review: "Collections needing quality review",
  reversed_customer_payments: "Reversed customer payments",
  reversed_vendor_payments: "Reversed vendor payments",
  void_expenses: "Void expenses",
};

function Closing() {
  const { request } = useApi();
  const [day, setDay] = useState(iso());
  const [data, setData] = useState(null);
  const [counted, setCounted] = useState({});
  const [notes, setNotes] = useState("");
  const [version, setVersion] = useState(0);
  const [show, notice] = useNotice();

  useEffect(() => {
    let active = true;
    request(`daily-closing?date=${day}`)
      .then((d) => { if (active) setData(d); })
      .catch((error) => { if (active) show(error.message, true); });
    return () => { active = false; };
  }, [request, day, version, show]);

  const close = async (event) => {
    event.preventDefault();
    try {
      await request("daily-closing", { method: "POST", body: JSON.stringify({ date: day, counted, notes }) });
      show(`${day} closed.`);
      setCounted({});
      setNotes("");
      setVersion((v) => v + 1);
    } catch (error) { show(error.message, true); }
  };

  const live = data?.live;
  const closing = data?.closing;
  return (
    <>
      {notice}
      <section className="ops-panel">
        <div className="ops-toolbar">
          <label>Day<input type="date" value={day} onChange={(e) => { setData(null); setDay(e.target.value); }} /></label>
          <button className="ops-btn" type="button" onClick={() => window.print()}>Print / save PDF</button>
        </div>
        {closing && (
          <p className="ops-notice">Closed (revision {closing.revision}) by {closing.closed_by || "—"}. {closing.notes}</p>
        )}
        {closing?.changes_after_close.length > 0 && (
          <div className="ops-notice error">
            <b>Changed after closing:</b>
            <ul>{closing.changes_after_close.map((c) => <li key={c}>{c}</li>)}</ul>
          </div>
        )}
      </section>
      {!live ? <p className="ops-empty" role="status">Loading…</p> : (
        <>
          <section className="ops-panel">
            <h2>Stock for the day</h2>
            <table className="ops-table">
              <thead><tr><th>Product</th><th className="num">Opening</th><th className="num">In</th><th className="num">Sold</th><th className="num">Used</th><th className="num">Wastage</th><th className="num">Adjustment</th><th className="num">Expected closing</th></tr></thead>
              <tbody>{live.stock.map((s) => (
                <tr key={s.product_id}><td>{s.product}</td><td className="num">{s.opening}</td>
                  <td className="num">{(Number(s.purchase) + Number(s.production) + Number(s.return)).toFixed(2)}</td>
                  <td className="num">{s.sale}</td><td className="num">{s.consumption}</td><td className="num">{s.wastage}</td>
                  <td className="num">{s.adjustment}</td><td className="num"><b>{s.closing}</b></td></tr>
              ))}</tbody>
            </table>
            <p className="ops-hint">Enter physical counts in Stock &amp; production → Stock count; they need approval.</p>
          </section>
          <section className="ops-panel">
            <h2>Needs attention</h2>
            <ul>
              {Object.entries(EXCEPTION_LABELS).map(([key, label]) => <li key={key}>{label}: <b>{live.exceptions[key]}</b></li>)}
              {live.exceptions.possible_duplicate_payments.map((d) => <li key={d}>Possible duplicate payment: <b>{d}</b></li>)}
            </ul>
          </section>
          <section className="ops-panel">
            <h2>Money count and close</h2>
            <form onSubmit={close}>
              <table className="ops-table">
                <thead><tr><th>Account</th><th className="num">Received</th><th className="num">Paid out</th><th className="num">Books say</th><th>You counted</th></tr></thead>
                <tbody>{KINDS.map(([k, label]) => (
                  <tr key={k}><td>{label}</td><td className="num">{rupees(live.money.received[k])}</td>
                    <td className="num">{rupees(Number(live.money.paid_vendors[k]) + Number(live.money.expenses[k]))}</td>
                    <td className="num">{rupees(live.balances[k])}</td>
                    <td><input type="number" step="0.01" aria-label={`Counted ${label}`} value={counted[k] || ""} onChange={(e) => setCounted({ ...counted, [k]: e.target.value })} /></td></tr>
                ))}</tbody>
              </table>
              <div className="ops-form">
                <label>Notes (required if the count differs)<input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
                <button className="ops-btn primary" type="submit">{closing ? "Close again" : "Close the day"}</button>
              </div>
            </form>
          </section>
          {data.history.length > 0 && (
            <section className="ops-panel">
              <h2>Earlier closings</h2>
              <table className="ops-table">
                <thead><tr><th>Date</th><th className="num">Revision</th><th>Money difference</th><th>Notes</th></tr></thead>
                <tbody>{data.history.map((h) => (
                  <tr key={`${h.date}-${h.revision}`}><td>{h.date}</td><td className="num">{h.revision}</td>
                    <td>{Object.entries(h.variance).map(([k, v]) => `${k} ${v}`).join(", ") || "None"}</td><td>{h.notes}</td></tr>
                ))}</tbody>
              </table>
            </section>
          )}
        </>
      )}
    </>
  );
}

export default function Accounts() {
  const { role } = useAuth();
  const [tab, setTab] = useState("expenses");
  const full = role === "owner" || role === "manager";

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow">MONEY</p>
          <h1>Expenses & closing</h1>
          <p>Record what the dairy spends, see profit and cash separately, and close each day.</p>
        </div>
      </header>
      <nav className="ops-tabs" aria-label="Money sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)} aria-pressed={tab === t.id}>{t.label}</button>
        ))}
      </nav>
      {tab === "expenses" && <Expenses />}
      {tab === "overview" && <Overview canSetOpening={full} />}
      {tab === "closing" && <Closing />}
    </main>
  );
}
