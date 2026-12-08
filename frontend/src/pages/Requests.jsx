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
          <p className="ops-eyebrow">CUSTOMERS</p>
          <h1>Customer requests</h1>
          <p>Pauses, quantity changes, extra items, address changes and complaints. Nothing changes until approved.</p>
        </div>
      </header>
      {(notice || error) && <p className="ops-notice" role="status">{notice || error}</p>}
      <section className="ops-panel">
        {loading ? <p className="ops-empty">Loading…</p> : items.length === 0 ? <p className="ops-empty">No requests yet.</p> : (
          <table className="ops-table">
            <thead><tr><th>Customer</th><th>Request</th><th>Details</th><th>Dates</th><th>Message</th><th>Status</th><th>Reply</th>{canDecide && <th>Actions</th>}</tr></thead>
            <tbody>{items.map((r) => (
              <tr key={r.id}>
                <td>{r.customer_name}</td><td>{KINDS[r.kind]}</td>
                <td>{[r.product_name || r.subscription_name, r.quantity && `× ${r.quantity}`].filter(Boolean).join(" ") || "—"}</td>
                <td>{r.from_date ? `${r.from_date}${r.to_date ? ` → ${r.to_date}` : ""}` : "—"}</td>
                <td>{r.message || "—"}</td>
                <td><span className={`ops-pill ${r.status === "approved" ? "good" : r.status === "pending" ? "warn" : "bad"}`}>{r.status}</span></td>
                <td>{r.response || "—"}</td>
                {canDecide && <td>{r.status === "pending" && <div className="ops-actions">
                  <button className="ops-btn primary" type="button" onClick={() => decide(r, true)}>Approve</button>
                  <button className="ops-btn danger" type="button" onClick={() => decide(r, false)}>Reject</button>
                </div>}</td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </main>
  );
}
