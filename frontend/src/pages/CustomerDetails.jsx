import { useState } from "react";

const customer = {
  name: "Anita Sharma",
  id: "CUS-0248",
  phone: "+91 98765 43210",
  address: "12, Green Park, Jaipur",
  joined: "12 Jan 2025",
  status: "Active",
};

const sections = [
  "Daily delivery",
  "Monthly consumption",
  "Customer ledger",
  "Unpaid bills",
  "Payment history",
  "Outstanding ageing",
  "Inactive customers",
];

const deliveries = [
  { date: "03 Dec 2026", item: "Cow milk", qty: "2 L", status: "Delivered" },
  { date: "02 Dec 2026", item: "Cow milk", qty: "2 L", status: "Delivered" },
  { date: "01 Dec 2026", item: "Cow milk", qty: "2 L", status: "Delivered" },
  { date: "30 Nov 2026", item: "Cow milk", qty: "2 L", status: "Delivered" },
];

const ledger = [
  { date: "03 Dec 2026", detail: "Milk delivery", debit: "₹ 120", credit: "—", balance: "₹ 1,240" },
  { date: "01 Dec 2026", detail: "Payment received", debit: "—", credit: "₹ 2,000", balance: "₹ 1,120" },
  { date: "30 Nov 2026", detail: "Monthly bill", debit: "₹ 1,680", credit: "—", balance: "₹ 3,120" },
];

const bills = [
  { month: "November 2026", due: "10 Dec 2026", amount: "₹ 3,120", status: "Due" },
  { month: "October 2026", due: "10 Nov 2026", amount: "₹ 1,680", status: "Overdue" },
];

const payments = [
  { date: "01 Dec 2026", method: "UPI", reference: "UPI-90831", amount: "₹ 2,000" },
  { date: "01 Nov 2026", method: "Cash", reference: "CASH-88102", amount: "₹ 1,500" },
  { date: "03 Oct 2026", method: "UPI", reference: "UPI-86217", amount: "₹ 1,680" },
];

const months = [
  { month: "December 2026", milk: "60 L", products: "₹ 3,600" },
  { month: "November 2026", milk: "58 L", products: "₹ 3,480" },
  { month: "October 2026", milk: "56 L", products: "₹ 3,360" },
];

const inactiveCustomers = [
  { name: "Ravi Mehta", phone: "+91 98111 22334", lastDelivery: "14 Nov 2026", balance: "₹ 450" },
  { name: "Neha Joshi", phone: "+91 98222 33445", lastDelivery: "08 Nov 2026", balance: "₹ 0" },
  { name: "Amit Verma", phone: "+91 98333 44556", lastDelivery: "29 Oct 2026", balance: "₹ 720" },
];

function Table({ headers, rows }) {
  return <div className="cd-table-wrap"><table className="cd-table"><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div>;
}

export default function CustomerDetails() {
  const [activeSection, setActiveSection] = useState(sections[0]);
  const [query, setQuery] = useState("");

  const filteredInactive = inactiveCustomers.filter((item) =>
    `${item.name} ${item.phone}`.toLowerCase().includes(query.toLowerCase())
  );

  function renderSection() {
    switch (activeSection) {
      case "Daily delivery":
        return <Table headers={["Date", "Product", "Quantity", "Status"]} rows={deliveries.map((d) => [d.date, d.item, d.qty, <span className="cd-badge green" key="status">{d.status}</span>])} />;
      case "Monthly consumption":
        return <Table headers={["Month", "Milk consumed", "Total value"]} rows={months.map((m) => [m.month, m.milk, m.products])} />;
      case "Customer ledger":
        return <Table headers={["Date", "Description", "Debit", "Credit", "Balance"]} rows={ledger.map((l) => [l.date, l.detail, l.debit, l.credit, l.balance])} />;
      case "Unpaid bills":
        return <Table headers={["Bill period", "Due date", "Amount", "Status"]} rows={bills.map((b) => [b.month, b.due, b.amount, <span className={`cd-badge ${b.status === "Overdue" ? "red" : "amber"}`} key="status">{b.status}</span>])} />;
      case "Payment history":
        return <Table headers={["Date", "Method", "Reference", "Amount"]} rows={payments.map((p) => [p.date, p.method, p.reference, p.amount])} />;
      case "Outstanding ageing":
        return <Table headers={["Age", "Amount outstanding", "Bills"]} rows={[["0–30 days", "₹ 3,120", "1"], ["31–60 days", "₹ 1,680", "1"], ["61+ days", "₹ 0", "0"]]} />;
      case "Inactive customers":
        return <><div className="cd-list-tools"><span>Customers with no recent deliveries</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search customers" aria-label="Search inactive customers" /></div><Table headers={["Customer", "Phone", "Last delivery", "Balance"]} rows={filteredInactive.map((c) => [c.name, c.phone, c.lastDelivery, c.balance])} /></>;
      default:
        return null;
    }
  }

  return (
    <div className="cd-page">
      <style>{styles}</style>
      <header className="cd-header"><div><div className="cd-breadcrumb">Customers <span>/</span> Customer detail</div><h1>Customer detail</h1></div><button className="cd-button" onClick={() => window.print()}>Print</button></header>
      <section className="cd-profile"><div className="cd-avatar">AS</div><div className="cd-person"><h2>{customer.name}</h2><span>{customer.id}</span></div><span className="cd-active">{customer.status}</span><div className="cd-profile-info"><span>Phone<strong>{customer.phone}</strong></span><span>Address<strong>{customer.address}</strong></span><span>Customer since<strong>{customer.joined}</strong></span></div></section>
      <section className="cd-summary"><div><small>Outstanding balance</small><strong>₹ 4,800</strong></div><div><small>This month’s consumption</small><strong>60 L</strong></div><div><small>Last payment</small><strong>₹ 2,000 <em>· 01 Dec 2026</em></strong></div></section>
      <nav className="cd-tabs" aria-label="Customer information sections">{sections.map((section) => <button key={section} className={activeSection === section ? "active" : ""} onClick={() => setActiveSection(section)}>{section}</button>)}</nav>
      <section className="cd-content"><div className="cd-content-heading"><h3>{activeSection}</h3>{activeSection !== "Inactive customers" && <span>{activeSection === "Daily delivery" ? "Latest records" : "Customer records"}</span>}</div>{renderSection()}</section>
      <footer className="cd-footer">Shuddh Dairy Farm · Customer records</footer>
    </div>
  );
}

const styles = `
*{box-sizing:border-box}.cd-page{min-height:100vh;background:#f6f8f4;color:#304336;font-family:Arial,Helvetica,sans-serif;padding:28px max(24px,calc((100vw - 1120px)/2));font-size:15px}.cd-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px}.cd-breadcrumb{font-size:14px;color:#879287;margin-bottom:8px}.cd-breadcrumb span{margin:0 8px;color:#b1bab0}.cd-header h1{font-size:26px;margin:0;font-weight:600}.cd-button{border:1px solid #dce5d9;background:#fff;color:#45674a;border-radius:6px;padding:8px 14px;font-size:14px;cursor:pointer}.cd-profile,.cd-summary,.cd-content{background:#fff;border:1px solid #e7ece5;border-radius:8px}.cd-profile{padding:17px;display:flex;align-items:center;gap:13px;flex-wrap:wrap}.cd-avatar{width:44px;height:44px;background:#e9f1e6;color:#4c7750;border-radius:50%;display:grid;place-items:center;font-size:15px;font-weight:700}.cd-person h2{font-size:18px;margin:0 0 5px}.cd-person span{font-size:13px;color:#929c92}.cd-active{background:#edf5eb;color:#56805b;border-radius:12px;padding:5px 9px;font-size:12px;margin-left:2px}.cd-profile-info{display:flex;gap:34px;margin-left:auto}.cd-profile-info span{font-size:12px;color:#98a198}.cd-profile-info strong{display:block;font-size:13px;font-weight:500;color:#526255;margin-top:5px}.cd-summary{margin-top:13px;padding:15px;display:grid;grid-template-columns:repeat(3,1fr)}.cd-summary>div{padding:0 17px;border-right:1px solid #edf0eb}.cd-summary>div:first-child{padding-left:2px}.cd-summary>div:last-child{border:0}.cd-summary small{display:block;font-size:12px;color:#929d92;margin-bottom:7px}.cd-summary strong{font-size:18px;font-weight:600;color:#3b5940}.cd-summary em{font-size:12px;color:#939d93;font-style:normal;font-weight:400}.cd-tabs{display:flex;gap:3px;overflow-x:auto;margin-top:20px;border-bottom:1px solid #e4e9e1}.cd-tabs button{white-space:nowrap;border:0;border-bottom:2px solid transparent;background:transparent;color:#788579;padding:11px 12px;font-size:13px;cursor:pointer}.cd-tabs button.active{color:#3d7047;border-color:#4b8054;font-weight:600}.cd-content{margin-top:14px;padding:17px;min-height:220px}.cd-content-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}.cd-content-heading h3{font-size:16px;margin:0;font-weight:600}.cd-content-heading>span,.cd-list-tools>span{font-size:12px;color:#97a197}.cd-table-wrap{overflow-x:auto}.cd-table{width:100%;border-collapse:collapse;text-align:left;min-width:480px}.cd-table th{background:#f7f9f5;color:#849084;font-weight:500;font-size:12px;padding:10px}.cd-table td{border-bottom:1px solid #eef1ec;padding:12px 10px;font-size:13px;color:#536255}.cd-table tbody tr:last-child td{border-bottom:0}.cd-badge{font-size:10px;padding:4px 8px;border-radius:12px}.cd-badge.green{background:#eef5ec;color:#5d835e}.cd-badge.amber{background:#faf3e5;color:#9d8249}.cd-badge.red{background:#faece9;color:#aa6257}.cd-list-tools{display:flex;justify-content:space-between;align-items:center;margin:-2px 0 12px}.cd-list-tools input{width:190px;border:1px solid #e5eae3;border-radius:5px;padding:8px 9px;font-size:13px;outline-color:#83a783}.cd-footer{text-align:right;color:#a3aca2;font-size:12px;padding:15px 2px}@media(max-width:700px){.cd-page{padding:18px 13px}.cd-header h1{font-size:23px}.cd-profile-info{width:100%;margin:8px 0 0;gap:15px;flex-wrap:wrap}.cd-profile-info span{min-width:125px}.cd-summary{padding:12px 8px}.cd-summary>div{padding:0 9px}.cd-summary strong{font-size:16px}.cd-summary em{display:block;margin-top:3px}.cd-tabs button{padding:10px 9px;font-size:12px}.cd-content{padding:13px}.cd-list-tools{align-items:flex-start;gap:9px;flex-direction:column}.cd-list-tools input{width:100%}}
`;

