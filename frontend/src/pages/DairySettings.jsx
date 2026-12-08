import T from "../i18n/T";
import { useEffect, useState } from "react";
import { useApi } from "../api";
import "./Ops.css";

const LANGUAGES = [["en", "English"], ["hi", "हिन्दी Hindi"], ["gu", "ગુજરાતી Gujarati"], ["mr", "मराठी Marathi"]];

export default function DairySettings() {
  const { request } = useApi();
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState({ text: "", error: false });

  useEffect(() => {
    request("dairy").then(setForm).catch((error) => setNotice({ text: error.message, error: true }));
  }, [request]);

  const save = async (event) => {
    event.preventDefault();
    try {
      const { name, phone, email, address, logo_url, gst_number, timezone, default_language, invoice_prefix, payment_due_days, request_cutoff_hour } = form;
      setForm(await request("dairy", {
        method: "PATCH",
        body: JSON.stringify({ name, phone, email, address, logo_url, gst_number, timezone, default_language, invoice_prefix, payment_due_days, request_cutoff_hour }),
      }));
      setNotice({ text: "Settings saved.", error: false });
    } catch (error) {
      setNotice({ text: error.message, error: true });
    }
  };

  const field = (key, label, props = {}) => (
    <label>{label}<input value={form[key] ?? ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} /></label>
  );

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow"><T>SETTINGS</T></p>
          <h1><T>Dairy profile</T></h1>
          <p><T>Business details printed on bills, and default settings for your dairy.</T></p>
        </div>
      </header>
      {notice.text && <p className={`ops-notice${notice.error ? " error" : ""}`} role="status">{notice.text}</p>}
      {!form ? <p className="ops-empty"><T>Loading…</T></p> : (
        <>
          <section className="ops-cards">
            <article><span><T>Plan</T></span><b style={{ textTransform: "capitalize" }}>{form.plan}</b></article>
            <article><span><T>Plan valid till</T></span><b>{form.subscription_ends_on || "No end date"}</b></article>
            <article><span><T>Status</T></span><b>{form.is_active ? "Active" : "Suspended"}</b></article>
          </section>
          <section className="ops-panel">
            <form className="ops-form" onSubmit={save}>
              {field("name", "Dairy name", { required: true })}
              {field("phone", "Phone")}
              {field("email", "Email", { type: "email" })}
              {field("address", "Address")}
              {field("gst_number", "GST number")}
              {field("logo_url", "Logo URL", { type: "url" })}
              {field("timezone", "Time zone")}
              <label><T>Default language</T><select value={form.default_language} onChange={(e) => setForm({ ...form, default_language: e.target.value })}>
                {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></label>
              {field("invoice_prefix", "Bill number prefix", { pattern: "[A-Z0-9]{1,10}", title: "1-10 capital letters or digits" })}
              {field("payment_due_days", "Days to pay a bill", { type: "number", min: 0, max: 90 })}
              {field("request_cutoff_hour", "Customer requests for tomorrow close at (hour, 0-23)", { type: "number", min: 0, max: 23 })}
              <button className="ops-btn primary" type="submit"><T>Save settings</T></button>
            </form>
          </section>
        </>
      )}
    </main>
  );
}
