import T from "../i18n/T";
import { Receipt } from "../Components/PrintDoc";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApi, useApiList } from "../api";
import { useAuth } from "../context/AuthContext";
import ExportCsv from "../Components/ExportCsv";
import "./Ops.css";

const MILK_TYPES = ["Cow milk", "Buffalo milk", "Mixed milk"];
const METHODS = [["fixed", "Fixed rate per litre"], ["fat", "Fat based"], ["fat_snf", "Fat + SNF formula"], ["slab", "Slab chart"]];
const PAY_METHODS = [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank transfer"], ["cheque", "Cheque"]];
const rupees = (v) => `₹${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function iso(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function Notice({ notice }) {
  return notice.text ? <p className={`ops-notice${notice.error ? " error" : ""}`} role="status">{notice.text}</p> : null;
}

/* Fast keyboard entry: fill a row, press Enter to save and jump to the next row. */
function QuickEntry({ vendors }) {
  const { request } = useApi();
  const [day, setDay] = useState(iso());
  const [shift, setShift] = useState(new Date().getHours() < 14 ? "Morning" : "Evening");
  const blank = { vendor: "", milk_type: "Cow milk", quantity: "", fat: "", snf: "", temperature: "4", result: "Passed" };
  const [row, setRow] = useState(blank);
  const [preview, setPreview] = useState(null);
  const [saved, setSaved] = useState([]);
  const [notice, setNotice] = useState({ text: "", error: false });
  const vendorInput = useRef(null);

  const vendor = vendors.find((v) => `${v.id}` === row.vendor || v.name.toLowerCase() === row.vendor.trim().toLowerCase());

  useEffect(() => {
    if (!vendor || !row.quantity || row.fat === "" || row.snf === "") return undefined;
    const timer = setTimeout(() => {
      request("collections/quote", {
        method: "POST",
        body: JSON.stringify({ vendor: vendor.id, date: day, milk_type: row.milk_type, quantity: row.quantity, fat: row.fat, snf: row.snf, result: row.result }),
      }).then(setPreview).catch(() => setPreview(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [request, vendor, day, row.milk_type, row.quantity, row.fat, row.snf, row.result]);

  const save = async (event) => {
    event.preventDefault();
    if (!vendor) {
      setNotice({ text: "Pick a vendor from the list.", error: true });
      return;
    }
    try {
      const record = await request("collections", {
        method: "POST",
        body: JSON.stringify({ ...row, vendor: vendor.id, date: day, shift }),
      });
      setSaved((list) => [record, ...list]);
      setNotice({ text: `Saved ${vendor.name}: ${record.quantity} L, ${rupees(record.net_amount)}.`, error: false });
      setRow({ ...blank, milk_type: row.milk_type });
      setPreview(null);
      vendorInput.current?.focus();
    } catch (error) {
      setNotice({ text: error.message, error: true });
    }
  };

  const set = (key) => (e) => setRow({ ...row, [key]: e.target.value });
  const total = saved.reduce((s, r) => ({ qty: s.qty + Number(r.quantity), net: s.net + Number(r.net_amount) }), { qty: 0, net: 0 });

  return (
    <>
      <Notice notice={notice} />
      <section className="ops-panel">
        <div className="ops-toolbar">
          <label><T>Date</T><input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
          <label><T>Session</T><select value={shift} onChange={(e) => setShift(e.target.value)}><option>Morning</option><option>Evening</option></select></label>
        </div>
        <form className="ops-form" onSubmit={save}>
          <label><T>Vendor</T>
            <input ref={vendorInput} list="vendor-options" required autoFocus value={row.vendor} onChange={set("vendor")} placeholder="Type name" />
            <datalist id="vendor-options">{vendors.map((v) => <option key={v.id} value={v.name} />)}</datalist>
          </label>
          <label><T>Milk type</T><select value={row.milk_type} onChange={set("milk_type")}>{MILK_TYPES.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label><T>Qty (L)</T><input required type="number" min="0.1" step="0.1" value={row.quantity} onChange={set("quantity")} /></label>
          <label><T>Fat %</T><input required type="number" min="0" step="0.1" value={row.fat} onChange={set("fat")} /></label>
          <label><T>SNF %</T><input required type="number" min="0" step="0.1" value={row.snf} onChange={set("snf")} /></label>
          <label><T>Temp °C</T><input type="number" step="0.1" value={row.temperature} onChange={set("temperature")} /></label>
          <label><T>Quality</T><select value={row.result} onChange={set("result")}><option>Passed</option><option>Needs review</option><option>Rejected</option></select></label>
          <button className="ops-btn primary" type="submit"><T>Save & next ↵</T></button>
        </form>
        {preview && (
          <p className="ops-empty" role="status">
            <T>Rate</T> {rupees(preview.rate)} ({preview.rule || (preview.source === "none" ? "no rate rule set" : preview.source)}<T>) · Gross</T> {rupees(preview.gross)}
            {Number(preview.deduction) > 0 && ` · Deduction ${rupees(preview.deduction)}`}
            {Number(preview.bonus) > 0 && ` · Bonus ${rupees(preview.bonus)}`} · <b><T>Payable</T> {rupees(preview.net)}</b>
          </p>
        )}
      </section>
      <section className="ops-panel">
        <h2><T>Saved in this session</T></h2>
        {saved.length === 0 ? <p className="ops-empty"><T>Entries you save appear here.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Vendor</T></th><th><T>Milk</T></th><th className="num"><T>Qty</T></th><th className="num"><T>Fat</T></th><th className="num"><T>SNF</T></th><th className="num"><T>Rate</T></th><th className="num"><T>Payable</T></th></tr></thead>
            <tbody>{saved.map((r) => <tr key={r.id}><td>{r.vendor_name}</td><td>{r.milk_type}</td><td className="num">{r.quantity}</td><td className="num">{r.fat}</td><td className="num">{r.snf}</td><td className="num">{rupees(r.rate_per_litre)}</td><td className="num">{rupees(r.net_amount)}</td></tr>)}</tbody>
            <tfoot><tr><td colSpan={2}><T>Total</T></td><td className="num">{total.qty.toFixed(2)}</td><td colSpan={3} /><td className="num">{rupees(total.net)}</td></tr></tfoot>
          </table>
        )}
      </section>
    </>
  );
}

function RateRules({ vendors, canEdit }) {
  const { request } = useApi();
  const { data: rules, reload } = useApiList("rate-rules");
  const [notice, setNotice] = useState({ text: "", error: false });
  const blank = { name: "", vendor: "", milk_type: "", method: "fixed", fixed_rate: "", fat_rate: "", snf_rate: "", slabsText: "", min_fat: "", min_snf: "", deduction_per_litre: "", bonus_per_litre: "", effective_from: iso(), effective_to: "" };
  const [form, setForm] = useState(blank);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const save = async (event) => {
    event.preventDefault();
    let slabs = [];
    if (form.method === "slab") {
      // One slab per line: fat_min-fat_max, snf_min, rate   e.g. "3-3.9, 8, 36"
      try {
        slabs = form.slabsText.split("\n").filter(Boolean).map((line) => {
          const [fat, snf, rate] = line.split(",").map((x) => x.trim());
          const [fatMin, fatMax] = fat.split("-").map(Number);
          if ([fatMin, fatMax, Number(snf), Number(rate)].some(Number.isNaN)) throw new Error();
          return { fat_min: fatMin, fat_max: fatMax, snf_min: Number(snf), rate: Number(rate) };
        });
      } catch {
        setNotice({ text: "Slab lines must look like: 3-3.9, 8, 36", error: true });
        return;
      }
    }
    const num = (v) => (v === "" ? 0 : v);
    try {
      await request("rate-rules", {
        method: "POST",
        body: JSON.stringify({
          name: form.name, vendor: form.vendor || null, milk_type: form.milk_type, method: form.method,
          fixed_rate: num(form.fixed_rate), fat_rate: num(form.fat_rate), snf_rate: num(form.snf_rate), slabs,
          min_fat: num(form.min_fat), min_snf: num(form.min_snf), deduction_per_litre: num(form.deduction_per_litre),
          bonus_per_litre: num(form.bonus_per_litre), effective_from: form.effective_from, effective_to: form.effective_to || null,
        }),
      });
      setForm(blank);
      setNotice({ text: "Rate rule saved. It applies to new collections from its start date.", error: false });
      reload();
    } catch (error) { setNotice({ text: error.message, error: true }); }
  };

  const endRule = async (rule) => {
    const end = window.prompt(`End "${rule.name}" on (YYYY-MM-DD)`, iso());
    if (!end) return;
    try {
      await request(`rate-rules/${rule.id}`, { method: "PATCH", body: JSON.stringify({ effective_to: end }) });
      reload();
    } catch (error) { setNotice({ text: error.message, error: true }); }
  };

  const describe = (r) => {
    if (r.method === "fixed") return `${rupees(r.fixed_rate)} / L`;
    if (r.method === "fat") return `${rupees(r.fat_rate)} × fat%`;
    if (r.method === "fat_snf") return `${rupees(r.fat_rate)} × fat% + ${rupees(r.snf_rate)} × SNF%`;
    return r.slabs.map((s) => `${s.fat_min}-${s.fat_max}% fat ≥${s.snf_min} SNF: ₹${s.rate}`).join("; ");
  };

  return (
    <>
      <Notice notice={notice} />
      {canEdit && (
        <section className="ops-panel">
          <h2><T>New rate rule</T></h2>
          <form className="ops-form" onSubmit={save}>
            <label><T>Rule name</T><input required value={form.name} onChange={set("name")} placeholder="e.g. Cow milk Dec" /></label>
            <label><T>Vendor</T><select value={form.vendor} onChange={set("vendor")}><option value="">All vendors</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
            <label><T>Milk type</T><select value={form.milk_type} onChange={set("milk_type")}><option value="">Any</option>{MILK_TYPES.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label><T>Method</T><select value={form.method} onChange={set("method")}>{METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            {form.method === "fixed" && <label><T>Rate per litre</T><input required type="number" step="0.01" min="0" value={form.fixed_rate} onChange={set("fixed_rate")} /></label>}
            {(form.method === "fat" || form.method === "fat_snf") && <label><T>₹ per 1% fat</T><input required type="number" step="0.001" min="0" value={form.fat_rate} onChange={set("fat_rate")} /></label>}
            {form.method === "fat_snf" && <label><T>₹ per 1% SNF</T><input required type="number" step="0.001" min="0" value={form.snf_rate} onChange={set("snf_rate")} /></label>}
            {form.method === "slab" && <label style={{ gridColumn: "1 / -1" }}><T>Slabs (one per line: fat range, min SNF, rate)</T>
              <textarea rows={4} required value={form.slabsText} onChange={set("slabsText")} placeholder={"3-3.9, 8, 36\n4-10, 8, 44"} style={{ border: "1px solid #dbe3d8", borderRadius: 8, padding: 8, font: "14px Inter, sans-serif" }} />
            </label>}
            <label><T>Min fat %</T><input type="number" step="0.1" min="0" value={form.min_fat} onChange={set("min_fat")} /></label>
            <label><T>Min SNF %</T><input type="number" step="0.1" min="0" value={form.min_snf} onChange={set("min_snf")} /></label>
            <label><T>Cut per L if below min</T><input type="number" step="0.01" min="0" value={form.deduction_per_litre} onChange={set("deduction_per_litre")} /></label>
            <label><T>Bonus per L</T><input type="number" step="0.01" min="0" value={form.bonus_per_litre} onChange={set("bonus_per_litre")} /></label>
            <label><T>Effective from</T><input required type="date" value={form.effective_from} onChange={set("effective_from")} /></label>
            <label><T>Effective to</T><input type="date" value={form.effective_to} onChange={set("effective_to")} /></label>
            <button className="ops-btn primary" type="submit"><T>Save rule</T></button>
          </form>
        </section>
      )}
      <section className="ops-panel">
        <h2><T>Rate rules</T></h2>
        <p className="ops-empty"><T>The most specific rule wins: vendor + milk type, then vendor, then milk type, then all vendors. Old collections keep the rate they were saved with.</T></p>
        {rules.length === 0 ? <p className="ops-empty"><T>No rate rules yet. Without a rule, collections are saved with rate ₹0 unless the owner enters a rate.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Name</T></th><th><T>Vendor</T></th><th><T>Milk</T></th><th><T>Rate</T></th><th><T>Quality</T></th><th><T>Valid</T></th>{canEdit && <th />}</tr></thead>
            <tbody>{rules.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td><td>{r.vendor_name || "All"}</td><td>{r.milk_type || "Any"}</td><td>{describe(r)}</td>
                <td>{Number(r.min_fat) || Number(r.min_snf) ? `min ${r.min_fat}/${r.min_snf}, cut ${rupees(r.deduction_per_litre)}` : "—"}{Number(r.bonus_per_litre) ? `, bonus ${rupees(r.bonus_per_litre)}` : ""}</td>
                <td>{r.effective_from} → {r.effective_to || "open"}</td>
                {canEdit && <td>{!r.effective_to && <button className="ops-btn" type="button" onClick={() => endRule(r)}><T>Set end date</T></button>}</td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function VendorPayments({ vendors }) {
  const { request } = useApi();
  const [receipt, setReceipt] = useState(null);
  const { data: payments, reload } = useApiList("vendor-payments");
  const { data: payables, reload: reloadPayables } = useApiList("reports/vendor-payables");
  const [notice, setNotice] = useState({ text: "", error: false });
  const blank = { vendor: "", amount: "", kind: "payment", method: "cash", date: iso(), reference: "", note: "" };
  const [form, setForm] = useState(blank);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const save = async (event) => {
    event.preventDefault();
    try {
      await request("vendor-payments", { method: "POST", body: JSON.stringify(form) });
      setForm(blank);
      setNotice({ text: "Vendor payment saved.", error: false });
      reload();
      reloadPayables();
    } catch (error) { setNotice({ text: error.message, error: true }); }
  };

  const reverse = async (p) => {
    const reason = window.prompt("Why reverse this payment? (required)");
    if (!reason) return;
    try {
      await request(`vendor-payments/${p.id}/reverse`, { method: "POST", body: JSON.stringify({ reason }) });
      reload();
      reloadPayables();
    } catch (error) { setNotice({ text: error.message, error: true }); }
  };

  return (
    <>
      <Notice notice={notice} />
      {receipt && <Receipt dairy={receipt.dairy_name} party={receipt.vendor_name} payment={receipt} paidToVendor onClose={() => setReceipt(null)} />}
      <section className="ops-panel">
        <h2><T>Amount to pay vendors</T></h2>
        <ExportCsv filename="vendor-payables" />
        <table className="ops-table">
          <thead><tr><th><T>Vendor</T></th><th><T>Cycle</T></th><th><T>UPI</T></th><th><T>Last supply</T></th><th className="num"><T>Payable</T></th><th /></tr></thead>
          <tbody>{payables.map((p) => (
            <tr key={p.vendor_id}><td>{p.vendor}</td><td>{p.payment_cycle}</td><td>{p.upi_id || "—"}</td><td>{p.last_supply || "—"}</td>
              <td className="num">{Number(p.balance) < 0 ? `Advance ${rupees(-p.balance)}` : rupees(p.balance)}</td>
              <td>{Number(p.balance) > 0 && <button className="ops-btn" type="button" onClick={() => setForm({ ...blank, vendor: `${p.vendor_id}`, amount: p.balance })}><T>Pay</T></button>}</td></tr>
          ))}</tbody>
          <tfoot><tr><td colSpan={4}><T>Total payable</T></td><td className="num">{rupees(payables.reduce((s, p) => s + Math.max(Number(p.balance), 0), 0))}</td><td /></tr></tfoot>
        </table>
      </section>
      <section className="ops-panel">
        <h2><T>Record vendor payment</T></h2>
        <form className="ops-form" onSubmit={save}>
          <label><T>Vendor</T><select required value={form.vendor} onChange={set("vendor")}><option value="">Choose…</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
          <label><T>Amount (₹)</T><input required type="number" min="0.01" step="0.01" value={form.amount} onChange={set("amount")} /></label>
          <label><T>Type</T><select value={form.kind} onChange={set("kind")}><option value="payment">Payment</option><option value="advance">Advance</option></select></label>
          <label><T>Method</T><select value={form.method} onChange={set("method")}>{PAY_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label><T>Date</T><input type="date" value={form.date} onChange={set("date")} /></label>
          <label><T>Reference</T><input value={form.reference} onChange={set("reference")} /></label>
          <button className="ops-btn primary" type="submit"><T>Save payment</T></button>
        </form>
      </section>
      <section className="ops-panel">
        <h2><T>Vendor payments</T></h2>
        <ExportCsv filename="vendor-payments" />
        {payments.length === 0 ? <p className="ops-empty"><T>No vendor payments yet.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Date</T></th><th><T>Vendor</T></th><th><T>Type</T></th><th><T>Method</T></th><th><T>Reference</T></th><th className="num"><T>Amount</T></th><th><T>Status</T></th><th /></tr></thead>
            <tbody>{payments.map((p) => (
              <tr key={p.id}><td>{p.date}</td><td>{p.vendor_name}</td><td>{p.kind}</td><td>{p.method}</td><td>{p.reference || "—"}</td><td className="num">{rupees(p.amount)}</td>
                <td><span className={`ops-pill ${p.status === "reversed" ? "bad" : "good"}`}>{p.status}</span></td>
                <td><div className="ops-actions">
                  <button className="ops-btn" type="button" onClick={() => setReceipt(p)}><T>Receipt</T></button>
                  {p.status === "posted" && <button className="ops-btn danger" type="button" onClick={() => reverse(p)}><T>Reverse</T></button>}
                </div></td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function Statement({ vendors }) {
  const { request } = useApi();
  const { role } = useAuth();
  const canCreateLogin = role === "owner" || role === "manager";
  const [vendor, setVendor] = useState("");
  const now = new Date();
  const [range, setRange] = useState([iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso()]);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    if (!vendor) return;
    request(`vendors/${vendor}/statement?from=${range[0]}&to=${range[1]}`).then((d) => { setData(d); setError(""); }).catch((e) => setError(e.message));
  }, [request, vendor, range]);

  useEffect(() => { load(); }, [load]);

  const createLogin = async () => {
    const phone = window.prompt("Vendor mobile number (10 digits)", vendors.find((v) => `${v.id}` === vendor)?.phone || "");
    if (!phone) return;
    const password = window.prompt("Set a password for the vendor (at least 8 characters)");
    if (!password) return;
    try {
      await request(`vendors/${vendor}/portal-login`, { method: "POST", body: JSON.stringify({ phone, password }) });
      window.alert("Login created. The vendor can now sign in and see their milk, statement and payments.");
    } catch (e) { setError(e.message); }
  };

  return (
    <section className="ops-panel">
      <div className="ops-toolbar">
        <label><T>Vendor</T><select value={vendor} onChange={(e) => setVendor(e.target.value)}><option value="">Choose…</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
        <label><T>From</T><input type="date" value={range[0]} onChange={(e) => setRange([e.target.value, range[1]])} /></label>
        <label><T>To</T><input type="date" value={range[1]} onChange={(e) => setRange([range[0], e.target.value])} /></label>
        {data && <button className="ops-btn" type="button" onClick={() => window.print()}><T>Print statement</T></button>}
        {vendor && canCreateLogin && <button className="ops-btn" type="button" onClick={createLogin}><T>Give vendor a login</T></button>}
        {data && <ExportCsv filename={`vendor-statement-${vendor}-${range[0]}-to-${range[1]}`} />}
      </div>
      {error && <p className="ops-notice error">{error}</p>}
      {!vendor && <p className="ops-empty"><T>Choose a vendor to see milk supplied, quality, payments and balance for the dates.</T></p>}
      {data && (
        <>
          <h2>{data.vendor} · {data.start} <T>to</T> {data.end}</h2>
          <section className="ops-cards">
            <article><span><T>Milk supplied</T></span><b>{data.summary.quantity} L</b></article>
            <article><span><T>Avg fat / SNF</T></span><b>{data.summary.avg_fat}% / {data.summary.avg_snf}%</b></article>
            <article><span><T>Purchase value</T></span><b>{rupees(data.summary.purchase_value)}</b></article>
            <article><span><T>Balance now</T></span><b>{rupees(data.balance)}</b></article>
          </section>
          <table className="ops-table">
            <thead><tr><th><T>Date</T></th><th><T>Details</T></th><th className="num"><T>Payable</T></th><th className="num"><T>Paid</T></th><th className="num"><T>Balance</T></th></tr></thead>
            <tbody>
              <tr><td>—</td><td><T>Opening balance</T></td><td /><td /><td className="num">{rupees(data.opening)}</td></tr>
              {data.rows.map((r) => <tr key={r.id}><td>{r.date}</td><td>{r.description}</td><td className="num">{Number(r.payable) ? rupees(r.payable) : ""}</td><td className="num">{Number(r.paid) ? rupees(r.paid) : ""}</td><td className="num">{rupees(r.balance)}</td></tr>)}
            </tbody>
            <tfoot><tr><td colSpan={4}><T>Closing balance</T></td><td className="num">{rupees(data.closing)}</td></tr></tfoot>
          </table>
        </>
      )}
    </section>
  );
}

export default function Procurement() {
  const { role } = useAuth();
  const full = role === "owner" || role === "manager";
  const money = full || role === "accountant";
  const tabs = [
    ...(full || role === "collection" ? [{ id: "entry", label: "Quick milk entry" }] : []),
    { id: "rules", label: "Rate rules" },
    ...(money ? [{ id: "payments", label: "Vendor payments" }, { id: "statement", label: "Vendor statement" }] : []),
  ];
  const [tab, setTab] = useState(tabs[0].id);
  const { data: vendors } = useApiList("vendors");

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow"><T>MILK PROCUREMENT</T></p>
          <h1><T>Procurement</T></h1>
          <p><T>Fast milk entry with automatic rates, rate rules, vendor payments and statements.</T></p>
        </div>
      </header>
      <nav className="ops-tabs" aria-label="Procurement sections">
        {tabs.map((t) => <button key={t.id} type="button" className={tab === t.id ? "active" : ""} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}><T>{t.label}</T></button>)}
      </nav>
      {tab === "entry" && <QuickEntry vendors={vendors} />}
      {tab === "rules" && <RateRules vendors={vendors} canEdit={full} />}
      {tab === "payments" && <VendorPayments vendors={vendors} />}
      {tab === "statement" && <Statement vendors={vendors} />}
    </main>
  );
}
