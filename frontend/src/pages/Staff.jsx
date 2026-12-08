import { useState } from "react";
import { useApi, useApiList } from "../api";
import { useAuth } from "../context/AuthContext";
import T from "../i18n/T";
import "./Ops.css";

const ROLES = [["manager", "Manager"], ["accountant", "Accountant"], ["collection", "Collection operator"], ["delivery", "Delivery staff"]];
const MODULES = ["customers", "vendors", "procurement", "deliveries", "requests", "billing", "payments", "rates", "inventory", "expenses", "reports"];
const ACTIONS = ["view", "create", "edit", "approve", "void"];
const BLANK = { name: "", phone: "", role: "delivery", password: "" };

function Permissions({ person, onSave }) {
  const [denied, setDenied] = useState(new Set(person.denied_actions));
  const [routes, setRoutes] = useState(person.assigned_routes.join(", "));
  const toggle = (key) => {
    const next = new Set(denied);
    if (next.has(key)) next.delete(key); else next.add(key);
    setDenied(next);
  };
  return (
    <section className="ops-panel">
      <h2><T>Permissions of</T> {person.name}</h2>
      <p className="ops-hint"><T>A tick means allowed, as far as the role allows it. Untick to switch an action off.</T></p>
      <table className="ops-table">
        <thead><tr><th><T>Area</T></th>{ACTIONS.map((a) => <th key={a}><T>{a}</T></th>)}</tr></thead>
        <tbody>{MODULES.map((m) => (
          <tr key={m}><td><T>{m}</T></td>{ACTIONS.map((a) => (
            <td key={a}><input type="checkbox" aria-label={`${m} ${a}`} checked={!denied.has(`${m}.${a}`)} onChange={() => toggle(`${m}.${a}`)} /></td>
          ))}</tr>
        ))}</tbody>
      </table>
      {person.role === "delivery" && (
        <label><T>Assigned routes (comma separated; empty = all)</T><input value={routes} onChange={(e) => setRoutes(e.target.value)} /></label>
      )}
      <button className="ops-btn primary" type="button" onClick={() => onSave({ denied_actions: [...denied], assigned_routes: routes.split(",").map((r) => r.trim()).filter(Boolean) })}><T>Save permissions</T></button>
    </section>
  );
}

export default function Staff() {
  const { request } = useApi();
  const { role } = useAuth();
  const { data: staff, error, reload } = useApiList("auth/staff");
  const [form, setForm] = useState(BLANK);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(null);

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const send = async (path, method, body, done) => {
    try {
      await request(path, { method, body: JSON.stringify(body) });
      setMessage(done);
      await reload();
      return true;
    } catch (requestError) {
      setMessage(requestError.message);
      return false;
    }
  };

  const add = async (event) => {
    event.preventDefault();
    if (await send("auth/staff", "POST", form, "Staff login created.")) setForm(BLANK);
  };

  const resetPassword = (person) => {
    const password = window.prompt(`New password for ${person.name} (at least 8 characters)`);
    if (password) send(`auth/staff/${person.id}`, "PATCH", { password }, "Password changed.");
  };

  const mayChange = (person) => person.role !== "owner" && (role === "owner" || person.role !== "manager");
  const person = staff.find((s) => s.id === editing);

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow"><T>PEOPLE</T></p>
          <h1><T>Staff logins</T></h1>
          <p><T>Create logins, switch them off, set permissions and delivery routes.</T></p>
        </div>
      </header>
      {(message || error) && <p className="ops-notice" role="status">{message || error}</p>}
      <section className="ops-panel">
        <h2><T>New staff login</T></h2>
        <form className="ops-form" onSubmit={add}>
          <label><T>Name</T><input required value={form.name} onChange={set("name")} /></label>
          <label><T>Mobile Number</T><input required type="tel" value={form.phone} onChange={set("phone")} /></label>
          <label><T>Role</T><select value={form.role} onChange={set("role")}>{ROLES.filter(([v]) => v !== "manager" || role === "owner").map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label><T>Password</T><input required type="password" minLength={8} autoComplete="new-password" value={form.password} onChange={set("password")} /></label>
          <button className="ops-btn primary" type="submit"><T>Create login</T></button>
        </form>
      </section>
      <section className="ops-panel">
        <h2><T>Staff</T></h2>
        <table className="ops-table">
          <thead><tr><th><T>Name</T></th><th><T>Phone</T></th><th><T>Role</T></th><th><T>Status</T></th><th><T>Actions</T></th></tr></thead>
          <tbody>{staff.map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td><td>{s.phone}</td><td>{s.role}</td><td><T>{s.is_active ? "Active" : "Off"}</T></td>
              <td>{mayChange(s) && (
                <div className="ops-actions">
                  <button className="ops-btn" type="button" onClick={() => setEditing(s.id)}><T>Permissions</T></button>
                  <button className="ops-btn" type="button" onClick={() => resetPassword(s)}><T>Set password</T></button>
                  <button className="ops-btn danger" type="button" onClick={() => send(`auth/staff/${s.id}`, "PATCH", { is_active: !s.is_active }, "Saved.")}><T>{s.is_active ? "Switch off" : "Switch on"}</T></button>
                </div>
              )}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      {person && <Permissions key={person.id} person={person} onSave={(body) => send(`auth/staff/${person.id}`, "PATCH", body, "Permissions saved.")} />}
    </main>
  );
}
