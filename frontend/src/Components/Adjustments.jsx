import { useState } from "react";
import { useApi, useApiList } from "../api";
import T from "../i18n/T";
import "../pages/Ops.css";

const KINDS = [["credit", "Credit note"], ["debit", "Extra charge"], ["refund", "Refund"], ["late_fee", "Late fee"]];
const BLANK = { customer: "", kind: "credit", invoice: "", amount: "", method: "cash", reason: "" };

export default function Adjustments({ customers }) {
  const { request } = useApi();
  const { data, error, reload } = useApiList("adjustments");
  const { data: invoices, reload: reloadInvoices } = useApiList("invoices");
  const [form, setForm] = useState(BLANK);
  const [message, setMessage] = useState("");
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const open = invoices.filter((i) => String(i.customer) === form.customer && i.status !== "void");

  const run = async (path, body, done) => {
    try {
      await request(path, { method: "POST", body: JSON.stringify(body) });
      setMessage(done);
      await Promise.all([reload(), reloadInvoices()]);
      return true;
    } catch (requestError) {
      setMessage(requestError.message);
      return false;
    }
  };

  const save = async (event) => {
    event.preventDefault();
    const body = {
      customer: form.customer, kind: form.kind, amount: form.amount, reason: form.reason,
      invoice: form.invoice || null, method: form.kind === "refund" ? form.method : "",
    };
    if (await run("adjustments", body, "Saved.")) setForm(BLANK);
  };

  const reverse = (item) => {
    const reason = window.prompt(`Reason for reversing ${item.number}`);
    if (reason) run(`adjustments/${item.id}/reverse`, { reason }, "Reversed.");
  };

  return (
    <>
      {(message || error) && <p className="ops-notice" role="status">{message || error}</p>}
      <section className="ops-panel">
        <h2><T>Credit note, charge or refund</T></h2>
        <p className="ops-hint"><T>A credit note lowers what the customer owes. A refund returns unused advance money. Nothing is deleted; mistakes are reversed.</T></p>
        <form className="ops-form" onSubmit={save}>
          <label><T>Customer</T><select required value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value, invoice: "" })}><option value="">Choose…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label><T>Type</T><select value={form.kind} onChange={set("kind")}>{KINDS.filter(([v]) => v !== "late_fee").map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          {form.kind === "credit" && <label><T>Against bill (optional)</T><select value={form.invoice} onChange={set("invoice")}><option value="">—</option>{open.map((i) => <option key={i.id} value={i.id}>{`${i.number} (due ₹${i.due})`}</option>)}</select></label>}
          {form.kind === "refund" && <label><T>Returned by</T><select value={form.method} onChange={set("method")}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="cheque">Cheque</option></select></label>}
          <label><T>Amount (₹)</T><input required type="number" min="0.01" step="0.01" value={form.amount} onChange={set("amount")} /></label>
          <label><T>Reason</T><input required maxLength={255} value={form.reason} onChange={set("reason")} /></label>
          <button className="ops-btn primary" type="submit"><T>Save</T></button>
        </form>
      </section>
      <section className="ops-panel">
        <h2><T>Adjustments</T></h2>
        {data.length === 0 ? <p className="ops-empty"><T>No adjustments yet.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Number</T></th><th><T>Date</T></th><th><T>Customer</T></th><th><T>Type</T></th><th><T>Bill</T></th><th><T>Reason</T></th><th className="num"><T>Amount</T></th><th><T>Status</T></th><th /></tr></thead>
            <tbody>{data.map((a) => (
              <tr key={a.id}>
                <td>{a.number}</td><td>{a.date}</td><td>{a.customer_name}</td><td><T>{KINDS.find(([v]) => v === a.kind)?.[1] || a.kind}</T></td><td>{a.invoice_number || "—"}</td><td>{a.reason}</td><td className="num">₹{a.amount}</td><td>{a.status}</td>
                <td>{a.status === "posted" && <button className="ops-btn danger" type="button" onClick={() => reverse(a)}><T>Reverse</T></button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
