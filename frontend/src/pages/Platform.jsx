import T from "../i18n/T";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApi, useApiList } from "../api";
import { useAuth } from "../context/AuthContext";
import "./Ops.css";

const PLANS = ["trial", "basic", "pro"];

export default function Platform() {
  const { request } = useApi();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { data: dairies, reload, loading, error } = useApiList("platform/dairies");
  const blank = { name: "", phone: "", owner_name: "", owner_phone: "", owner_password: "", plan: "trial", subscription_ends_on: "" };
  const [form, setForm] = useState(blank);
  const [notice, setNotice] = useState({ text: "", error: false });

  const create = async (event) => {
    event.preventDefault();
    try {
      await request("platform/dairies", {
        method: "POST",
        body: JSON.stringify({ ...form, subscription_ends_on: form.subscription_ends_on || null }),
      });
      setForm(blank);
      setNotice({ text: "Dairy created. The owner can now sign in with their mobile number.", error: false });
      reload();
    } catch (err) {
      setNotice({ text: err.message, error: true });
    }
  };

  const patch = async (dairy, changes, message) => {
    try {
      await request(`platform/dairies/${dairy.id}`, { method: "PATCH", body: JSON.stringify(changes) });
      setNotice({ text: message, error: false });
      reload();
    } catch (err) {
      setNotice({ text: err.message, error: true });
    }
  };

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow"><T>SAAS SUPER ADMIN</T></p>
          <h1><T>Dairies on the platform</T></h1>
          <p><T>Onboard dairies, change plans and suspend or activate accounts.</T></p>
        </div>
        <button className="ops-btn" type="button" onClick={async () => { await logout(); navigate("/login"); }}><T>Sign out</T></button>
      </header>
      {notice.text && <p className={`ops-notice${notice.error ? " error" : ""}`} role="status">{notice.text}</p>}
      {error && <p className="ops-notice error">{error}</p>}

      <section className="ops-cards">
        <article><span><T>Dairies</T></span><b>{dairies.length}</b></article>
        <article><span><T>Active</T></span><b>{dairies.filter((d) => d.is_usable).length}</b></article>
        <article><span><T>Customers (all dairies)</T></span><b>{dairies.reduce((s, d) => s + d.customers, 0)}</b></article>
      </section>

      <section className="ops-panel">
        <h2><T>Onboard a new dairy</T></h2>
        <form className="ops-form" onSubmit={create}>
          <label><T>Dairy name</T><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label><T>Dairy phone</T><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          <label><T>Owner name</T><input required value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} /></label>
          <label><T>Owner mobile</T><input required type="tel" value={form.owner_phone} onChange={(e) => setForm({ ...form, owner_phone: e.target.value })} /></label>
          <label><T>Owner password</T><input required type="password" minLength={8} autoComplete="new-password" value={form.owner_password} onChange={(e) => setForm({ ...form, owner_password: e.target.value })} /></label>
          <label><T>Plan</T><select value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })}>{PLANS.map((p) => <option key={p}>{p}</option>)}</select></label>
          <label><T>Plan valid till</T><input type="date" value={form.subscription_ends_on} onChange={(e) => setForm({ ...form, subscription_ends_on: e.target.value })} /></label>
          <button className="ops-btn primary" type="submit"><T>Create dairy</T></button>
        </form>
      </section>

      <section className="ops-panel">
        <h2><T>All dairies</T></h2>
        {loading ? <p className="ops-empty"><T>Loading…</T></p> : (
          <table className="ops-table">
            <thead><tr><th><T>Dairy</T></th><th><T>Slug</T></th><th className="num"><T>Customers</T></th><th className="num"><T>Logins</T></th><th><T>Plan</T></th><th><T>Valid till</T></th><th><T>Status</T></th><th><T>Actions</T></th></tr></thead>
            <tbody>{dairies.map((d) => (
              <tr key={d.id}>
                <td>{d.name}</td><td>{d.slug}</td><td className="num">{d.customers}</td><td className="num">{d.members}</td>
                <td><select value={d.plan} onChange={(e) => patch(d, { plan: e.target.value }, `${d.name} moved to ${e.target.value} plan.`)}>{PLANS.map((p) => <option key={p}>{p}</option>)}</select></td>
                <td><input type="date" value={d.subscription_ends_on || ""} onChange={(e) => patch(d, { subscription_ends_on: e.target.value || null }, "Plan date updated.")} /></td>
                <td><span className={`ops-pill ${d.is_usable ? "good" : "bad"}`}>{d.is_usable ? "active" : d.is_active ? "expired" : "suspended"}</span></td>
                <td>{d.is_active
                  ? <button className="ops-btn danger" type="button" onClick={() => window.confirm(`Suspend ${d.name}? Their staff and customers will be blocked.`) && patch(d, { is_active: false }, `${d.name} suspended.`)}><T>Suspend</T></button>
                  : <button className="ops-btn" type="button" onClick={() => patch(d, { is_active: true }, `${d.name} activated.`)}><T>Activate</T></button>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </main>
  );
}
