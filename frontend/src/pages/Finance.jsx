import T from "../i18n/T";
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
          <p className="ops-eyebrow"><T>OLD RECORDS</T></p>
          <h1><T>Old finance entries</T></h1>
          <p><T>Entries made before billing and accounts were added. They are kept for reference and are not part of current balances.</T></p>
        </div>
      </header>
      <section className="ops-panel">
        <p><T>Enter new records here:</T> <Link to="/billing"><T>customer bills and payments</T></Link>, <Link to="/procurement"><T>vendor payments</T></Link>, <Link to="/accounts"><T>expenses and daily closing</T></Link>.</p>
        {error && <p className="ops-notice error">{error}</p>}
        {loading ? <p className="ops-empty"><T>Loading…</T></p> : data.length === 0 ? <p className="ops-empty"><T>No old entries.</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Date</T></th><th><T>Type</T></th><th><T>Party</T></th><th><T>Method</T></th><th className="num"><T>Amount</T></th></tr></thead>
            <tbody>{data.map((item) => (
              <tr key={item.id}><td>{item.date}</td><td>{item.transaction_type}</td><td>{item.party}</td><td>{item.method || "—"}</td><td className="num">{money(item.amount)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </main>
  );
}
