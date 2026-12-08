import T from "../i18n/T";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useApi, useApiList } from "../api";
import "./Sales.css";

const statuses = ["Delivered", "Extra", "Pending", "Not delivered", "Customer absent", "Skipped", "Returned", "Cancelled"];
const areas = ["North", "South", "Central", "East"];
const routes = ["Route 1", "Route 2", "Route 3", "Route 4"];

function localDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

function getRevenue(delivery, products) {
  if (!isSale(delivery.status)) return 0;
  // Use the rate saved on the delivery so later price changes don't rewrite history.
  if (delivery.rate !== null && delivery.rate !== undefined) return Number(delivery.rate) * Number(delivery.quantity);
  const product = products.find((item) => item.id === delivery.product);
  return product ? product.price * Number(delivery.quantity) : 0;
}

export default function Sales() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { request } = useApi();
  const { data: apiProducts, error: productsError } = useApiList("products");
  const { reload: reloadCustomers, error: customersError } = useApiList("customers");
  const { data: apiDeliveries, reload: reloadDeliveries, error: deliveriesError } = useApiList("deliveries");
  const products = useMemo(() => apiProducts.map((product) => ({
    ...product,
    price: Number(product.sale_rate),
  })), [apiProducts]);
  const deliveries = useMemo(() => apiDeliveries.map((delivery) => ({
    ...delivery,
    quantity: Number(delivery.quantity),
  })), [apiDeliveries]);
  const [period, setPeriod] = useState("Daily");
  const [selectedDate, setSelectedDate] = useState(localDateValue());
  const [selectedMonth, setSelectedMonth] = useState(localDateValue().slice(0, 7));
  const [breakdown, setBreakdown] = useState("Product");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [formOpen, setFormOpen] = useState(searchParams.get("new") === "1");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    customer: "",
    productId: "",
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
  const salesTotal = scopedDeliveries.reduce((sum, item) => sum + getRevenue(item, products), 0);

  const breakdownRows = useMemo(() => {
    const key = breakdown === "Product" ? "product" : breakdown.toLowerCase();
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
        group.revenue += getRevenue(delivery, products);
      }
    });

    return [...groups.values()].sort((left, right) => right.revenue - left.revenue);
  }, [breakdown, products, scopedDeliveries]);

  const visibleDeliveries = scopedDeliveries
    .filter((delivery) => statusFilter === "All statuses" || delivery.status === statusFilter)
    .slice()
    .sort((left, right) => right.date.localeCompare(left.date) || right.id - left.id);

  async function recordDelivery(event) {
    event.preventDefault();
    const quantity = Number(form.quantity);
    if (!form.customer.trim() || !Number.isFinite(quantity) || quantity <= 0) {
      setNotice("Enter a customer name and a valid quantity.");
      return;
    }

    const selectedProductId = form.productId || String(products[0]?.id ?? "");
    if (!products.some((product) => String(product.id) === selectedProductId)) {
      setNotice("Add a product in Inventory before recording a delivery.");
      return;
    }

    try {
      const customerName = form.customer.trim();
      const currentCustomers = await reloadCustomers();
      let customer = currentCustomers.find((item) => item.name.toLowerCase() === customerName.toLowerCase());
      if (!customer) {
        customer = await request("customers", {
          method: "POST",
          body: JSON.stringify({ name: customerName }),
        });
      }

      await request("deliveries", {
        method: "POST",
        body: JSON.stringify({
          customer: customer.id,
          product: Number(selectedProductId),
          quantity,
          date: form.date,
          area: form.area,
          route: form.route,
          status: form.status,
        }),
      });
      await Promise.all([reloadDeliveries(), reloadCustomers()]);
      setNotice(`${form.status} delivery saved for ${customerName}.`);
      setForm((current) => ({ ...current, customer: "", quantity: "" }));
      setFormOpen(false);
    } catch (error) {
      setNotice(error.message);
    }
  }

  const periodLabel = period === "Daily"
    ? formatDate(selectedDate)
    : new Date(`${selectedMonth}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  return (
    <main className="sales-page">
      <header className="sales-header">
        <div>
          <button className="sales-back" type="button" onClick={() => navigate("/home")}><T>← Dashboard</T></button>
          <p className="sales-eyebrow"><T>SHUDDH DAIRY FARM · REVENUE & DELIVERY</T></p>
          <h1><T>Sales</T></h1>
          <p className="sales-subtitle"><T>Review daily and monthly sales across products, areas, and delivery routes.</T></p>
        </div>
        <button className="sales-primary-button" type="button" onClick={() => { setNotice(""); setFormOpen((open) => !open); }}>
          {formOpen ? "Close form" : "+ Record delivery"}
        </button>
      </header>

      <section className="sales-toolbar" aria-label="Sales period">
        <div className="sales-period-toggle">
          {["Daily", "Monthly"].map((item) => (
            <button key={item} type="button" className={period === item ? "active" : ""} onClick={() => setPeriod(item)}><T>{item}</T></button>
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
      {(productsError || customersError || deliveriesError) && (
        <p role="alert">{productsError || customersError || deliveriesError}</p>
      )}

      <section className="sales-summary" aria-label={`${period} sales summary`}>
        <article className="sales-summary-card">
          <span className="sales-summary-icon green">₹</span>
          <span className="sales-summary-label"><T>Sales revenue</T></span>
          <strong>{formatCurrency(salesTotal)}</strong>
          <small>{period.toLowerCase()} <T>delivered and extra orders</T></small>
        </article>
        <article className="sales-summary-card">
          <span className="sales-summary-icon blue">✓</span>
          <span className="sales-summary-label"><T>Delivered</T></span>
          <strong>{deliveredCount}</strong>
          <small><T>Completed regular deliveries</T></small>
        </article>
        <article className="sales-summary-card">
          <span className="sales-summary-icon amber">＋</span>
          <span className="sales-summary-label"><T>Extra deliveries</T></span>
          <strong>{extraCount}</strong>
          <small><T>Additional orders completed</T></small>
        </article>
        <article className="sales-summary-card">
          <span className="sales-summary-icon rose">↷</span>
          <span className="sales-summary-label"><T>Skipped / cancelled</T></span>
          <strong>{skippedCount + cancelledCount}</strong>
          <small>{skippedCount} <T>skipped ·</T> {cancelledCount} <T>cancelled</T></small>
        </article>
      </section>

      {formOpen && (
        <section className="sales-form-card" aria-labelledby="delivery-form-title">
          <div className="sales-section-heading">
            <div><span className="sales-eyebrow"><T>DELIVERY RECORD</T></span><h2 id="delivery-form-title"><T>Add a delivery</T></h2></div>
          </div>
          <form className="sales-form" onSubmit={recordDelivery}>
            <label><T>Customer</T><input value={form.customer} onChange={(event) => setForm({ ...form, customer: event.target.value })} placeholder="Customer name" required maxLength={70} /></label>
            <label><T>Product</T><select value={form.productId || String(products[0]?.id ?? "")} onChange={(event) => setForm({ ...form, productId: event.target.value })} required><option value="" disabled>Select a product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
            <label><T>Quantity</T><input type="number" min="0.01" step="0.01" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} required /></label>
            <label><T>Area</T><input value={form.area} onChange={(event) => setForm({ ...form, area: event.target.value })} required maxLength={40} /></label>
            <label><T>Route</T><input value={form.route} onChange={(event) => setForm({ ...form, route: event.target.value })} required maxLength={40} /></label>
            <label><T>Date</T><input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} required /></label>
            <label><T>Delivery status</T><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
            <button className="sales-primary-button" type="submit"><T>Save delivery</T></button>
          </form>
        </section>
      )}

      <section className="sales-breakdown-card">
        <div className="sales-section-heading sales-breakdown-heading">
          <div><span className="sales-eyebrow"><T>SALES PERFORMANCE</T></span><h2><T>Breakdown</T></h2></div>
          <div className="sales-breakdown-tabs" role="tablist" aria-label="Sales breakdown">
            {["Product", "Area", "Route"].map((item) => (
              <button key={item} type="button" role="tab" aria-selected={breakdown === item} className={breakdown === item ? "active" : ""} onClick={() => setBreakdown(item)}>{item}<T>-wise</T></button>
            ))}
          </div>
        </div>
        <div className="sales-table-wrap">
          <table className="sales-table">
            <thead>
              <tr>
                <th>{breakdown}</th>
                {breakdown === "Product" && <th><T>Quantity sold</T></th>}
                <th><T>Deliveries</T></th><th><T>Extra</T></th><th><T>Skipped</T></th><th><T>Cancelled</T></th><th><T>Sales value</T></th>
              </tr>
            </thead>
            <tbody>
              {breakdownRows.length ? breakdownRows.map((row) => {
                const product = breakdown === "Product" ? products.find((item) => item.id === row.id) : null;
                return (
                  <tr key={row.id}>
                    <td><strong>{row.name}</strong></td>
                    {breakdown === "Product" && <td>{formatQuantity(row.quantity)} {product?.unit || ""}</td>}
                    <td>{row.deliveries}</td><td>{row.extras}</td><td>{row.skipped}</td><td>{row.cancelled}</td>
                    <td className="sales-value">{formatCurrency(row.revenue)}</td>
                  </tr>
                );
              }) : <tr><td className="sales-empty" colSpan={breakdown === "Product" ? 7 : 6}><T>No sales data for this period.</T></td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sales-register-card">
        <div className="sales-section-heading sales-register-heading">
          <div><span className="sales-eyebrow"><T>DELIVERY OPERATIONS</T></span><h2><T>Delivery register</T></h2></div>
          <label className="sales-status-filter">
            <span className="sales-visually-hidden"><T>Filter by delivery status</T></span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option>All statuses</option>
              {statuses.map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
        </div>
        <div className="sales-table-wrap">
          <table className="sales-table delivery-table">
            <thead><tr><th><T>Date</T></th><th><T>Customer</T></th><th><T>Product</T></th><th><T>Area</T></th><th><T>Route</T></th><th><T>Quantity</T></th><th><T>Status</T></th><th><T>Sales value</T></th></tr></thead>
            <tbody>
              {visibleDeliveries.length ? visibleDeliveries.map((delivery) => {
                const product = products.find((item) => item.id === delivery.product);
                return (
                  <tr key={delivery.id}>
                    <td>{formatDate(delivery.date)}</td><td><strong>{delivery.customer_name}</strong></td><td>{product?.name || delivery.product_name}</td>
                    <td>{delivery.area}</td><td>{delivery.route}</td><td>{formatQuantity(delivery.quantity)} {product?.unit || ""}</td>
                    <td><span className={`delivery-status ${delivery.status.toLowerCase()}`}>{delivery.status}</span></td>
                    <td className="sales-value">{formatCurrency(getRevenue(delivery, products))}</td>
                  </tr>
                );
              }) : <tr><td className="sales-empty" colSpan="8"><T>No deliveries match this period and status.</T></td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {notice && <div className="sales-toast" role="status">{notice}</div>}
    </main>
  );
}