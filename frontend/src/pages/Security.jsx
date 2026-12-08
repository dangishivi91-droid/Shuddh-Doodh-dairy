import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi, useApiList } from "../api";
import { homeFor, useAuth } from "../context/AuthContext";
import T from "../i18n/T";
import "./Ops.css";

// Every role: change own password and see where the account is signed in.
export default function Security() {
  const { request } = useApi();
  const { user, replaceToken } = useAuth();
  const { data: devices, reload } = useApiList("auth/sessions");
  const [form, setForm] = useState({ old_password: "", new_password: "" });
  const [message, setMessage] = useState("");

  const changePassword = async (event) => {
    event.preventDefault();
    try {
      const data = await request("auth/change-password", { method: "POST", body: JSON.stringify(form) });
      replaceToken(data.token);
      setForm({ old_password: "", new_password: "" });
      setMessage("Password changed. Other devices have been signed out.");
      await reload();
    } catch (error) {
      setMessage(error.message);
    }
  };

  const signOutOthers = async () => {
    try {
      const data = await request("auth/sessions", { method: "DELETE" });
      setMessage(data.message);
      await reload();
    } catch (error) {
      setMessage(error.message);
    }
  };

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow"><T>ACCOUNT</T></p>
          <h1><T>Password and devices</T></h1>
          <p><Link to={homeFor(user?.role)}><T>← Back</T></Link></p>
        </div>
      </header>
      {message && <p className="ops-notice" role="status">{message}</p>}
      <section className="ops-panel">
        <h2><T>Change password</T></h2>
        <form className="ops-form" onSubmit={changePassword}>
          <label><T>Current password</T><input type="password" required autoComplete="current-password" value={form.old_password} onChange={(e) => setForm({ ...form, old_password: e.target.value })} /></label>
          <label><T>New password</T><input type="password" required minLength={8} autoComplete="new-password" value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} /></label>
          <button className="ops-btn primary" type="submit"><T>Change password</T></button>
        </form>
        <p className="ops-hint"><T>Forgot it? Sign out, then use "Forgot password?" on the sign-in screen.</T></p>
      </section>
      <section className="ops-panel">
        <h2><T>Signed-in devices</T></h2>
        <table className="ops-table">
          <thead><tr><th><T>Device</T></th><th><T>Signed in</T></th><th><T>Last used</T></th></tr></thead>
          <tbody>{devices.map((d) => (
            <tr key={d.id}><td>{d.device || "—"}{d.current ? " (this device)" : ""}</td><td>{new Date(d.signed_in).toLocaleString("en-IN")}</td><td>{new Date(d.last_used).toLocaleString("en-IN")}</td></tr>
          ))}</tbody>
        </table>
        {devices.length > 1 && <button className="ops-btn" type="button" onClick={signOutOthers}><T>Sign out other devices</T></button>}
      </section>
    </main>
  );
}
