import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApi, useApiList } from "../api";
import PartyTools from "../Components/PartyTools";

const sections = [
  "Daily collection",
  "Monthly collection",
  "Vendor statement",
  "Payable / outstanding",
  "Fat / SNF analysis",
  "Rate history",
  "Comparison",
];

function DataTable({ headers, rows }) {
  return <div className="vendor-table-wrap"><table className="vendor-table"><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div>;
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

function formatDate(value) {
  return value ? new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
}

export default function Vendor({ onBack }) {
  const [searchParams] = useSearchParams();
  const { request } = useApi();
  const { data: vendors, reload: reloadVendors, error: vendorsError } = useApiList("vendors");
  const { data: allCollections, error: collectionsError } = useApiList("collections");
  const { data: transactions, error: transactionsError } = useApiList("transactions");
  const [section, setSection] = useState(sections[0]);
  const [selectedId, setSelectedId] = useState(searchParams.get("id") || "");
  const [formOpen, setFormOpen] = useState(searchParams.get("new") === "1");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ name: "", phone: "", village: "", milk_type: "Cow milk" });
  const vendor = vendors.find((item) => String(item.id) === selectedId) || vendors[0];
  const collections = vendor ? allCollections.filter((item) => item.vendor === vendor.id) : [];
  const vendorTransactions = vendor
    ? transactions.filter((item) => item.party.toLowerCase() === vendor.name.toLowerCase())
    : [];
  const invoices = vendorTransactions.filter((item) => item.transaction_type === "Vendor bill");
  const payments = vendorTransactions.filter((item) => item.transaction_type === "Vendor payment");
  const payable = invoices.reduce((sum, item) => sum + Number(item.amount), 0)
    - payments.reduce((sum, item) => sum + Number(item.amount), 0);
  const today = new Date().toLocaleDateString("en-CA");
  const month = today.slice(0, 7);
  const todayCollections = collections.filter((item) => item.date === today);
  const monthCollections = collections.filter((item) => item.date.startsWith(month));
  const monthGroups = new Map();
  collections.forEach((item) => {
    const key = item.date.slice(0, 7);
    const group = monthGroups.get(key) || { quantity: 0, fat: 0, snf: 0, value: 0 };
    const quantity = Number(item.quantity);
    group.quantity += quantity;
    group.fat += Number(item.fat) * quantity;
    group.snf += Number(item.snf) * quantity;
    group.value += Number(item.net_amount ?? quantity * Number(item.rate_per_litre));
    monthGroups.set(key, group);
  });
  const monthlyRows = [...monthGroups.entries()].sort(([a], [b]) => b.localeCompare(a));

  async function addVendor(event) {
    event.preventDefault();
    try {
      const created = await request("vendors", {
        method: "POST",
        body: JSON.stringify({ ...form, name: form.name.trim(), is_active: true }),
      });
      await reloadVendors();
      setSelectedId(String(created.id));
      setForm({ name: "", phone: "", village: "", milk_type: "Cow milk" });
      setFormOpen(false);
      setNotice("Vendor added.");
    } catch (error) {
      setNotice(error.message);
    }
  }

  function content() {
    switch (section) {
      case "Daily collection":
        return <DataTable headers={["Date", "Shift", "Quantity", "Fat", "SNF", "Amount"]} rows={collections.slice().sort((a, b) => b.date.localeCompare(a.date)).map((item) => [formatDate(item.date), item.shift, `${item.quantity} L`, `${item.fat}%`, `${item.snf}%`, formatCurrency(Number(item.net_amount ?? Number(item.quantity) * Number(item.rate_per_litre)))])} />;
      case "Monthly collection":
        return <DataTable headers={["Month", "Quantity", "Avg. fat", "Avg. SNF", "Amount"]} rows={monthlyRows.map(([key, group]) => [new Date(`${key}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" }), `${group.quantity.toFixed(2)} L`, `${(group.quantity ? group.fat / group.quantity : 0).toFixed(1)}%`, `${(group.quantity ? group.snf / group.quantity : 0).toFixed(1)}%`, formatCurrency(group.value)])} />;
      case "Vendor statement": {
        const entries = [
          ...collections.map((item) => ({ date: item.date, description: "Milk collection", credit: Number(item.net_amount ?? Number(item.quantity) * Number(item.rate_per_litre)), debit: 0 })),
          ...vendorTransactions.map((item) => ({
            date: item.date,
            description: item.transaction_type,
            credit: item.transaction_type === "Vendor payment" ? Number(item.amount) : 0,
            debit: item.transaction_type === "Vendor bill" ? Number(item.amount) : 0,
          })),
        ].sort((a, b) => b.date.localeCompare(a.date));
        return <DataTable headers={["Date", "Description", "Credit", "Debit", "Balance"]} rows={entries.map((item) => [formatDate(item.date), item.description, item.credit ? formatCurrency(item.credit) : "—", item.debit ? formatCurrency(item.debit) : "—", "—"])} />;
      }
      case "Payable / outstanding":
        return <DataTable headers={["Description", "Amount", "Due date", "Status"]} rows={[[ "Outstanding balance", formatCurrency(Math.max(0, payable)), "Not recorded", payable > 0 ? "Outstanding" : "Settled" ]]} />;
      case "Fat / SNF analysis":
        return <DataTable headers={["Period", "Avg. fat", "Avg. SNF", "Quantity", "Quality"]} rows={monthlyRows.map(([key, group]) => [new Date(`${key}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" }), `${(group.quantity ? group.fat / group.quantity : 0).toFixed(1)}%`, `${(group.quantity ? group.snf / group.quantity : 0).toFixed(1)}%`, `${group.quantity.toFixed(2)} L`, "Recorded"])} />;
      case "Rate history":
        return <DataTable headers={["Effective date", "Milk type", "Fat", "SNF", "Rate"]} rows={collections.slice().sort((a, b) => b.date.localeCompare(a.date)).map((item) => [formatDate(item.date), item.milk_type, `${item.fat}%`, `${item.snf}%`, `${formatCurrency(Number(item.rate_per_litre))} / L`])} />;
      case "Comparison":
        return <DataTable headers={["Period", "Collection", "Average fat", "Average SNF", "Total value"]} rows={monthlyRows.map(([key, group]) => [new Date(`${key}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" }), `${group.quantity.toFixed(2)} L`, `${(group.quantity ? group.fat / group.quantity : 0).toFixed(1)}%`, `${(group.quantity ? group.snf / group.quantity : 0).toFixed(1)}%`, formatCurrency(group.value)])} />;
      default:
        return null;
    }
  }

  return (
    <div className="vendor-page">
      <style>{styles}</style>
      <header className="vendor-header">
        <div><div className="vendor-breadcrumb">Vendors <span>/</span> Vendor detail</div><h1>Vendor detail</h1></div>
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>{vendors.length > 0 && <select value={vendor ? String(vendor.id) : ""} onChange={(event) => setSelectedId(event.target.value)} aria-label="Select vendor">{vendors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}<button onClick={() => setFormOpen((open) => !open)}>{formOpen ? "Close" : "+ Add vendor"}</button>{onBack && <button onClick={onBack} style={{ border: "1px solid #dce5d9", background: "#fff", color: "#45674a", borderRadius: 6, padding: "7px 11px", fontSize: 11, cursor: "pointer" }}>← Dashboard</button>}<span className="vendor-status">{vendor?.is_active ? "Active vendor" : "Inactive vendor"}</span></div>
      </header>

      {(vendorsError || collectionsError || transactionsError) && <p role="alert">{vendorsError || collectionsError || transactionsError}</p>}
      {formOpen && <form onSubmit={addVendor} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10, padding: 14, marginBottom: 14, background: "#fff", borderRadius: 8 }}><label>Name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength={100} required /></label><label>Phone<input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} maxLength={20} /></label><label>Village<input value={form.village} onChange={(event) => setForm({ ...form, village: event.target.value })} maxLength={100} /></label><label>Milk type<select value={form.milk_type} onChange={(event) => setForm({ ...form, milk_type: event.target.value })}><option>Cow milk</option><option>Buffalo milk</option></select></label><button type="submit">Save vendor</button></form>}
      {vendor ? <section className="vendor-profile">
        <div className="vendor-avatar">{vendor.name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("")}</div>
        <div className="vendor-name"><h2>{vendor.name}</h2><span>VEN-{String(vendor.id).padStart(4, "0")} · {vendor.milk_type || "Milk supplier"}</span></div>
        <div className="vendor-contact"><span>Phone<strong>{vendor.phone || "—"}</strong></span><span>Village<strong>{vendor.village || "—"}</strong></span><span>Since<strong>{vendor.joined_on || "—"}</strong></span></div>
      </section> : <section className="vendor-profile"><div className="vendor-name"><h2>No vendor records yet</h2><span>Add a vendor to get started.</span></div></section>}

      <section className="vendor-summary">
        <div><small>Today’s collection</small><strong>{todayCollections.reduce((sum, item) => sum + Number(item.quantity), 0).toFixed(2)} L</strong></div>
        <div><small>This month</small><strong>{monthCollections.reduce((sum, item) => sum + Number(item.quantity), 0).toFixed(2)} L</strong></div>
        <div><small>Payable balance</small><strong>{formatCurrency(Math.max(0, payable))}</strong></div>
      </section>

      <nav className="vendor-tabs" aria-label="Vendor sections">
        {sections.map((item) => <button key={item} className={section === item ? "active" : ""} onClick={() => setSection(item)}>{item}</button>)}
      </nav>

      <section className="vendor-content"><h3>{section}</h3>{content()}</section>
      <PartyTools kind="vendors" party={vendor} onImported={reloadVendors} />
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

const styles = `
*{box-sizing:border-box}.vendor-page{min-height:100vh;background:#f6f8f4;color:#304336;font:15px Arial,Helvetica,sans-serif;padding:28px max(24px,calc((100vw - 1120px)/2))}.vendor-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px}.vendor-breadcrumb{font-size:14px;color:#879287;margin-bottom:8px}.vendor-breadcrumb span{margin:0 8px;color:#b1bab0}.vendor-header h1{font-size:26px;margin:0;font-weight:600}.vendor-status{background:#edf5eb;color:#56805b;padding:6px 10px;border-radius:14px;font-size:12px}.vendor-profile,.vendor-summary,.vendor-content{background:#fff;border:1px solid #e7ece5;border-radius:8px}.vendor-profile{display:flex;align-items:center;gap:13px;padding:17px;flex-wrap:wrap}.vendor-avatar{width:44px;height:44px;background:#e9f1e6;color:#4c7750;border-radius:50%;display:grid;place-items:center;font-weight:700}.vendor-name h2{font-size:18px;margin:0 0 5px}.vendor-name span{font-size:13px;color:#929c92}.vendor-contact{display:flex;gap:32px;margin-left:auto}.vendor-contact span{font-size:12px;color:#98a198}.vendor-contact strong{display:block;font-size:13px;color:#526255;font-weight:500;margin-top:5px}.vendor-summary{margin-top:13px;padding:15px;display:grid;grid-template-columns:repeat(3,1fr)}.vendor-summary>div{padding:0 17px;border-right:1px solid #edf0eb}.vendor-summary>div:first-child{padding-left:2px}.vendor-summary>div:last-child{border:0}.vendor-summary small{display:block;font-size:12px;color:#929d92;margin-bottom:7px}.vendor-summary strong{font-size:18px;color:#3b5940}.vendor-tabs{display:flex;gap:3px;overflow-x:auto;margin-top:20px;border-bottom:1px solid #e4e9e1}.vendor-tabs button{white-space:nowrap;border:0;border-bottom:2px solid transparent;background:transparent;color:#788579;padding:11px 12px;font-size:13px;cursor:pointer}.vendor-tabs button.active{color:#3d7047;border-color:#4b8054;font-weight:600}.vendor-content{margin-top:14px;padding:17px;min-height:220px}.vendor-content h3{font-size:16px;margin:0 0 14px;font-weight:600}.vendor-table-wrap{overflow-x:auto}.vendor-table{width:100%;border-collapse:collapse;text-align:left;min-width:500px}.vendor-table th{background:#f7f9f5;color:#849084;font-weight:500;font-size:12px;padding:10px}.vendor-table td{border-bottom:1px solid #eef1ec;padding:12px 10px;font-size:13px;color:#536255}.vendor-table tbody tr:last-child td{border-bottom:0}@media(max-width:700px){.vendor-page{padding:18px 13px}.vendor-header h1{font-size:23px}.vendor-contact{width:100%;margin:8px 0 0;gap:18px;flex-wrap:wrap}.vendor-contact span{min-width:120px}.vendor-summary{padding:12px 8px}.vendor-summary>div{padding:0 9px}.vendor-summary strong{font-size:16px}.vendor-tabs button{padding:10px 9px;font-size:12px}.vendor-content{padding:13px}}
`;
