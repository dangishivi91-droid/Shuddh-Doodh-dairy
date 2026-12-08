import { Link } from "react-router-dom";
import { useApiList } from "../api";
import "./Ops.css";

const money = (value) => `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function Finance() {
  const { data, error, loading } = useApiList("transactions");
  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow">OLD RECORDS</p>
          <h1>Old finance entries</h1>
          <p>Entries made before billing and accounts were added. They are kept for reference and are not part of current balances.</p>
        </div>
      </header>
      <section className="ops-panel">
        <p>Enter new records here: <Link to="/billing">customer bills and payments</Link>, <Link to="/procurement">vendor payments</Link>, <Link to="/accounts">expenses and daily closing</Link>.</p>
        {error && <p className="ops-notice error">{error}</p>}
        {loading ? <p className="ops-empty">Loading…</p> : data.length === 0 ? <p className="ops-empty">No old entries.</p> : (
          <table className="ops-table">
            <thead><tr><th>Date</th><th>Type</th><th>Party</th><th>Method</th><th className="num">Amount</th></tr></thead>
            <tbody>{data.map((item) => (
              <tr key={item.id}><td>{item.date}</td><td>{item.transaction_type}</td><td>{item.party}</td><td>{item.method || "—"}</td><td className="num">{money(item.amount)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </main>
  );
}
