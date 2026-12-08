import T from "../i18n/T";
import { useLanguage } from "../i18n/LanguageContext";
import { useCallback, useEffect, useState } from "react";
import { useApi, useApiList } from "../api";
import { useAuth } from "../context/AuthContext";
import ExportCsv from "../Components/ExportCsv";
import PriceRules from "../Components/PriceRules";
import Reminders from "../Components/Reminders";
import Adjustments from "../Components/Adjustments";
import PrintDoc, { Receipt } from "../Components/PrintDoc";
import "./Ops.css";

const TABS = [
  { id: "subscriptions", label: "Subscriptions" },
  { id: "bills", label: "Monthly bills" },
  { id: "payments", label: "Payments" },
  { id: "adjustments", label: "Credits & refunds" },
  { id: "ledger", label: "Customer ledger" },
  { id: "ageing", label: "Outstanding" },
  { id: "prices", label: "Special prices" },
  { id: "reminders", label: "Reminders" },
];

const SCHEDULES = [
  ["daily", "Every day"],
  ["mon_sat", "Monday to Saturday"],
  ["weekdays", "Selected weekdays"],
  ["alternate", "Alternate days"],
];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const METHODS = [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank transfer"], ["cheque", "Cheque"], ["online", "Online"]];

const rupees = (v) => `₹${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function lastMonth() {
  const now = new Date();
  return [iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), iso(new Date(now.getFullYear(), now.getMonth(), 0))];
}

function useNotice() {
  const [notice, setNotice] = useState({ text: "", error: false });
  const show = useCallback((text, error = false) => setNotice({ text, error }), []);
  const view = notice.text ? <p className={`ops-notice${notice.error ? " error" : ""}`} role="status">{notice.text}</p> : null;
  return [show, view];
}

function Subscriptions({ customers, products, canEdit }) {
  const { request } = useApi();
  const { data: subs, reload } = useApiList("subscriptions");
  const [show, notice] = useNotice();
  const blank = { customer: "", product: "", quantity: "1", rate: "", schedule: "daily", weekdays: [], start_date: iso(new Date()), end_date: "" };
  const [form, setForm] = useState(blank);

  const save = async (event) => {
    event.preventDefault();
    try {
      await request("subscriptions", {
        method: "POST",
        body: JSON.stringify({ ...form, rate: form.rate || null, end_date: form.end_date || null }),
      });
      setForm(blank);
      show("Subscription added.");
      reload();
    } catch (error) { show(error.message, true); }
  };

  const act = async (sub, verb) => {
    let body = {};
    if (verb === "pause") {
      const from = window.prompt("Pause from (YYYY-MM-DD)", iso(new Date()));
      if (!from) return;
      const to = window.prompt("Pause until (YYYY-MM-DD)", from);
      if (!to) return;
      body = { from_date: from, to_date: to, reason: window.prompt("Reason (optional)") || "" };
    }
    if (verb === "cancel" && !window.confirm(`Cancel ${sub.customer_name}'s ${sub.product_name} subscription permanently?`)) return;
    try {
      await request(`subscriptions/${sub.id}/${verb}`, { method: "POST", body: JSON.stringify(body) });
      show(`Subscription ${verb === "pause" ? "paused" : verb === "resume" ? "resumed" : "cancelled"}.`);
      reload();
    } catch (error) { show(error.message, true); }
  };

  const today = iso(new Date());
  return (
    <>
      {notice}
      {canEdit && (
        <section className="ops-panel">
          <h2><T>New subscription</T></h2>
          <form className="ops-form" onSubmit={save}>
            <label><T>Customer</T><select required value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })}>
              <option value="">Choose…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
            <label><T>Product</T><select required value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })}>
              <option value="">Choose…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({rupees(p.sale_rate)}/{p.unit})</option>)}
            </select></label>
            <label><T>Quantity per day</T><input required type="number" min="0.25" step="0.25" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></label>
            <label><T>Special rate (optional)</T><input type="number" min="0" step="0.01" value={form.rate} placeholder="Product price" onChange={(e) => setForm({ ...form, rate: e.target.value })} /></label>
            <label><T>Schedule</T><select value={form.schedule} onChange={(e) => setForm({ ...form, schedule: e.target.value })}>
              {SCHEDULES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></label>
            <label><T>Start date</T><input required type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></label>
            <label><T>End date (optional)</T><input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></label>
            {form.schedule === "weekdays" && (
              <fieldset style={{ border: 0, padding: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
                <legend style={{ fontSize: 12, color: "#6e7c70", fontWeight: 600 }}><T>Days</T></legend>
                {WEEKDAYS.map((d, i) => (
                  <label key={d} style={{ flexDirection: "row", alignItems: "center" }}>
                    <input type="checkbox" checked={form.weekdays.includes(i)}
                      onChange={(e) => setForm({ ...form, weekdays: e.target.checked ? [...form.weekdays, i] : form.weekdays.filter((x) => x !== i) })} />{d}
                  </label>
                ))}
              </fieldset>
            )}
            <button className="ops-btn primary" type="submit"><T>Add subscription</T></button>
          </form>
        </section>
      )}
      <section className="ops-panel">
        <h2><T>All subscriptions</T></h2>
        <ExportCsv filename="subscriptions" />
        {subs.length === 0 ? <p className="ops-empty"><T>No subscriptions yet.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Customer</T></th><th><T>Product</T></th><th className="num"><T>Qty</T></th><th className="num"><T>Rate</T></th><th><T>Schedule</T></th><th><T>From</T></th><th><T>Status</T></th>{canEdit && <th><T>Actions</T></th>}</tr></thead>
            <tbody>{subs.map((s) => {
              const pausedNow = s.pauses.some((p) => p.from_date <= today && p.to_date >= today);
              const status = s.status === "active" && pausedNow ? "paused" : s.status;
              return (
                <tr key={s.id}>
                  <td>{s.customer_name}</td><td>{s.product_name}</td><td className="num">{s.quantity}</td>
                  <td className="num">{rupees(s.effective_rate)}</td>
                  <td>{SCHEDULES.find(([v]) => v === s.schedule)?.[1]}{s.schedule === "weekdays" ? ` (${s.weekdays.map((d) => WEEKDAYS[d]).join(", ")})` : ""}</td>
                  <td>{s.start_date}{s.end_date ? ` → ${s.end_date}` : ""}</td>
                  <td><span className={`ops-pill ${status === "active" ? "good" : status === "paused" ? "warn" : "bad"}`}>{status}</span></td>
                  {canEdit && <td><div className="ops-actions">
                    {s.status !== "cancelled" && <button className="ops-btn" type="button" onClick={() => act(s, "pause")}><T>Pause</T></button>}
                    {s.status !== "cancelled" && (pausedNow || s.status === "paused") && <button className="ops-btn" type="button" onClick={() => act(s, "resume")}><T>Resume</T></button>}
                    {s.status !== "cancelled" && <button className="ops-btn danger" type="button" onClick={() => act(s, "cancel")}><T>Cancel</T></button>}
                  </div></td>}
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function InvoicePrint({ invoice, onClose }) {
  const { t } = useLanguage();
  return (
    <PrintDoc title={`${invoice.dairy_name} \u00b7 ${t("Bill")} ${invoice.number}`}
      subtitle={`${invoice.customer_name} \u00b7 ${t("Period")} ${invoice.period_start} ${t("to")} ${invoice.period_end} \u00b7 ${t("Bill date")} ${invoice.invoice_date} \u00b7 ${t("Due")} ${invoice.due_date}`}
      onClose={onClose}>
      <table className="ops-table">
        <thead><tr><th><T>Item</T></th><th className="num"><T>Qty</T></th><th className="num"><T>Rate</T></th><th className="num"><T>Amount</T></th></tr></thead>
        <tbody>{invoice.items.map((i) => <tr key={i.id}><td>{i.description}</td><td className="num">{i.quantity}</td><td className="num">{rupees(i.rate)}</td><td className="num">{rupees(i.amount)}</td></tr>)}</tbody>
        <tfoot>
          <tr><td colSpan={3}><T>This month&apos;s charges</T></td><td className="num">{rupees(invoice.subtotal)}</td></tr>
          <tr><td colSpan={3}><T>Previous balance</T></td><td className="num">{rupees(invoice.previous_balance)}</td></tr>
          <tr><td colSpan={3}><T>Net payable</T></td><td className="num">{rupees(invoice.net_payable)}</td></tr>
        </tfoot>
      </table>
      {invoice.status === "void" && <p className="ops-notice error"><T>VOID:</T> {invoice.void_reason}</p>}
    </PrintDoc>
  );
}

function Bills({ customers }) {
  const { request } = useApi();
  const { data: invoices, reload } = useApiList("invoices");
  const [show, notice] = useNotice();
  const [[start, end], setPeriod] = useState(lastMonth());
  const [customer, setCustomer] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);

  const generate = async () => {
    setBusy(true);
    try {
      const result = await request("invoices/generate", {
        method: "POST",
        body: JSON.stringify({ period_start: start, period_end: end, customer: customer || undefined }),
      });
      show(`${result.created.length} bill(s) created.${result.errors.length ? ` ${result.errors.join(" ")}` : ""}`, result.created.length === 0);
      reload();
    } catch (error) { show(error.message, true); } finally { setBusy(false); }
  };

  const voidBill = async (invoice) => {
    const reason = window.prompt(`Why are you voiding ${invoice.number}? (required)`);
    if (!reason) return;
    try {
      await request(`invoices/${invoice.id}/void`, { method: "POST", body: JSON.stringify({ reason }) });
      show(`${invoice.number} voided. Its deliveries can be billed again.`);
      reload();
    } catch (error) { show(error.message, true); }
  };

  return (
    <>
      {notice}
      {open && <InvoicePrint invoice={open} onClose={() => setOpen(null)} />}
      <section className="ops-panel">
        <h2><T>Create bills</T></h2>
        <div className="ops-toolbar">
          <label><T>From</T><input type="date" value={start} onChange={(e) => setPeriod([e.target.value, end])} /></label>
          <label><T>To</T><input type="date" value={end} onChange={(e) => setPeriod([start, e.target.value])} /></label>
          <label><T>Customer</T><select value={customer} onChange={(e) => setCustomer(e.target.value)}>
            <option value="">All customers</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <button className="ops-btn primary" type="button" disabled={busy} onClick={generate}><T>Create bills</T></button>
        </div>
        <p className="ops-empty"><T>Bills include only delivered and extra items that are not billed yet, at the rate saved on each delivery.</T></p>
      </section>
      <section className="ops-panel">
        <h2><T>Bills</T></h2>
        <ExportCsv filename="bills" />
        {invoices.length === 0 ? <p className="ops-empty"><T>No bills yet.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Bill no.</T></th><th><T>Customer</T></th><th><T>Period</T></th><th className="num"><T>Charges</T></th><th className="num"><T>Paid</T></th><th className="num"><T>Due</T></th><th><T>Status</T></th><th><T>Actions</T></th></tr></thead>
            <tbody>{invoices.map((i) => (
              <tr key={i.id}>
                <td>{i.number}</td><td>{i.customer_name}</td><td>{i.period_start} → {i.period_end}</td>
                <td className="num">{rupees(i.subtotal)}</td><td className="num">{rupees(i.paid)}</td><td className="num">{rupees(i.due)}</td>
                <td><span className={`ops-pill ${i.status === "void" ? "bad" : Number(i.due) > 0 ? "warn" : "good"}`}>{i.status === "void" ? "void" : Number(i.due) > 0 ? "unpaid" : "paid"}</span></td>
                <td><div className="ops-actions">
                  <button className="ops-btn" type="button" onClick={() => setOpen(i)}><T>View</T></button>
                  {i.status !== "void" && <button className="ops-btn danger" type="button" onClick={() => voidBill(i)}><T>Void</T></button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function Payments({ customers }) {
  const { request } = useApi();
  const { data: payments, reload } = useApiList("payments");
  const [show, notice] = useNotice();
  const blank = { customer: "", amount: "", method: "cash", date: iso(new Date()), reference: "", note: "" };
  const [form, setForm] = useState(blank);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [receipt, setReceipt] = useState(null);

  const save = async (event) => {
    event.preventDefault();
    try {
      await request("payments", {
        method: "POST",
        headers: { "Idempotency-Key": key },
        body: JSON.stringify({ ...form, reference: form.reference || null }),
      });
      setForm(blank);
      setKey(crypto.randomUUID());
      show("Payment recorded and applied to the oldest unpaid bills.");
      reload();
    } catch (error) { show(error.message, true); }
  };

  const reverse = async (payment) => {
    const reason = window.prompt("Why reverse this payment? (required, e.g. cheque bounced)");
    if (!reason) return;
    try {
      await request(`payments/${payment.id}/reverse`, { method: "POST", body: JSON.stringify({ reason }) });
      show("Payment reversed.");
      reload();
    } catch (error) { show(error.message, true); }
  };

  return (
    <>
      {notice}
      {receipt && <Receipt dairy={receipt.dairy_name} party={receipt.customer_name} payment={receipt} onClose={() => setReceipt(null)} />}
      <section className="ops-panel">
        <h2><T>Record payment</T></h2>
        <form className="ops-form" onSubmit={save}>
          <label><T>Customer</T><select required value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })}>
            <option value="">Choose…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <label><T>Amount (₹)</T><input required type="number" min="0.01" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
          <label><T>Method</T><select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
            {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></label>
          <label><T>Date</T><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <label><T>Reference no. (UPI/cheque)</T><input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></label>
          <label><T>Note</T><input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
          <button className="ops-btn primary" type="submit"><T>Save payment</T></button>
        </form>
      </section>
      <section className="ops-panel">
        <h2><T>Payments</T></h2>
        <ExportCsv filename="customer-payments" />
        {payments.length === 0 ? <p className="ops-empty"><T>No payments yet.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Date</T></th><th><T>Customer</T></th><th><T>Method</T></th><th><T>Reference</T></th><th className="num"><T>Amount</T></th><th><T>Applied to</T></th><th><T>Status</T></th><th /></tr></thead>
            <tbody>{payments.map((p) => (
              <tr key={p.id}>
                <td>{p.date}</td><td>{p.customer_name}</td><td>{METHODS.find(([v]) => v === p.method)?.[1]}</td><td>{p.reference || "—"}</td>
                <td className="num">{rupees(p.amount)}</td>
                <td>{p.allocated.length ? p.allocated.map((a) => `${a.invoice}: ${rupees(a.amount)}`).join(", ") : p.status === "posted" ? "Advance" : "—"}</td>
                <td><span className={`ops-pill ${p.status === "reversed" ? "bad" : "good"}`}>{p.status}</span>{p.reverse_reason ? ` ${p.reverse_reason}` : ""}</td>
                <td><div className="ops-actions">
                  <button className="ops-btn" type="button" onClick={() => setReceipt(p)}><T>Receipt</T></button>
                  {p.status === "posted" && <button className="ops-btn danger" type="button" onClick={() => reverse(p)}><T>Reverse</T></button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function Ledger({ customers }) {
  const { request } = useApi();
  const [customer, setCustomer] = useState("");
  const [data, setData] = useState(null);
  const [show, notice] = useNotice();

  useEffect(() => {
    if (!customer) return;
    request(`customers/${customer}/ledger`).then(setData).catch((error) => show(error.message, true));
  }, [customer, request, show]);

  return (
    <section className="ops-panel">
      {notice}
      <div className="ops-toolbar">
        <label><T>Customer</T><select value={customer} onChange={(e) => { setData(null); setCustomer(e.target.value); }}>
          <option value="">Choose…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>
        {data && <button className="ops-btn" type="button" onClick={() => window.print()}><T>Print statement</T></button>}
        {data && <ExportCsv filename={`customer-ledger-${customer}`} />}
      </div>
      {data && (
        <>
          <section className="ops-cards">
            <article><span><T>Outstanding</T></span><b>{rupees(data.balance)}</b></article>
            <article><span><T>Unused advance</T></span><b>{rupees(data.advance)}</b></article>
          </section>
          <table className="ops-table">
            <thead><tr><th><T>Date</T></th><th><T>Details</T></th><th className="num"><T>Debit</T></th><th className="num"><T>Credit</T></th><th className="num"><T>Balance</T></th></tr></thead>
            <tbody>{data.rows.map((r, i) => (
              <tr key={r.id || `row-${i}`}><td>{r.date || "—"}</td><td>{r.description}</td>
                <td className="num">{Number(r.debit) ? rupees(r.debit) : ""}</td><td className="num">{Number(r.credit) ? rupees(r.credit) : ""}</td>
                <td className="num">{rupees(r.balance)}</td></tr>
            ))}</tbody>
          </table>
        </>
      )}
      {!customer && <p className="ops-empty"><T>Choose a customer to see every bill, payment and correction with the running balance.</T></p>}
    </section>
  );
}

function Ageing() {
  const { data, loading, error } = useApiList("reports/ageing");
  const total = (key) => data.reduce((s, r) => s + Number(r[key]), 0);
  return (
    <section className="ops-panel">
      <h2><T>Outstanding by age of unpaid bills</T></h2>
      <ExportCsv filename="outstanding-ageing" />
      {error && <p className="ops-notice error">{error}</p>}
      {loading ? <p className="ops-empty"><T>Loading…</T></p> : data.length === 0 ? <p className="ops-empty"><T>Nobody owes anything. 🎉</T></p> : (
        <table className="ops-table">
          <thead><tr><th><T>Customer</T></th><th><T>Phone</T></th><th className="num"><T>0–30 days</T></th><th className="num">31–60</th><th className="num">61–90</th><th className="num">90+</th><th className="num"><T>Balance</T></th></tr></thead>
          <tbody>{data.map((r) => (
            <tr key={r.customer_id}><td>{r.customer}</td><td>{r.phone || "—"}</td>
              <td className="num">{rupees(r["0_30"])}</td><td className="num">{rupees(r["31_60"])}</td><td className="num">{rupees(r["61_90"])}</td><td className="num">{rupees(r["90_plus"])}</td>
              <td className="num">{rupees(r.balance)}</td></tr>
          ))}</tbody>
          <tfoot><tr><td colSpan={2}><T>Total</T></td>{["0_30", "31_60", "61_90", "90_plus", "balance"].map((k) => <td key={k} className="num">{rupees(total(k))}</td>)}</tr></tfoot>
        </table>
      )}
    </section>
  );
}

export default function Billing() {
  const { role } = useAuth();
  const [tab, setTab] = useState("bills");
  const { data: customers } = useApiList("customers");
  const { data: products } = useApiList("products");
  const canEditSubscriptions = role === "owner" || role === "manager";

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow"><T>BILLING & PAYMENTS</T></p>
          <h1><T>Billing</T></h1>
          <p><T>Subscriptions, monthly bills from actual deliveries, payments and each customer&apos;s ledger.</T></p>
        </div>
      </header>
      <nav className="ops-tabs" aria-label="Billing sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)} aria-pressed={tab === t.id}><T>{t.label}</T></button>
        ))}
      </nav>
      {tab === "subscriptions" && <Subscriptions customers={customers} products={products} canEdit={canEditSubscriptions} />}
      {tab === "bills" && <Bills customers={customers} />}
      {tab === "payments" && <Payments customers={customers} />}
      {tab === "adjustments" && <Adjustments customers={customers} />}
      {tab === "ledger" && <Ledger customers={customers} />}
      {tab === "ageing" && <Ageing />}
      {tab === "reminders" && <Reminders />}
      {tab === "prices" && <PriceRules customers={customers} products={products} canEdit={canEditSubscriptions} />}
    </main>
  );
}
