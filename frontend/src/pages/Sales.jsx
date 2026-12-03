import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./Sales.css";

const products = [
  { id: "milk", name: "Fresh cow milk", unit: "L", price: 60 },
  { id: "curd", name: "Fresh curd", unit: "kg", price: 80 },
  { id: "paneer", name: "Paneer", unit: "kg", price: 420 },
  { id: "ghee", name: "Pure ghee", unit: "kg", price: 650 },
  { id: "butter", name: "White butter", unit: "kg", price: 480 },
];

const statuses = ["Delivered", "Extra", "Skipped", "Cancelled"];
const areas = ["North", "South", "Central", "East"];
const routes = ["Route 1", "Route 2", "Route 3", "Route 4"];

function localDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function currentMonthDate(daysBack) {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - daysBack));
  return localDateValue(date);
}

function createInitialDeliveries() {
  return [
    { id: 1, date: localDateValue(), customer: "Anita Sharma", productId: "milk", quantity: 2, area: "North", route: "Route 1", status: "Delivered" },
    { id: 2, date: localDateValue(), customer: "Manoj Patel", productId: "curd", quantity: 1, area: "North", route: "Route 1", status: "Delivered" },
    { id: 3, date: localDateValue(), customer: "Neha Joshi", productId: "paneer", quantity: 0.5, area: "Central", route: "Route 2", status: "Extra" },
    { id: 4, date: localDateValue(), customer: "Ravi Mehta", productId: "milk", quantity: 2, area: "South", route: "Route 3", status: "Skipped" },
    { id: 5, date: localDateValue(), customer: "Ritu Verma", productId: "ghee", quantity: 0.25, area: "Central", route: "Route 2", status: "Cancelled" },
    { id: 6, date: currentMonthDate(1), customer: "Kavita Shah", productId: "milk", quantity: 1, area: "East", route: "Route 4", status: "Delivered" },
    { id: 7, date: currentMonthDate(3), customer: "Amit Rao", productId: "paneer", quantity: 1, area: "South", route: "Route 3", status: "Delivered" },
    { id: 8, date: currentMonthDate(5), customer: "Sana Khan", productId: "ghee", quantity: 0.5, area: "Central", route: "Route 2", status: "Extra" },
    { id: 9, date: currentMonthDate(8), customer: "Deepak Singh", productId: "curd", quantity: 2, area: "North", route: "Route 1", status: "Delivered" },
    { id: 10, date: currentMonthDate(12), customer: "Pooja Nair", productId: "butter", quantity: 0.5, area: "East", route: "Route 4", status: "Delivered" },
    { id: 11, date: currentMonthDate(16), customer: "Vikram Das", productId: "milk", quantity: 3, area: "South", route: "Route 3", status: "Skipped" },
    { id: 12, date: currentMonthDate(20), customer: "Meera Iyer", productId: "paneer", quantity: 0.5, area: "Central", route: "Route 2", status: "Cancelled" },
  ];
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatQuantity(value) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
}

function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function isSale(status) {
  return status === "Delivered" || status === "Extra";
}

function getRevenue(delivery) {
  if (!isSale(delivery.status)) return 0;
  const product = products.find((item) => item.id === delivery.productId);
  return product ? product.price * delivery.quantity : 0;
}

export default function Sales() {
  const navigate = useNavigate();
  const [deliveries, setDeliveries] = useState(createInitialDeliveries);
  const [period, setPeriod] = useState("Daily");
  const [selectedDate, setSelectedDate] = useState(localDateValue());
  const [selectedMonth, setSelectedMonth] = useState(localDateValue().slice(0, 7));
  const [breakdown, setBreakdown] = useState("Product");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    customer: "",
    productId: products[0].id,
    quantity: "",
    area: areas[0],
    route: routes[0],
    date: localDateValue(),
    status: "Delivered",
  });

  const scopedDeliveries = useMemo(() => deliveries.filter((delivery) => (
    period === "Daily"
      ? delivery.date === selectedDate
      : delivery.date.slice(0, 7) === selectedMonth
  )), [deliveries, period, selectedDate, selectedMonth]);

  const deliveredCount = scopedDeliveries.filter((item) => item.status === "Delivered").length;
  const extraCount = scopedDeliveries.filter((item) => item.status === "Extra").length;
  const skippedCount = scopedDeliveries.filter((item) => item.status === "Skipped").length;
  const cancelledCount = scopedDeliveries.filter((item) => item.status === "Cancelled").length;
  const salesTotal = scopedDeliveries.reduce((sum, item) => sum + getRevenue(item), 0);

  const breakdownRows = useMemo(() => {
    const key = breakdown === "Product" ? "productId" : breakdown.toLowerCase();
    const labels = breakdown === "Product" ? products : null;
    const groups = new Map();

    scopedDeliveries.forEach((delivery) => {
      const groupKey = delivery[key];
      const label = breakdown === "Product"
        ? labels.find((item) => item.id === groupKey)?.name
        : groupKey;
      if (!groups.has(groupKey)) {
        groups.set(groupKey, { id: groupKey, name: label, deliveries: 0, extras: 0, skipped: 0, cancelled: 0, quantity: 0, revenue: 0 });
      }

      const group = groups.get(groupKey);
      group.deliveries += 1;
      group.extras += delivery.status === "Extra" ? 1 : 0;
      group.skipped += delivery.status === "Skipped" ? 1 : 0;
      group.cancelled += delivery.status === "Cancelled" ? 1 : 0;
      if (isSale(delivery.status)) {
        group.quantity += delivery.quantity;
        group.revenue += getRevenue(delivery);
      }
    });

    return [...groups.values()].sort((left, right) => right.revenue - left.revenue);
  }, [breakdown, scopedDeliveries]);

  const visibleDeliveries = scopedDeliveries
    .filter((delivery) => statusFilter === "All statuses" || delivery.status === statusFilter)
    .slice()
    .sort((left, right) => right.date.localeCompare(left.date) || right.id - left.id);

  function recordDelivery(event) {
    event.preventDefault();
    const quantity = Number(form.quantity);
    if (!form.customer.trim() || !Number.isFinite(quantity) || quantity <= 0) {
      setNotice("Enter a customer name and a valid quantity.");
      return;
    }

    setDeliveries((current) => [
      { ...form, id: Date.now(), customer: form.customer.trim(), quantity },
      ...current,
    ]);
    setNotice(`${form.status} delivery saved for ${form.customer.trim()}.`);
    setForm((current) => ({ ...current, customer: "", quantity: "" }));
    setFormOpen(false);
  }

  const periodLabel = period === "Daily"
    ? formatDate(selectedDate)
    : new Date(`${selectedMonth}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  return (
    <main className="sales-page">
      <header className="sales-header">
        <div>
          <button className="sales-back" type="button" onClick={() => navigate("/home")}>← Dashboard</button>
          <p className="sales-eyebrow">SHUDDH DAIRY FARM · REVENUE & DELIVERY</p>
          <h1>Sales</h1>
          <p className="sales-subtitle">Review daily and monthly sales across products, areas, and delivery routes.</p>
        </div>
        <button className="sales-primary-button" type="button" onClick={() => { setNotice(""); setFormOpen((open) => !open); }}>
          {formOpen ? "Close form" : "+ Record delivery"}
        </button>
      </header>

      <section className="sales-toolbar" aria-label="Sales period">
        <div className="sales-period-toggle">
          {["Daily", "Monthly"].map((item) => (
            <button key={item} type="button" className={period === item ? "active" : ""} onClick={() => setPeriod(item)}>{item}</button>
          ))}
        </div>
        <label className="sales-date-picker">
          <span>{period === "Daily" ? "Sales date" : "Sales month"}</span>
          <input
            type={period === "Daily" ? "date" : "month"}
            value={period === "Daily" ? selectedDate : selectedMonth}
            onChange={(event) => period === "Daily" ? setSelectedDate(event.target.value) : setSelectedMonth(event.target.value)}
          />
        </label>
        <span className="sales-period-label">{periodLabel}</span>
      </section>

      <section className="sales-summary" aria-label={`${period} sales summary`}>
        <article className="sales-summary-card">
          <span className="sales-summary-icon green">₹</span>
          <span className="sales-summary-label">Sales revenue</span>
          <strong>{formatCurrency(salesTotal)}</strong>
          <small>{period.toLowerCase()} delivered and extra orders</small>
        </article>
        <article className="sales-summary-card">
          <span className="sales-summary-icon blue">✓</span>
          <span className="sales-summary-label">Delivered</span>
          <strong>{deliveredCount}</strong>
          <small>Completed regular deliveries</small>
        </article>
        <article className="sales-summary-card">
          <span className="sales-summary-icon amber">＋</span>
          <span className="sales-summary-label">Extra deliveries</span>
          <strong>{extraCount}</strong>
          <small>Additional orders completed</small>
        </article>
        <article className="sales-summary-card">
          <span className="sales-summary-icon rose">↷</span>
          <span className="sales-summary-label">Skipped / cancelled</span>
          <strong>{skippedCount + cancelledCount}</strong>
          <small>{skippedCount} skipped · {cancelledCount} cancelled</small>
        </article>
      </section>

      {formOpen && (
        <section className="sales-form-card" aria-labelledby="delivery-form-title">
          <div className="sales-section-heading">
            <div><span className="sales-eyebrow">DELIVERY RECORD</span><h2 id="delivery-form-title">Add a delivery</h2></div>
          </div>
          <form className="sales-form" onSubmit={recordDelivery}>
            <label>Customer<input value={form.customer} onChange={(event) => setForm({ ...form, customer: event.target.value })} placeholder="Customer name" required maxLength={70} /></label>
            <label>Product<select value={form.productId} onChange={(event) => setForm({ ...form, productId: event.target.value })}>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
            <label>Quantity<input type="number" min="0.01" step="0.01" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} required /></label>
            <label>Area<input value={form.area} onChange={(event) => setForm({ ...form, area: event.target.value })} required maxLength={40} /></label>
            <label>Route<input value={form.route} onChange={(event) => setForm({ ...form, route: event.target.value })} required maxLength={40} /></label>
            <label>Date<input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} required /></label>
            <label>Delivery status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
            <button className="sales-primary-button" type="submit">Save delivery</button>
          </form>
        </section>
      )}

      <section className="sales-breakdown-card">
        <div className="sales-section-heading sales-breakdown-heading">
          <div><span className="sales-eyebrow">SALES PERFORMANCE</span><h2>Breakdown</h2></div>
          <div className="sales-breakdown-tabs" role="tablist" aria-label="Sales breakdown">
            {["Product", "Area", "Route"].map((item) => (
              <button key={item} type="button" role="tab" aria-selected={breakdown === item} className={breakdown === item ? "active" : ""} onClick={() => setBreakdown(item)}>{item}-wise</button>
            ))}
          </div>
        </div>
        <div className="sales-table-wrap">
          <table className="sales-table">
            <thead>
              <tr>
                <th>{breakdown}</th>
                {breakdown === "Product" && <th>Quantity sold</th>}
                <th>Deliveries</th><th>Extra</th><th>Skipped</th><th>Cancelled</th><th>Sales value</th>
              </tr>
            </thead>
            <tbody>
              {breakdownRows.length ? breakdownRows.map((row) => {
                const product = breakdown === "Product" ? products.find((item) => item.id === row.id) : null;
                return (
                  <tr key={row.id}>
                    <td><strong>{row.name}</strong></td>
                    {breakdown === "Product" && <td>{formatQuantity(row.quantity)} {product.unit}</td>}
                    <td>{row.deliveries}</td><td>{row.extras}</td><td>{row.skipped}</td><td>{row.cancelled}</td>
                    <td className="sales-value">{formatCurrency(row.revenue)}</td>
                  </tr>
                );
              }) : <tr><td className="sales-empty" colSpan={breakdown === "Product" ? 7 : 6}>No sales data for this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sales-register-card">
        <div className="sales-section-heading sales-register-heading">
          <div><span className="sales-eyebrow">DELIVERY OPERATIONS</span><h2>Delivery register</h2></div>
          <label className="sales-status-filter">
            <span className="sales-visually-hidden">Filter by delivery status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option>All statuses</option>
              {statuses.map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
        </div>
        <div className="sales-table-wrap">
          <table className="sales-table delivery-table">
            <thead><tr><th>Date</th><th>Customer</th><th>Product</th><th>Area</th><th>Route</th><th>Quantity</th><th>Status</th><th>Sales value</th></tr></thead>
            <tbody>
              {visibleDeliveries.length ? visibleDeliveries.map((delivery) => {
                const product = products.find((item) => item.id === delivery.productId);
                return (
                  <tr key={delivery.id}>
                    <td>{formatDate(delivery.date)}</td><td><strong>{delivery.customer}</strong></td><td>{product.name}</td>
                    <td>{delivery.area}</td><td>{delivery.route}</td><td>{formatQuantity(delivery.quantity)} {product.unit}</td>
                    <td><span className={`delivery-status ${delivery.status.toLowerCase()}`}>{delivery.status}</span></td>
                    <td className="sales-value">{formatCurrency(getRevenue(delivery))}</td>
                  </tr>
                );
              }) : <tr><td className="sales-empty" colSpan="8">No deliveries match this period and status.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {notice && <div className="sales-toast" role="status">{notice}</div>}
    </main>
  );
}