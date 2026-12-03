import { Show, SignOutButton } from "@clerk/react";
import { NavLink } from "react-router-dom";
import "./AppSidebar.css";

const navigation = [
  { label: "Overview", path: "/home", icon: "◫" },
  { label: "Customers", path: "/customer", icon: "♙", count: "248" },
  { label: "Vendors", path: "/vendor", icon: "♧", count: "32" },
  { label: "Sales", path: "/sales", icon: "↗" },
  { label: "Finance", path: "/finance", icon: "₹" },
  { label: "Collection", path: "/collection", icon: "◉" },
  { label: "Inventory", path: "/inventory", icon: "▤" },
  { label: "Manager", path: "/manager", icon: "♧" },
];

export default function AppSidebar() {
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
            {item.count && <span className="app-sidebar-count">{item.count}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="app-sidebar-footer">
        <Show when="signed-in">
          <SignOutButton redirectUrl="/">
            <button className="app-sidebar-signout" type="button" aria-label="Sign out" title="Sign out">
              <span aria-hidden="true">↪</span>
              <span className="app-sidebar-signout-label">Sign out</span>
            </button>
          </SignOutButton>
        </Show>
        <div className="app-sidebar-help">
          <strong>Need a hand?</strong>
          <p>Our farm support team is here for you.</p>
          <span>Ask your farm administrator</span>
        </div>
        <div className="app-sidebar-profile">
          <span className="app-sidebar-avatar">SF</span>
          <span className="app-sidebar-profile-copy"><strong>Farm Owner</strong><small>Administrator</small></span>
        </div>
      </div>
    </aside>
  );
}
