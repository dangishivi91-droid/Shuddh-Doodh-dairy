import T from "../i18n/T";
import { useState } from "react";
import { useApi, useApiList } from "../api";
import ExportCsv from "./ExportCsv";

const iso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function PriceRules({ customers, products, canEdit }) {
  const { request } = useApi();
  const { data: rules, reload } = useApiList("price-rules");
  const [notice, setNotice] = useState("");
  const blank = { product: "", rate: "", customer: "", route: "", area: "", min_quantity: "", effective_from: iso(), effective_to: "" };
  const [form, setForm] = useState(blank);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const save = async (event) => {
    event.preventDefault();
    try {
      await request("price-rules", {
        method: "POST",
        body: JSON.stringify({ ...form, customer: form.customer || null, min_quantity: form.min_quantity || 0, effective_to: form.effective_to || null }),
      });
      setForm(blank);
      setNotice("Price saved. It applies to deliveries created from now on.");
      reload();
    } catch (error) { setNotice(error.message); }
  };

  const toggle = async (rule) => {
    try {
      await request(`price-rules/${rule.id}`, { method: "PATCH", body: JSON.stringify({ is_active: !rule.is_active }) });
      reload();
    } catch (error) { setNotice(error.message); }
  };

  return (
    <>
      {notice && <p className="ops-notice" role="status">{notice}</p>}
      {canEdit && (
        <section className="ops-panel">
          <h2><T>New special price</T></h2>
          <p className="ops-hint"><T>A customer price beats a route price, which beats an area price. Old bills and deliveries never change.</T></p>
          <form className="ops-form" onSubmit={save}>
            <label><T>Product</T><select required value={form.product} onChange={set("product")}>
              <option value="">Choose…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} (₹{p.sale_rate})</option>)}
            </select></label>
            <label><T>Rate</T><input required type="number" min="0.01" step="0.01" value={form.rate} onChange={set("rate")} /></label>
            <label><T>Customer (optional)</T><select value={form.customer} onChange={set("customer")}>
              <option value="">All</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
            <label><T>Route (optional)</T><input value={form.route} onChange={set("route")} /></label>
            <label><T>Area (optional)</T><input value={form.area} onChange={set("area")} /></label>
            <label><T>Bulk: from quantity</T><input type="number" min="0" step="0.25" value={form.min_quantity} onChange={set("min_quantity")} /></label>
            <label><T>Starts</T><input required type="date" value={form.effective_from} onChange={set("effective_from")} /></label>
            <label><T>Ends (optional)</T><input type="date" value={form.effective_to} onChange={set("effective_to")} /></label>
            <button className="ops-btn primary" type="submit"><T>Save price</T></button>
          </form>
        </section>
      )}
      <section className="ops-panel">
        <h2><T>Special prices</T></h2>
        <ExportCsv filename="special-prices" />
        {rules.length === 0 ? <p className="ops-empty"><T>No special prices. Everyone pays the product selling price.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Product</T></th><th className="num"><T>Rate</T></th><th><T>For</T></th><th className="num"><T>From qty</T></th><th><T>Dates</T></th><th><T>Status</T></th>{canEdit && <th><T>Actions</T></th>}</tr></thead>
            <tbody>{rules.map((r) => (
              <tr key={r.id}>
                <td>{r.product_name}</td><td className="num">{r.rate}</td>
                <td>{[r.customer_name, r.route && `Route ${r.route}`, r.area && `Area ${r.area}`].filter(Boolean).join(", ") || "Everyone"}</td>
                <td className="num">{r.min_quantity}</td><td>{r.effective_from}{r.effective_to ? ` → ${r.effective_to}` : " onwards"}</td>
                <td><span className={`ops-pill ${r.is_active ? "good" : "bad"}`}>{r.is_active ? "On" : "Off"}</span></td>
                {canEdit && <td><button className="ops-btn" type="button" onClick={() => toggle(r)}>{r.is_active ? "Switch off" : "Switch on"}</button></td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
