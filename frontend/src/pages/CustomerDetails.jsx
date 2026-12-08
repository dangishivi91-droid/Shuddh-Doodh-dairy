import T from "../i18n/T";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApi, useApiList } from "../api";
import PartyTools from "../Components/PartyTools";
import CustomerBilling from "../Components/CustomerBilling";

const sections = [
  "Daily delivery",
  "Monthly consumption",
  "Customer ledger",
  "Unpaid bills",
  "Payment history",
  "Outstanding ageing",
  "Inactive customers",
];

function Table({ headers, rows }) {
  return <div className="cd-table-wrap"><table className="cd-table"><thead><tr>{headers.map((header) => <th key={header}><T>{header}</T></th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div>;
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

function formatDate(value) {
  return value ? new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
}

function initials(name = "") {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || "").join("") || "C";
}

const NO_ACCOUNT = { balance: 0, advance: 0, rows: [], invoices: [], payments: [], error: "" };

// Balance, ledger, bills and payments come from billing, the same figures the customer sees.
function useCustomerAccount(id) {
  const { request } = useApi();
  const [state, setState] = useState({ id: null, ...NO_ACCOUNT });
  useEffect(() => {
    if (!id) return undefined;
    let active = true;
    Promise.all([
      request(`customers/${id}/ledger`),
      request(`invoices?customer=${id}`),
      request(`payments?customer=${id}`),
    ]).then(([ledger, invoices, payments]) => {
      if (active) setState({ id, ...NO_ACCOUNT, ...ledger, invoices, payments });
    }).catch((error) => { if (active) setState({ id, ...NO_ACCOUNT, error: error.message }); });
    return () => { active = false; };
  }, [request, id]);
  return state.id === id ? state : NO_ACCOUNT;
}

export default function CustomerDetails() {
  const [searchParams] = useSearchParams();
  const { request } = useApi();
  const { data: customers, reload: reloadCustomers, error: customersError } = useApiList("customers");
  const { data: allDeliveries, error: deliveriesError } = useApiList("deliveries");
  const { data: products, error: productsError } = useApiList("products");
  const [activeSection, setActiveSection] = useState(sections[0]);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(searchParams.get("id") || "");
  const [formOpen, setFormOpen] = useState(searchParams.get("new") === "1");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  const customer = customers.find((item) => String(item.id) === selectedId) || customers[0];
  const deliveries = customer
    ? allDeliveries.filter((item) => item.customer === customer.id).slice().sort((a, b) => b.date.localeCompare(a.date))
    : [];
  const account = useCustomerAccount(customer?.id);
  const invoices = account.invoices.filter((item) => item.status !== "void");
  const unpaid = invoices.filter((item) => Number(item.due) > 0);
  const receipts = account.payments.filter((item) => item.status !== "reversed");
  const outstanding = Number(account.balance);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const thisMonthDeliveries = deliveries.filter((item) => item.date.startsWith(thisMonth));
  const monthlyQuantity = thisMonthDeliveries.reduce((sum, item) => sum + Number(item.quantity), 0);
  const latestPayment = receipts.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  const filteredInactive = customers.filter((item) => !item.is_active && (
    `${item.name} ${item.phone}`.toLowerCase().includes(query.toLowerCase())
  ));

  async function addCustomer(event) {
    event.preventDefault();
    try {
      const created = await request("customers", {
        method: "POST",
        body: JSON.stringify({ ...form, name: form.name.trim(), is_active: true }),
      });
      await reloadCustomers();
      setSelectedId(String(created.id));
      setForm({ name: "", phone: "", address: "" });
      setFormOpen(false);
      setNotice("Customer added.");
    } catch (error) {
      setNotice(error.message);
    }
  }

  function renderSection() {
    switch (activeSection) {
      case "Daily delivery":
        return <Table headers={["Date", "Product", "Quantity", "Status"]} rows={deliveries.map((delivery) => [formatDate(delivery.date), delivery.product_name, `${delivery.quantity} units`, <span className="cd-badge green" key="status">{delivery.status}</span>])} />;
      case "Monthly consumption": {
        const byMonth = new Map();
        deliveries.forEach((delivery) => {
          const month = delivery.date.slice(0, 7);
          const product = products.find((item) => item.id === delivery.product);
          const row = byMonth.get(month) || { quantity: 0, value: 0 };
          row.quantity += Number(delivery.quantity);
          if (["Delivered", "Extra"].includes(delivery.status)) row.value += Number(delivery.quantity) * Number(delivery.rate || product?.sale_rate || 0);
          byMonth.set(month, row);
        });
        const rows = [...byMonth.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([month, values]) => [
          new Date(`${month}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
          `${values.quantity.toFixed(2)} units`,
          formatCurrency(values.value),
        ]);
        return <Table headers={["Month", "Quantity consumed", "Total value"]} rows={rows} />;
      }
      case "Customer ledger":
        return <Table headers={["Date", "Description", "Debit", "Credit", "Balance"]} rows={account.rows.map((row) => [row.date ? formatDate(row.date) : "—", row.description, formatCurrency(Number(row.debit)), formatCurrency(Number(row.credit)), formatCurrency(Number(row.balance))])} />;
      case "Unpaid bills":
        return <Table headers={["Bill", "Bill date", "Due date", "Amount", "Still due"]} rows={unpaid.map((bill) => [bill.number, formatDate(bill.invoice_date), formatDate(bill.due_date), formatCurrency(Number(bill.subtotal)), formatCurrency(Number(bill.due))])} />;
      case "Payment history":
        return <Table headers={["Date", "Method", "Reference", "Amount"]} rows={receipts.map((payment) => [formatDate(payment.date), payment.method || "—", payment.reference || payment.note || "—", formatCurrency(Number(payment.amount))])} />;
      case "Outstanding ageing":
        return <Table headers={["Bill", "Due date", "Days overdue", "Still due"]} rows={unpaid.map((bill) => [bill.number, formatDate(bill.due_date), Math.max(0, Math.floor((new Date() - new Date(`${bill.due_date}T00:00:00`)) / 86400000)), formatCurrency(Number(bill.due))])} />;
      case "Inactive customers":
        return <><div className="cd-list-tools"><span><T>Inactive customer records</T></span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search customers" aria-label="Search inactive customers" /></div><Table headers={["Customer", "Phone", "Last delivery", "Status"]} rows={filteredInactive.map((item) => [item.name, item.phone || "—", formatDate(allDeliveries.filter((delivery) => delivery.customer === item.id).sort((a, b) => b.date.localeCompare(a.date))[0]?.date), "Inactive"])} /></>;
      default:
        return null;
    }
  }

  return (
    <div className="cd-page">
      <style>{styles}</style>
      <header className="cd-header"><div><div className="cd-breadcrumb"><T>Customers</T> <span>/</span> <T>Customer detail</T></div><h1><T>Customer detail</T></h1></div><div className="cd-header-actions" style={{ display: "flex", alignItems: "center", gap: 8 }}>{customers.length > 0 && <select className="cd-button" value={customer ? String(customer.id) : ""} onChange={(event) => setSelectedId(event.target.value)} aria-label="Select customer">{customers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}<button className="cd-button" onClick={() => setFormOpen((open) => !open)}>{formOpen ? "Close" : "+ Add customer"}</button><button className="cd-button" onClick={() => window.print()}><T>Print</T></button></div></header>
      {(customersError || deliveriesError || account.error || productsError) && <p role="alert">{customersError || deliveriesError || account.error || productsError}</p>}
      {formOpen && <form className="cd-create-form" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12, padding: 16, marginBottom: 14, background: "#fff", border: "1px solid #e7ece5", borderRadius: 8 }} onSubmit={addCustomer}><label style={{ display: "grid", gap: 5 }}><T>Name</T><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength={100} required /></label><label style={{ display: "grid", gap: 5 }}><T>Phone</T><input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} maxLength={20} /></label><label style={{ display: "grid", gap: 5 }}><T>Address</T><input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label><button className="cd-button" type="submit"><T>Save customer</T></button></form>}
      {customer ? <section className="cd-profile"><div className="cd-avatar">{initials(customer.name)}</div><div className="cd-person"><h2>{customer.name}</h2><span><T>CUS-</T>{String(customer.id).padStart(4, "0")}</span></div><span className="cd-active">{customer.is_active ? "Active" : "Inactive"}</span><div className="cd-profile-info"><span><T>Phone</T><strong>{customer.phone || "—"}</strong></span><span><T>Address</T><strong>{customer.address || "—"}</strong></span><span><T>Customer since</T><strong>{formatDate(customer.joined_on)}</strong></span></div></section> : <section className="cd-profile"><div className="cd-person"><h2><T>No customer records yet</T></h2><span><T>Add a customer to get started.</T></span></div></section>}
      <section className="cd-summary"><div><small><T>Outstanding balance</T></small><strong>{formatCurrency(Math.max(0, outstanding))}</strong></div><div><small><T>This month’s consumption</T></small><strong>{monthlyQuantity.toFixed(2)} <T>units</T></strong></div><div><small><T>Last payment</T></small><strong>{latestPayment ? formatCurrency(Number(latestPayment.amount)) : "—"} <em>{latestPayment ? `· ${formatDate(latestPayment.date)}` : ""}</em></strong></div></section>
      <nav className="cd-tabs" aria-label="Customer information sections">{sections.map((section) => <button key={section} className={activeSection === section ? "active" : ""} onClick={() => setActiveSection(section)}><T>{section}</T></button>)}</nav>
      <section className="cd-content"><div className="cd-content-heading"><h3>{activeSection}</h3>{activeSection !== "Inactive customers" && <span>{activeSection === "Daily delivery" ? "Latest records" : "Customer records"}</span>}</div>{renderSection()}</section>
      {customer && <CustomerBilling key={customer.id} customer={customer} onSaved={reloadCustomers} />}
      <PartyTools kind="customers" party={customer} onImported={reloadCustomers} />
      <footer className="cd-footer"><T>Shuddh Dairy Farm · Customer records</T></footer>
      {notice && <div className="cd-toast" role="status">{notice}</div>}
    </div>
  );
}

const styles = `
*{box-sizing:border-box}.cd-page{min-height:100vh;background:#f6f8f4;color:#304336;font-family:Arial,Helvetica,sans-serif;padding:28px max(24px,calc((100vw - 1120px)/2));font-size:15px}.cd-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px}.cd-breadcrumb{font-size:14px;color:#879287;margin-bottom:8px}.cd-breadcrumb span{margin:0 8px;color:#b1bab0}.cd-header h1{font-size:26px;margin:0;font-weight:600}.cd-button{border:1px solid #dce5d9;background:#fff;color:#45674a;border-radius:6px;padding:8px 14px;font-size:14px;cursor:pointer}.cd-profile,.cd-summary,.cd-content{background:#fff;border:1px solid #e7ece5;border-radius:8px}.cd-profile{padding:17px;display:flex;align-items:center;gap:13px;flex-wrap:wrap}.cd-avatar{width:44px;height:44px;background:#e9f1e6;color:#4c7750;border-radius:50%;display:grid;place-items:center;font-size:15px;font-weight:700}.cd-person h2{font-size:18px;margin:0 0 5px}.cd-person span{font-size:13px;color:#929c92}.cd-active{background:#edf5eb;color:#56805b;border-radius:12px;padding:5px 9px;font-size:12px;margin-left:2px}.cd-profile-info{display:flex;gap:34px;margin-left:auto}.cd-profile-info span{font-size:12px;color:#98a198}.cd-profile-info strong{display:block;font-size:13px;font-weight:500;color:#526255;margin-top:5px}.cd-summary{margin-top:13px;padding:15px;display:grid;grid-template-columns:repeat(3,1fr)}.cd-summary>div{padding:0 17px;border-right:1px solid #edf0eb}.cd-summary>div:first-child{padding-left:2px}.cd-summary>div:last-child{border:0}.cd-summary small{display:block;font-size:12px;color:#929d92;margin-bottom:7px}.cd-summary strong{font-size:18px;font-weight:600;color:#3b5940}.cd-summary em{font-size:12px;color:#939d93;font-style:normal;font-weight:400}.cd-tabs{display:flex;gap:3px;overflow-x:auto;margin-top:20px;border-bottom:1px solid #e4e9e1}.cd-tabs button{white-space:nowrap;border:0;border-bottom:2px solid transparent;background:transparent;color:#788579;padding:11px 12px;font-size:13px;cursor:pointer}.cd-tabs button.active{color:#3d7047;border-color:#4b8054;font-weight:600}.cd-content{margin-top:14px;padding:17px;min-height:220px}.cd-content-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}.cd-content-heading h3{font-size:16px;margin:0;font-weight:600}.cd-content-heading>span,.cd-list-tools>span{font-size:12px;color:#97a197}.cd-table-wrap{overflow-x:auto}.cd-table{width:100%;border-collapse:collapse;text-align:left;min-width:480px}.cd-table th{background:#f7f9f5;color:#849084;font-weight:500;font-size:12px;padding:10px}.cd-table td{border-bottom:1px solid #eef1ec;padding:12px 10px;font-size:13px;color:#536255}.cd-table tbody tr:last-child td{border-bottom:0}.cd-badge{font-size:10px;padding:4px 8px;border-radius:12px}.cd-badge.green{background:#eef5ec;color:#5d835e}.cd-badge.amber{background:#faf3e5;color:#9d8249}.cd-badge.red{background:#faece9;color:#aa6257}.cd-list-tools{display:flex;justify-content:space-between;align-items:center;margin:-2px 0 12px}.cd-list-tools input{width:190px;border:1px solid #e5eae3;border-radius:5px;padding:8px 9px;font-size:13px;outline-color:#83a783}.cd-footer{text-align:right;color:#a3aca2;font-size:12px;padding:15px 2px}@media(max-width:700px){.cd-page{padding:18px 13px}.cd-header h1{font-size:23px}.cd-profile-info{width:100%;margin:8px 0 0;gap:15px;flex-wrap:wrap}.cd-profile-info span{min-width:125px}.cd-summary{padding:12px 8px}.cd-summary>div{padding:0 9px}.cd-summary strong{font-size:16px}.cd-summary em{display:block;margin-top:3px}.cd-tabs button{padding:10px 9px;font-size:12px}.cd-content{padding:13px}.cd-list-tools{align-items:flex-start;gap:9px;flex-direction:column}.cd-list-tools input{width:100%}}
`;

