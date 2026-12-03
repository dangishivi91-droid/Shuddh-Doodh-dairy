import { useState } from "react";

const sections = [
  "Daily collection",
  "Monthly collection",
  "Vendor statement",
  "Payable / outstanding",
  "Fat / SNF analysis",
  "Rate history",
  "Comparison",
];

const daily = [
  ["03 Dec 2026", "Morning", "126 L", "4.2%", "8.6%", "₹ 5,418"],
  ["03 Dec 2026", "Evening", "98 L", "4.0%", "8.5%", "₹ 4,116"],
  ["02 Dec 2026", "Morning", "121 L", "4.1%", "8.6%", "₹ 5,203"],
  ["02 Dec 2026", "Evening", "94 L", "4.0%", "8.4%", "₹ 3,948"],
];

const monthly = [
  ["December 2026", "439 L", "4.1%", "8.5%", "₹ 18,685"],
  ["November 2026", "5,820 L", "4.2%", "8.6%", "₹ 2,48,920"],
  ["October 2026", "5,610 L", "4.1%", "8.5%", "₹ 2,38,425"],
];

const statement = [
  ["03 Dec 2026", "Milk collection", "₹ 5,418", "—", "₹ 18,685"],
  ["02 Dec 2026", "Milk collection", "₹ 9,151", "—", "₹ 13,267"],
  ["30 Nov 2026", "Payment sent", "—", "₹ 20,000", "₹ 4,116"],
];

const rates = [
  ["01 Dec 2026", "Cow milk", "4.0%", "8.5%", "₹ 43.00 / L"],
  ["01 Nov 2026", "Cow milk", "4.0%", "8.5%", "₹ 42.50 / L"],
  ["01 Oct 2026", "Cow milk", "4.0%", "8.5%", "₹ 42.00 / L"],
];

function DataTable({ headers, rows }) {
  return <div className="vendor-table-wrap"><table className="vendor-table"><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div>;
}

export default function Vendor({ onBack }) {
  const [section, setSection] = useState(sections[0]);

  function content() {
    switch (section) {
      case "Daily collection":
        return <DataTable headers={["Date", "Shift", "Quantity", "Fat", "SNF", "Amount"]} rows={daily} />;
      case "Monthly collection":
        return <DataTable headers={["Month", "Quantity", "Avg. fat", "Avg. SNF", "Amount"]} rows={monthly} />;
      case "Vendor statement":
        return <DataTable headers={["Date", "Description", "Credit", "Debit", "Balance"]} rows={statement} />;
      case "Payable / outstanding":
        return <DataTable headers={["Description", "Amount", "Due date", "Status"]} rows={[["November collection", "₹ 2,48,920", "10 Dec 2026", "Payable"], ["Advance paid", "₹ 20,000", "30 Nov 2026", "Paid"], ["Outstanding balance", "₹ 2,28,920", "—", "Outstanding"]]} />;
      case "Fat / SNF analysis":
        return <DataTable headers={["Period", "Avg. fat", "Avg. SNF", "Quantity", "Quality"]} rows={[["This month", "4.1%", "8.5%", "439 L", "Good"], ["November 2026", "4.2%", "8.6%", "5,820 L", "Good"], ["October 2026", "4.1%", "8.5%", "5,610 L", "Good"]]} />;
      case "Rate history":
        return <DataTable headers={["Effective date", "Milk type", "Fat", "SNF", "Rate"]} rows={rates} />;
      case "Comparison":
        return <DataTable headers={["Period", "Collection", "Average fat", "Average SNF", "Total value"]} rows={[["December 2026", "439 L", "4.1%", "8.5%", "₹ 18,685"], ["November 2026", "5,820 L", "4.2%", "8.6%", "₹ 2,48,920"], ["October 2026", "5,610 L", "4.1%", "8.5%", "₹ 2,38,425"]]} />;
      default:
        return null;
    }
  }

  return (
    <div className="vendor-page">
      <style>{styles}</style>
      <header className="vendor-header">
        <div><div className="vendor-breadcrumb">Vendors <span>/</span> Vendor detail</div><h1>Vendor detail</h1></div>
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>{onBack && <button onClick={onBack} style={{ border: "1px solid #dce5d9", background: "#fff", color: "#45674a", borderRadius: 6, padding: "7px 11px", fontSize: 11, cursor: "pointer" }}>← Dashboard</button>}<span className="vendor-status">Active vendor</span></div>
      </header>

      <section className="vendor-profile">
        <div className="vendor-avatar">RK</div>
        <div className="vendor-name"><h2>Rajesh Kumar</h2><span>VEN-0032 · Cow milk supplier</span></div>
        <div className="vendor-contact"><span>Phone<strong>+91 98765 12345</strong></span><span>Village<strong>Green Valley</strong></span><span>Since<strong>15 Feb 2024</strong></span></div>
      </section>

      <section className="vendor-summary">
        <div><small>Today’s collection</small><strong>224 L</strong></div>
        <div><small>This month</small><strong>439 L</strong></div>
        <div><small>Payable balance</small><strong>₹ 2,28,920</strong></div>
      </section>

      <nav className="vendor-tabs" aria-label="Vendor sections">
        {sections.map((item) => <button key={item} className={section === item ? "active" : ""} onClick={() => setSection(item)}>{item}</button>)}
      </nav>

      <section className="vendor-content"><h3>{section}</h3>{content()}</section>
    </div>
  );
}

const styles = `
*{box-sizing:border-box}.vendor-page{min-height:100vh;background:#f6f8f4;color:#304336;font:15px Arial,Helvetica,sans-serif;padding:28px max(24px,calc((100vw - 1120px)/2))}.vendor-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px}.vendor-breadcrumb{font-size:14px;color:#879287;margin-bottom:8px}.vendor-breadcrumb span{margin:0 8px;color:#b1bab0}.vendor-header h1{font-size:26px;margin:0;font-weight:600}.vendor-status{background:#edf5eb;color:#56805b;padding:6px 10px;border-radius:14px;font-size:12px}.vendor-profile,.vendor-summary,.vendor-content{background:#fff;border:1px solid #e7ece5;border-radius:8px}.vendor-profile{display:flex;align-items:center;gap:13px;padding:17px;flex-wrap:wrap}.vendor-avatar{width:44px;height:44px;background:#e9f1e6;color:#4c7750;border-radius:50%;display:grid;place-items:center;font-weight:700}.vendor-name h2{font-size:18px;margin:0 0 5px}.vendor-name span{font-size:13px;color:#929c92}.vendor-contact{display:flex;gap:32px;margin-left:auto}.vendor-contact span{font-size:12px;color:#98a198}.vendor-contact strong{display:block;font-size:13px;color:#526255;font-weight:500;margin-top:5px}.vendor-summary{margin-top:13px;padding:15px;display:grid;grid-template-columns:repeat(3,1fr)}.vendor-summary>div{padding:0 17px;border-right:1px solid #edf0eb}.vendor-summary>div:first-child{padding-left:2px}.vendor-summary>div:last-child{border:0}.vendor-summary small{display:block;font-size:12px;color:#929d92;margin-bottom:7px}.vendor-summary strong{font-size:18px;color:#3b5940}.vendor-tabs{display:flex;gap:3px;overflow-x:auto;margin-top:20px;border-bottom:1px solid #e4e9e1}.vendor-tabs button{white-space:nowrap;border:0;border-bottom:2px solid transparent;background:transparent;color:#788579;padding:11px 12px;font-size:13px;cursor:pointer}.vendor-tabs button.active{color:#3d7047;border-color:#4b8054;font-weight:600}.vendor-content{margin-top:14px;padding:17px;min-height:220px}.vendor-content h3{font-size:16px;margin:0 0 14px;font-weight:600}.vendor-table-wrap{overflow-x:auto}.vendor-table{width:100%;border-collapse:collapse;text-align:left;min-width:500px}.vendor-table th{background:#f7f9f5;color:#849084;font-weight:500;font-size:12px;padding:10px}.vendor-table td{border-bottom:1px solid #eef1ec;padding:12px 10px;font-size:13px;color:#536255}.vendor-table tbody tr:last-child td{border-bottom:0}@media(max-width:700px){.vendor-page{padding:18px 13px}.vendor-header h1{font-size:23px}.vendor-contact{width:100%;margin:8px 0 0;gap:18px;flex-wrap:wrap}.vendor-contact span{min-width:120px}.vendor-summary{padding:12px 8px}.vendor-summary>div{padding:0 9px}.vendor-summary strong{font-size:16px}.vendor-tabs button{padding:10px 9px;font-size:12px}.vendor-content{padding:13px}}
`;
