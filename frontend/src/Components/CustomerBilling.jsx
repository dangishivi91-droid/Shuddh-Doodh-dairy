import { useState } from "react";
import { useApi } from "../api";
import T from "../i18n/T";
import "../pages/Ops.css";

// Billing choices of one customer. Only the owner or a manager can change the discount.
export default function CustomerBilling({ customer, onSaved }) {
  const { request } = useApi();
  const [form, setForm] = useState({
    billing_cycle: customer.billing_cycle,
    preferred_payment_method: customer.preferred_payment_method || "",
    discount_percent: customer.discount_percent,
  });
  const [message, setMessage] = useState("");
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const save = async (event) => {
    event.preventDefault();
    try {
      await request(`customers/${customer.id}`, { method: "PATCH", body: JSON.stringify(form) });
      setMessage("Saved.");
      await onSaved();
    } catch (error) {
      setMessage(error.message);
    }
  };

  return (
    <section className="ops-panel no-print">
      <h2><T>Billing settings</T></h2>
      {message && <p className="ops-notice" role="status">{message}</p>}
      <form className="ops-form" onSubmit={save}>
        <label><T>Billing cycle</T><select value={form.billing_cycle} onChange={set("billing_cycle")}><option value="weekly">Weekly</option><option value="fortnightly">Every 15 days</option><option value="monthly">Monthly</option></select></label>
        <label><T>Preferred payment method</T><select value={form.preferred_payment_method} onChange={set("preferred_payment_method")}><option value="">—</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="cheque">Cheque</option><option value="online">Online</option></select></label>
        <label><T>Discount (%)</T><input type="number" min="0" max="100" step="0.01" value={form.discount_percent} onChange={set("discount_percent")} /></label>
        <button className="ops-btn primary" type="submit"><T>Save</T></button>
      </form>
    </section>
  );
}
