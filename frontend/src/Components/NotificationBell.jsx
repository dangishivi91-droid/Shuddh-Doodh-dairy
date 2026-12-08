import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApi } from "../api";
import { useLanguage } from "../i18n/LanguageContext";
import "./NotificationBell.css";

export default function NotificationBell() {
  const { request } = useApi();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [inbox, setInbox] = useState({ unread: 0, results: [] });
  const [open, setOpen] = useState(false);

  const load = useCallback(
    () => request("notifications").then(setInbox).catch(() => {}),
    [request],
  );

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 60000);
    return () => window.clearInterval(timer);
  }, [load]);

  const markRead = async (ids) => {
    try {
      await request("notifications/read", { method: "POST", body: JSON.stringify(ids ? { ids } : {}) });
      await load();
    } catch { /* the next refresh will show the true state */ }
  };

  const openItem = (item) => {
    if (!item.is_read) markRead([item.id]);
    setOpen(false);
    if (item.link) navigate(item.link);
  };

  return (
    <div className="bell">
      <button type="button" className="bell-button" aria-expanded={open}
        aria-label={`${t("Notifications")} (${inbox.unread})`} onClick={() => { setOpen(!open); if (!open) load(); }}>
        <span aria-hidden="true">🔔</span>
        <span className="bell-label">{t("Notifications")}</span>
        {inbox.unread > 0 && <b className="bell-count">{inbox.unread}</b>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label={t("Notifications")}>
          <header>
            <strong>{t("Notifications")}</strong>
            {inbox.unread > 0 && <button type="button" onClick={() => markRead()}>{t("Mark all read")}</button>}
            <button type="button" onClick={() => setOpen(false)} aria-label="Close">✕</button>
          </header>
          {inbox.results.length === 0 ? <p className="bell-empty">{t("No notifications yet.")}</p> : (
            <ul>{inbox.results.map((n) => (
              <li key={n.id} className={n.is_read ? "" : "unread"}>
                <button type="button" onClick={() => openItem(n)}>
                  <strong>{n.title}</strong>
                  {n.body && <span>{n.body}</span>}
                  <small>{new Date(n.created_at).toLocaleString("en-IN")}</small>
                </button>
              </li>
            ))}</ul>
          )}
        </div>
      )}
    </div>
  );
}
