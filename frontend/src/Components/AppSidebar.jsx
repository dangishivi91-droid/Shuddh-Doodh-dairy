import { NavLink } from "react-router-dom";
import { useApiList } from "../api";
import { ROLE_LABELS, canOpen } from "../context/AuthContext";
import { useLanguage } from "../i18n/LanguageContext";
import LanguageSwitch from "./LanguageSwitch";
import NotificationBell from "./NotificationBell";
import "./AppSidebar.css";

const navigation = [
  { label: "Overview", path: "/home", icon: "◫" },
  { label: "Customers", path: "/customer", icon: "♙" },
  { label: "Vendors", path: "/vendor", icon: "♧" },
  { label: "Delivery sheet", path: "/delivery", icon: "⇢" },
  { label: "Customer requests", path: "/requests", icon: "✉" },
  { label: "Billing", path: "/billing", icon: "▦" },
  { label: "Sales", path: "/sales", icon: "↗" },
  { label: "Old finance entries", path: "/finance", icon: "₹" },
  { label: "Expenses & closing", path: "/accounts", icon: "✓" },
  { label: "Collection", path: "/collection", icon: "◉" },
  { label: "Procurement", path: "/procurement", icon: "⚖" },
  { label: "Inventory", path: "/inventory", icon: "▤" },
  { label: "Stock & production", path: "/stock", icon: "⚗" },
  { label: "Reports", path: "/reports", icon: "▥" },
  { label: "Manager", path: "/manager", icon: "♧" },
  { label: "Staff logins", path: "/staff", icon: "♙" },
  { label: "Settings", path: "/settings", icon: "⚙" },
  { label: "Password and devices", path: "/security", icon: "⚿" },
];

export default function AppSidebar({ user, onLogout }) {
  const role = user?.role;
  const { t } = useLanguage();
  const { data: customers } = useApiList(canOpen(role, "/customer") ? "customers" : null);
  const { data: vendors } = useApiList(canOpen(role, "/vendor") ? "vendors" : null);
  const counts = { "/customer": customers?.length || 0, "/vendor": vendors?.length || 0 };
  const visibleNavigation = navigation.filter((item) => canOpen(role, item.path));

  const initials = (name) => {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  };

  return (
    <aside className="app-sidebar">
      <NavLink className="app-sidebar-brand" to="/home" aria-label="Shuddh Dairy Farm home">
        <span className="app-sidebar-mark" aria-hidden="true">SD</span>
        <span className="app-sidebar-brand-copy"><strong>SHUDDH</strong><small>DAIRY FARM</small></span>
      </NavLink>

      <div className="app-sidebar-farm">
        <span className="app-sidebar-farm-icon">✦</span>
        <span className="app-sidebar-farm-copy"><strong>{user?.dairy?.name || "Dairy"}</strong><small>Dairy workspace</small></span>
      </div>

      <p className="app-sidebar-caption">{t("WORKSPACE")}</p>
      <nav className="app-sidebar-nav" aria-label="Main navigation">
        {visibleNavigation.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            title={t(item.label)}
            aria-label={t(item.label)}
            className={({ isActive }) => `app-sidebar-link${isActive ? " active" : ""}`}
          >
            <span className="app-sidebar-icon" aria-hidden="true">{item.icon}</span>
            <span className="app-sidebar-link-label">{t(item.label)}</span>
            {counts[item.path] !== undefined && <span className="app-sidebar-count">{counts[item.path]}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="app-sidebar-footer">
        <NotificationBell />
        <LanguageSwitch className="app-sidebar-logout" />
        <div className="app-sidebar-help">
          <strong>Need a hand?</strong>
          <p>Our farm support team is here for you.</p>
          <span>Ask your farm administrator</span>
        </div>
        <div className="app-sidebar-profile">
          <span className="app-sidebar-avatar">{user ? initials(user.name) : "SF"}</span>
          <span className="app-sidebar-profile-copy">
            <strong>{user ? user.name : "Farm User"}</strong>
            <small>{ROLE_LABELS[role] || "Staff"}</small>
          </span>
        </div>
        <button className="app-sidebar-logout" type="button" onClick={onLogout} title={t("Sign out")}>
          {t("Sign out")}
        </button>
      </div>
    </aside>
  );
}
