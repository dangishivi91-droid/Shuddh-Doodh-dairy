import { NavLink, useNavigate } from "react-router-dom";
import { useApiList } from "../api";
import "./AppSidebar.css";

const navigation = [
  { label: "Overview", path: "/home", icon: "◫" },
  { label: "Customers", path: "/customer", icon: "♙" },
  { label: "Vendors", path: "/vendor", icon: "♧" },
  { label: "Sales", path: "/sales", icon: "↗" },
  { label: "Finance", path: "/finance", icon: "₹" },
  { label: "Collection", path: "/collection", icon: "◉" },
  { label: "Inventory", path: "/inventory", icon: "▤" },
  { label: "Manager", path: "/manager", icon: "♧" },
];

export default function AppSidebar({ user, onLogout }) {
  const { data: customers } = useApiList("customers");
  const { data: vendors } = useApiList("vendors");
  const counts = { "/customer": customers?.length || 0, "/vendor": vendors?.length || 0 };
  const navigate = useNavigate();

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
        <span className="app-sidebar-farm-copy"><strong>Shuddh Farm</strong><small>Farm workspace</small></span>
      </div>

      <p className="app-sidebar-caption">WORKSPACE</p>
      <nav className="app-sidebar-nav" aria-label="Main navigation">
        {navigation.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            title={item.label}
            aria-label={item.label}
            className={({ isActive }) => `app-sidebar-link${isActive ? " active" : ""}`}
          >
            <span className="app-sidebar-icon" aria-hidden="true">{item.icon}</span>
            <span className="app-sidebar-link-label">{item.label}</span>
            {counts[item.path] !== undefined && <span className="app-sidebar-count">{counts[item.path]}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="app-sidebar-footer">
        <div className="app-sidebar-help">
          <strong>Need a hand?</strong>
          <p>Our farm support team is here for you.</p>
          <span>Ask your farm administrator</span>
        </div>
        <div className="app-sidebar-profile" onClick={onLogout} style={{ cursor: "pointer" }}>
          <span className="app-sidebar-avatar">{user ? initials(user.name) : "SF"}</span>
          <span className="app-sidebar-profile-copy">
            <strong>{user ? user.name : "Farm User"}</strong>
            <small>Local workspace</small>
          </span>
        </div>
        <button className="app-sidebar-logout" onClick={onLogout} title="Sign out">
          Sign out
        </button>
      </div>
    </aside>
  );
}
