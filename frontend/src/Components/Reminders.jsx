import T from "../i18n/T";
import { useState } from "react";
import { useApi, useApiList } from "../api";
import "../pages/Ops.css";

export default function Reminders() {
  const { request } = useApi();
  const { data, error, reload } = useApiList("payment-reminders");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: owing } = useApiList("reports/ageing");
  const [chosen, setChosen] = useState([]);
  const toggle = (id) => setChosen(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  const send = async () => {
    setBusy(true);
    try {
      const result = await request("payment-reminders/send", {
        method: "POST",
        body: JSON.stringify(chosen.length ? { customers: chosen } : {}),
      });
      setMessage(`${result.sent} reminder(s) recorded. ${result.without_login} customer(s) have no login, so please phone them.`);
      await reload();
    } catch (requestError) {
      setMessage(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ops-panel">
      <h2><T>Payment reminders</T></h2>
      <p className="ops-hint"><T>Timing is set in Dairy profile. Choose customers, or choose nobody to remind everyone who is due. Reminders appear inside the app only.</T></p>
      {owing.length > 0 && (
        <fieldset style={{ border: 0, padding: 0, display: "flex", gap: 12, flexWrap: "wrap" }}>
          <legend><T>Customers who owe money</T></legend>
          {owing.map((r) => (
            <label key={r.customer_id}><input type="checkbox" checked={chosen.includes(r.customer_id)} onChange={() => toggle(r.customer_id)} /> {r.customer} (₹{r.balance})</label>
          ))}
        </fieldset>
      )}
      <button className="ops-btn primary" type="button" disabled={busy} onClick={send}><T>Send due reminders</T></button>
      {(message || error) && <p className="ops-notice" role="status">{message || error}</p>}
      {data.length === 0 ? <p className="ops-empty"><T>No reminders yet.</T></p> : (
        <table className="ops-table">
          <thead><tr><th><T>Date</T></th><th><T>Customer</T></th><th><T>Phone</T></th><th><T>Bill</T></th><th className="num"><T>Due</T></th><th><T>How</T></th></tr></thead>
          <tbody>{data.map((r) => (
            <tr key={r.id}><td>{r.sent_on}</td><td>{r.customer_name}</td><td>{r.phone || "—"}</td><td>{r.invoice_number}</td><td className="num">₹{r.amount}</td><td>{r.channel === "in_app" ? "In-app" : "No login: phone them"}</td></tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}
