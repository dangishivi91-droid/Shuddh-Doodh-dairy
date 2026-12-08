import T from "../i18n/T";
import { useState } from "react";
import { useApi, useApiList } from "../api";
import { useAuth } from "../context/AuthContext";
import "./Ops.css";

const KINDS = {
  pause: "Pause delivery", quantity: "Change daily quantity", extra: "Extra product",
  address: "Change address", complaint: "Complaint",
};

export default function Requests() {
  const { request } = useApi();
  const { role } = useAuth();
  const { data: items, loading, error, reload } = useApiList("service-requests");
  const [notice, setNotice] = useState("");
  const canDecide = role === "owner" || role === "manager";

  const decide = async (item, approve) => {
    const response = window.prompt(approve ? "Reply to the customer (optional)" : "Why is it rejected?", "");
    if (response === null) return;
    try {
      await request(`service-requests/${item.id}/decide`, { method: "POST", body: JSON.stringify({ approve, response }) });
      setNotice(approve ? "Approved and applied." : "Rejected.");
      reload();
    } catch (requestError) { setNotice(requestError.message); }
  };

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow"><T>CUSTOMERS</T></p>
          <h1><T>Customer requests</T></h1>
          <p><T>Pauses, quantity changes, extra items, address changes and complaints. Nothing changes until approved.</T></p>
        </div>
      </header>
      {(notice || error) && <p className="ops-notice" role="status">{notice || error}</p>}
      <section className="ops-panel">
        {loading ? <p className="ops-empty"><T>Loading…</T></p> : items.length === 0 ? <p className="ops-empty"><T>No requests yet.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Customer</T></th><th><T>Request</T></th><th><T>Details</T></th><th><T>Dates</T></th><th><T>Message</T></th><th><T>Status</T></th><th><T>Reply</T></th>{canDecide && <th><T>Actions</T></th>}</tr></thead>
            <tbody>{items.map((r) => (
              <tr key={r.id}>
                <td>{r.customer_name}</td><td>{KINDS[r.kind]}</td>
                <td>{[r.product_name || r.subscription_name, r.quantity && `× ${r.quantity}`].filter(Boolean).join(" ") || "—"}</td>
                <td>{r.from_date ? `${r.from_date}${r.to_date ? ` → ${r.to_date}` : ""}` : "—"}</td>
                <td>{r.message || "—"}</td>
                <td><span className={`ops-pill ${r.status === "approved" ? "good" : r.status === "pending" ? "warn" : "bad"}`}>{r.status}</span></td>
                <td>{r.response || "—"}</td>
                {canDecide && <td>{r.status === "pending" && <div className="ops-actions">
                  <button className="ops-btn primary" type="button" onClick={() => decide(r, true)}><T>Approve</T></button>
                  <button className="ops-btn danger" type="button" onClick={() => decide(r, false)}><T>Reject</T></button>
                </div>}</td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </main>
  );
}
