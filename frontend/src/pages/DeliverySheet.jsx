import { useCallback, useEffect, useMemo, useState } from "react";
import { useApi } from "../api";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../i18n/LanguageContext";
import { enqueue, isNetworkError, readQueue, writeQueue } from "../utils/offlineQueue";
import "./Ops.css";

const DELIVERY_STATUSES = [
  "Pending", "Delivered", "Extra", "Not delivered", "Customer absent",
  "Skipped", "Returned", "Cancelled",
];

const QUICK = [
  { status: "Delivered", label: "✓ Delivered", tone: "primary" },
  { status: "Customer absent", label: "Absent", tone: "" },
  { status: "Not delivered", label: "Not delivered", tone: "danger" },
];

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function pillClass(status) {
  if (status === "Delivered" || status === "Extra") return "ops-pill good";
  if (status === "Pending") return "ops-pill warn";
  return "ops-pill bad";
}

export default function DeliverySheet() {
  const { request } = useApi();
  const { role, user } = useAuth();
  const owner = user?.id;
  const canOrder = role === "owner" || role === "manager";
  const [waiting, setWaiting] = useState(() => readQueue().filter((i) => i.owner === user?.id).length);
  const { t } = useLanguage();
  const [day, setDay] = useState(today());
  const [route, setRoute] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState({ text: "", error: false });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await request(`deliveries?date=${day}`));
    } catch (error) {
      setNotice({ text: error.message, error: true });
    } finally {
      setLoading(false);
    }
  }, [request, day]);

  useEffect(() => {
    let active = true;
    request(`deliveries?date=${day}`)
      .then((data) => { if (active) setRows(data); })
      .catch((error) => { if (active) setNotice({ text: error.message, error: true }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request, day]);

  const routes = useMemo(() => [...new Set(rows.map((r) => r.route).filter(Boolean))].sort(), [rows]);
  const visible = rows.filter((r) => (!route || r.route === route)
    && (!search || r.customer_name.toLowerCase().includes(search.toLowerCase())));
  const pending = visible.filter((r) => r.status === "Pending");
  const done = visible.filter((r) => r.status === "Delivered" || r.status === "Extra");

  const generate = async () => {
    setBusy(true);
    try {
      const result = await request("deliveries/generate", { method: "POST", body: JSON.stringify({ date: day }) });
      setNotice({ text: `${result.created} new deliveries added from subscriptions. ${result.paused} paused today.`, error: false });
      await load();
    } catch (error) {
      setNotice({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const update = async (row, changes) => {
    try {
      const saved = await request(`deliveries/${row.id}`, { method: "PATCH", body: JSON.stringify(changes) });
      setRows((current) => current.map((r) => (r.id === row.id ? saved : r)));
    } catch (error) {
      if (!isNetworkError(error)) {
        setNotice({ text: error.message, error: true });
        return;
      }
      enqueue(owner, row.id, changes, row.updated_at);
      setRows((current) => current.map((r) => (r.id === row.id ? { ...r, ...changes } : r)));
      setWaiting(readQueue().filter((i) => i.owner === owner).length);
      setNotice({ text: "No network. The change is saved on this phone and will be sent later.", error: false });
    }
  };

  // Send changes made offline; anything the server refuses is reported, not retried for ever.
  const sync = useCallback(async () => {
    const mine = readQueue().filter((i) => i.owner === owner);
    if (!mine.length) return;
    const problems = [];
    for (const item of mine) {
      try {
        await request(`deliveries/${item.id}`, { method: "PATCH", body: JSON.stringify({ ...item.changes, base_updated_at: item.base }) });
      } catch (error) {
        if (isNetworkError(error)) break;
        problems.push(error.message);
      }
      writeQueue(readQueue().filter((i) => !(i.owner === owner && i.id === item.id)));
    }
    setWaiting(readQueue().filter((i) => i.owner === owner).length);
    if (problems.length) setNotice({ text: `Some offline changes were not saved. ${problems.join(" ")}`, error: true });
    await load();
  }, [owner, request, load]);

  useEffect(() => {
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [sync]);

  const setStop = async (row, value) => {
    try {
      await request(`customers/${row.customer}`, { method: "PATCH", body: JSON.stringify({ route_sequence: value || 0 }) });
      await load();
    } catch (error) {
      setNotice({ text: error.message, error: true });
    }
  };

  const markAllDelivered = async () => {
    if (!pending.length || !window.confirm(`Mark ${pending.length} pending deliveries as delivered?`)) return;
    setBusy(true);
    try {
      await request("deliveries/bulk-status", {
        method: "POST",
        body: JSON.stringify({ ids: pending.map((r) => r.id), status: "Delivered" }),
      });
      await load();
    } catch (error) {
      setNotice({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="ops-page">
      <header className="ops-header">
        <div>
          <p className="ops-eyebrow">{t("DAILY DELIVERY")}</p>
          <h1>{t("Delivery sheet")}</h1>
          <p>{t("Planned deliveries from subscriptions. Only delivered and extra items are billed.")}</p>
        </div>
        <div className="ops-actions">
          <button className="ops-btn" type="button" onClick={() => window.print()}>{t("Print sheet")}</button>
          {(role === "owner" || role === "manager" || role === "delivery") && (
            <button className="ops-btn primary" type="button" onClick={generate} disabled={busy}>{t("Generate from subscriptions")}</button>
          )}
        </div>
      </header>

      {notice.text && <p className={`ops-notice${notice.error ? " error" : ""}`} role="status">{notice.text}</p>}

      {waiting > 0 && (
        <p className="ops-notice" role="status">
          {waiting} change(s) waiting to be sent. <button className="ops-btn" type="button" onClick={sync}>Send now</button>
        </p>
      )}

      <section className="ops-cards">
        <article><span>{t("Total stops")}</span><b>{visible.length}</b></article>
        <article><span>{t("Pending")}</span><b>{pending.length}</b></article>
        <article><span>{t("Delivered")}</span><b>{done.length}</b></article>
        <article><span>{t("Not delivered / absent")}</span><b>{visible.length - pending.length - done.length}</b></article>
      </section>

      <section className="ops-panel">
        <div className="ops-toolbar">
          <label>{t("Date")}<input type="date" value={day} onChange={(e) => { setLoading(true); setDay(e.target.value); }} /></label>
          <label>{t("Route")}
            <select value={route} onChange={(e) => setRoute(e.target.value)}>
              <option value="">{t("All routes")}</option>
              {routes.map((r) => <option key={r}>{r}</option>)}
            </select>
          </label>
          <label>{t("Search")}<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Customer name")} /></label>
          <button className="ops-btn" type="button" onClick={markAllDelivered} disabled={busy || !pending.length}>{t("Mark all pending delivered")}</button>
        </div>

        {loading ? <p className="ops-empty" role="status">{t("Loading deliveries...")}</p> : visible.length === 0 ? (
          <p className="ops-empty">No deliveries for this day. Use “Generate from subscriptions” to create the sheet.</p>
        ) : (
          <table className="ops-table">
            <thead><tr><th>{t("Customer")}</th><th>{t("Route")}</th><th>{t("Product")}</th><th className="num">{t("Planned")}</th><th className="num">{t("Delivered qty")}</th><th>{t("Status")}</th><th className="no-print">{t("Quick update")}</th></tr></thead>
            <tbody>
              {visible.map((row) => {
                const locked = Boolean(row.invoice);
                return (
                  <tr key={row.id}>
                    <td>
                      {canOrder && (
                        <input className="ops-qty no-print" style={{ width: 56 }} type="number" min="0" defaultValue={row.route_sequence} title="Stop order on route"
                          aria-label={`Stop order for ${row.customer_name}`}
                          onBlur={(e) => { if (Number(e.target.value) !== row.route_sequence) setStop(row, e.target.value); }} />
                      )}{" "}
                      <b>{row.customer_name}</b>
                      <small className="ops-sub">{[row.customer_phone, row.customer_address, row.delivery_instructions].filter(Boolean).join(" · ")}</small>
                    </td>
                    <td>{row.route || "—"}</td>
                    <td>{row.product_name}</td>
                    <td className="num">{row.planned_quantity}</td>
                    <td className="num">
                      <input className="ops-qty" type="number" min="0" step="0.25" defaultValue={row.quantity} disabled={locked}
                        aria-label={`Delivered quantity for ${row.customer_name}`}
                        onBlur={(e) => { if (e.target.value !== row.quantity) update(row, { quantity: e.target.value }); }} />
                    </td>
                    <td>
                      <select value={row.status} disabled={locked} onChange={(e) => update(row, { status: e.target.value })} aria-label={`Status for ${row.customer_name}`}>
                        {DELIVERY_STATUSES.map((s) => <option key={s} value={s}>{t(s)}</option>)}
                      </select>{" "}
                      {locked && <span className="ops-pill">Billed {row.invoice_number}</span>}
                      {!locked && <span className={pillClass(row.status)} aria-hidden="true">●</span>}
                    </td>
                    <td className="no-print">
                      <div className="ops-actions">
                        {QUICK.map((q) => (
                          <button key={q.status} type="button" className={`ops-btn ${q.tone}`} disabled={locked || row.status === q.status}
                            onClick={() => update(row, { status: q.status })}>{q.status === "Delivered" ? "✓ " : ""}{t(q.status === "Customer absent" ? "Absent" : q.status)}</button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
