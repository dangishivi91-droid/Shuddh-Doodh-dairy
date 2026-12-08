import T from "../i18n/T";
import { useState } from "react";
import { useApi, useApiList } from "../api";
import "../pages/Ops.css";

export default function Reminders() {
  const { request } = useApi();
  const { data, error, reload } = useApiList("payment-reminders");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      const result = await request("payment-reminders/send", { method: "POST" });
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
      <p className="ops-hint"><T>For bills past the due date. The same bill is reminded at most once in 7 days. Reminders appear inside the app only.</T></p>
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
