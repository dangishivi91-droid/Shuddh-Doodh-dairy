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
      <h2>Payment reminders</h2>
      <p className="ops-hint">For bills past the due date. The same bill is reminded at most once in 7 days. Reminders appear inside the app only.</p>
      <button className="ops-btn primary" type="button" disabled={busy} onClick={send}>Send due reminders</button>
      {(message || error) && <p className="ops-notice" role="status">{message || error}</p>}
      {data.length === 0 ? <p className="ops-empty">No reminders yet.</p> : (
        <table className="ops-table">
          <thead><tr><th>Date</th><th>Customer</th><th>Phone</th><th>Bill</th><th className="num">Due</th><th>How</th></tr></thead>
          <tbody>{data.map((r) => (
            <tr key={r.id}><td>{r.sent_on}</td><td>{r.customer_name}</td><td>{r.phone || "—"}</td><td>{r.invoice_number}</td><td className="num">₹{r.amount}</td><td>{r.channel === "in_app" ? "In-app" : "No login: phone them"}</td></tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}
