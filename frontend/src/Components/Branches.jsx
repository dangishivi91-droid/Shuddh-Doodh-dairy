import T from "../i18n/T";
import { useCallback, useEffect, useState } from "react";
import { useApi, useApiList } from "../api";
import "../pages/Ops.css";

const qty = (value) => Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const BLANK = { product: "", from_location: "", to_location: "", quantity: "", note: "" };

// Stock held at branches. Deliveries, collections and production use the main location.
export default function Branches({ products, canEdit }) {
  const { request } = useApi();
  const { data: transfers, reload: reloadTransfers } = useApiList("stock-transfers");
  const [stock, setStock] = useState({ locations: [], rows: [] });
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [form, setForm] = useState(BLANK);

  const loadStock = useCallback(() => request("reports/location-stock")
    .then(setStock)
    .catch((error) => setMessage(error.message)), [request]);

  useEffect(() => { loadStock(); }, [loadStock]);

  const run = async (path, body, done) => {
    try {
      await request(path, { method: "POST", body: JSON.stringify(body) });
      setMessage(done);
      await Promise.all([loadStock(), reloadTransfers()]);
      return true;
    } catch (error) {
      setMessage(error.message);
      return false;
    }
  };

  const addLocation = async (event) => {
    event.preventDefault();
    if (await run("stock-locations", { name }, "Location added.")) setName("");
  };

  const send = async (event) => {
    event.preventDefault();
    const body = { ...form, from_location: form.from_location || null, to_location: form.to_location || null };
    if (await run("stock-transfers", body, "Stock moved.")) setForm(BLANK);
  };

  const reverse = (item) => {
    const reason = window.prompt("Reason for reversing this transfer");
    if (reason) run(`stock-transfers/${item.id}/reverse`, { reason }, "Transfer reversed.");
  };

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const places = <><option value="">Main</option>{stock.locations.filter((l) => l.is_active).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</>;

  return (
    <>
      {message && <p className="ops-notice" role="status">{message}</p>}
      {canEdit && (
        <section className="ops-panel">
          <h2><T>Move stock</T></h2>
          <form className="ops-form" onSubmit={send}>
            <label><T>Product</T><select required value={form.product} onChange={set("product")}><option value="">Choose…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label><T>From</T><select value={form.from_location} onChange={set("from_location")}>{places}</select></label>
            <label><T>To</T><select value={form.to_location} onChange={set("to_location")}>{places}</select></label>
            <label><T>Quantity</T><input required type="number" min="0.01" step="0.01" value={form.quantity} onChange={set("quantity")} /></label>
            <label><T>Note</T><input value={form.note} maxLength={255} onChange={set("note")} /></label>
            <button className="ops-btn primary" type="submit"><T>Move</T></button>
          </form>
          <form className="ops-form" onSubmit={addLocation}>
            <label><T>New branch / location</T><input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <button className="ops-btn" type="submit"><T>Add location</T></button>
          </form>
        </section>
      )}
      <section className="ops-panel">
        <h2><T>Stock by location</T></h2>
        <table className="ops-table">
          <thead><tr><th><T>Product</T></th><th className="num"><T>Main</T></th>{stock.locations.map((l) => <th key={l.id} className="num">{l.name}</th>)}<th className="num"><T>Total</T></th></tr></thead>
          <tbody>{stock.rows.map((row) => (
            <tr key={row.product}><td>{row.product} ({row.unit})</td><td className="num">{qty(row.main)}</td>{stock.locations.map((l) => <td key={l.id} className="num">{qty(row.branches[l.id] || 0)}</td>)}<td className="num">{qty(row.total)}</td></tr>
          ))}</tbody>
        </table>
      </section>
      <section className="ops-panel">
        <h2><T>Transfers</T></h2>
        {transfers.length === 0 ? <p className="ops-empty"><T>No transfers yet.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Date</T></th><th><T>Product</T></th><th><T>From</T></th><th><T>To</T></th><th className="num"><T>Quantity</T></th><th><T>Status</T></th>{canEdit && <th />}</tr></thead>
            <tbody>{transfers.map((t) => (
              <tr key={t.id}><td>{t.date}</td><td>{t.product_name}</td><td>{t.from_name}</td><td>{t.to_name}</td><td className="num">{qty(t.quantity)}</td><td>{t.status}</td>
                {canEdit && <td>{t.status === "posted" && <button className="ops-btn danger" type="button" onClick={() => reverse(t)}><T>Reverse</T></button>}</td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
