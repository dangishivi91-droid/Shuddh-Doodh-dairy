import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./Inventory.css";

const products = [
  { id: "milk", name: "Fresh cow milk", category: "Milk", unit: "L", opening: 850, reorderAt: 250, purchaseRate: 42, saleRate: 60 },
  { id: "curd", name: "Fresh curd", category: "Cultured dairy", unit: "kg", opening: 120, reorderAt: 35, purchaseRate: 56, saleRate: 80 },
  { id: "paneer", name: "Paneer", category: "Dairy products", unit: "kg", opening: 55, reorderAt: 15, purchaseRate: 320, saleRate: 420 },
  { id: "ghee", name: "Pure ghee", category: "Dairy products", unit: "kg", opening: 28, reorderAt: 10, purchaseRate: 520, saleRate: 650 },
  { id: "butter", name: "White butter", category: "Dairy products", unit: "kg", opening: 40, reorderAt: 12, purchaseRate: 380, saleRate: 480 },
];

const movementTypes = ["Purchase", "Sale", "Production", "Wastage", "Adjustment"];

function localDateValue() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function createInitialTransactions() {
  const today = localDateValue();
  return [
    { id: 1, date: today, productId: "milk", type: "Purchase", quantity: 120, note: "Morning supplier delivery" },
    { id: 2, date: today, productId: "milk", type: "Sale", quantity: 188, note: "Retail and route dispatch" },
    { id: 3, date: today, productId: "milk", type: "Wastage", quantity: 4, note: "Spillage during handling" },
    { id: 4, date: today, productId: "milk", type: "Adjustment", quantity: 2, note: "Physical stock count" },
    { id: 5, date: today, productId: "curd", type: "Production", quantity: 36, note: "Morning production batch" },
    { id: 6, date: today, productId: "curd", type: "Sale", quantity: 27, note: "Retail and route dispatch" },
    { id: 7, date: today, productId: "curd", type: "Wastage", quantity: 1, note: "Quality check rejection" },
    { id: 8, date: today, productId: "paneer", type: "Production", quantity: 12, note: "Morning production batch" },
    { id: 9, date: today, productId: "paneer", type: "Sale", quantity: 14, note: "Retail and route dispatch" },
    { id: 10, date: today, productId: "paneer", type: "Wastage", quantity: 0.5, note: "Quality check rejection" },
    { id: 11, date: today, productId: "paneer", type: "Adjustment", quantity: -1, note: "Physical stock count" },
    { id: 12, date: today, productId: "ghee", type: "Production", quantity: 6, note: "Morning production batch" },
    { id: 13, date: today, productId: "ghee", type: "Sale", quantity: 3, note: "Retail and route dispatch" },
    { id: 14, date: today, productId: "butter", type: "Production", quantity: 8, note: "Morning production batch" },
    { id: 15, date: today, productId: "butter", type: "Sale", quantity: 11, note: "Retail and route dispatch" },
    { id: 16, date: today, productId: "butter", type: "Wastage", quantity: 0.5, note: "Quality check rejection" },
  ];
}

function stockImpact(transaction) {
  if (transaction.type === "Sale" || transaction.type === "Wastage") {
    return -transaction.quantity;
  }
  return transaction.quantity;
}

function formatQuantity(quantity) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(quantity);
}

function formatCurrency(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(date) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function Inventory() {
  const navigate = useNavigate();
  const [transactions, setTransactions] = useState(createInitialTransactions);
  const [filter, setFilter] = useState("All");
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    type: "Purchase",
    productId: products[0].id,
    quantity: "",
    date: localDateValue(),
    note: "",
  });

  const today = localDateValue();
  const productStock = useMemo(() => products.map((product) => {
    const productTransactions = transactions.filter((item) => item.productId === product.id);
    const closing = productTransactions.reduce(
      (stock, transaction) => stock + stockImpact(transaction),
      product.opening,
    );
    const total = (type) => productTransactions
      .filter((transaction) => transaction.type === type)
      .reduce((sum, transaction) => sum + Math.abs(transaction.quantity), 0);
    const adjustment = productTransactions
      .filter((transaction) => transaction.type === "Adjustment")
      .reduce((sum, transaction) => sum + transaction.quantity, 0);

    return {
      ...product,
      closing,
      purchases: total("Purchase"),
      sales: total("Sale"),
      production: total("Production"),
      wastage: total("Wastage"),
      adjustment,
      stockValue: closing * product.saleRate,
    };
  }), [transactions]);

  const todayTransactions = transactions.filter((transaction) => transaction.date === today);
  const todayPurchases = todayTransactions
    .filter((transaction) => transaction.type === "Purchase")
    .reduce((sum, transaction) => {
      const product = products.find((item) => item.id === transaction.productId);
      return sum + transaction.quantity * product.purchaseRate;
    }, 0);
  const todaySales = todayTransactions
    .filter((transaction) => transaction.type === "Sale")
    .reduce((sum, transaction) => {
      const product = products.find((item) => item.id === transaction.productId);
      return sum + transaction.quantity * product.saleRate;
    }, 0);
  const stockValue = productStock.reduce((sum, product) => sum + product.stockValue, 0);
  const lowStockCount = productStock.filter((product) => product.closing <= product.reorderAt).length;
  const visibleTransactions = transactions
    .filter((transaction) => filter === "All" || transaction.type === filter)
    .slice()
    .sort((left, right) => right.date.localeCompare(left.date) || right.id - left.id);

  function recordMovement(event) {
    event.preventDefault();
    const quantity = Number(form.quantity);
    const product = products.find((item) => item.id === form.productId);

    if (!Number.isFinite(quantity) || quantity === 0 || !product) {
      setNotice("Enter a valid non-zero quantity and product.");
      return;
    }

    if (form.type !== "Adjustment" && quantity < 0) {
      setNotice("Use a positive quantity. Only adjustments can be negative.");
      return;
    }

    const currentProduct = productStock.find((item) => item.id === product.id);
    const impact = form.type === "Sale" || form.type === "Wastage" ? -quantity : quantity;
    if (currentProduct.closing + impact < 0) {
      setNotice("This movement cannot reduce stock below zero.");
      return;
    }

    setTransactions((current) => [
      {
        id: Date.now(),
        date: form.date,
        productId: product.id,
        type: form.type,
        quantity,
        note: form.note.trim() || `${form.type} recorded`,
      },
      ...current,
    ]);
    setNotice(`${form.type} recorded for ${product.name}.`);
    setForm((current) => ({ ...current, quantity: "", note: "" }));
    setFormOpen(false);
  }

  return (
    <main className="inventory-page">
      <header className="inventory-header">
        <div>
          <button className="inventory-back" type="button" onClick={() => navigate("/home")}>← Dashboard</button>
          <p className="inventory-eyebrow">SHUDDH DAIRY FARM · STOCK CONTROL</p>
          <h1>Inventory</h1>
          <p className="inventory-subtitle">Track stock from opening balance through every movement to closing stock.</p>
        </div>
        <button className="inventory-primary-button" type="button" onClick={() => { setNotice(""); setFormOpen((open) => !open); }}>
          {formOpen ? "Close form" : "+ Record movement"}
        </button>
      </header>

      <section className="inventory-summary" aria-label="Inventory summary">
        <article className="inventory-summary-card">
          <span className="summary-icon sage">▤</span>
          <span className="summary-label">Products tracked</span>
          <strong>{products.length}</strong>
          <small>Across active product lines</small>
        </article>
        <article className="inventory-summary-card">
          <span className="summary-icon mint">₹</span>
          <span className="summary-label">Closing stock value</span>
          <strong>{formatCurrency(stockValue)}</strong>
          <small>Estimated at current retail rates</small>
        </article>
        <article className="inventory-summary-card">
          <span className="summary-icon blue">↓</span>
          <span className="summary-label">Purchases today</span>
          <strong>{formatCurrency(todayPurchases)}</strong>
          <small>Purchase cost for today’s receipts</small>
        </article>
        <article className="inventory-summary-card">
          <span className="summary-icon amber">↗</span>
          <span className="summary-label">Sales today</span>
          <strong>{formatCurrency(todaySales)}</strong>
          <small>Sales value for today’s dispatches</small>
        </article>
      </section>

      {formOpen && (
        <section className="movement-form-card" aria-labelledby="movement-form-title">
          <div className="inventory-section-heading">
            <div>
              <span className="inventory-eyebrow">STOCK ACTIVITY</span>
              <h2 id="movement-form-title">Record a movement</h2>
            </div>
          </div>
          <form className="movement-form" onSubmit={recordMovement}>
            <label>
              Movement type
              <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
                {movementTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            <label>
              Product
              <select value={form.productId} onChange={(event) => setForm({ ...form, productId: event.target.value })}>
                {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
              </select>
            </label>
            <label>
              Quantity {form.type === "Adjustment" ? "(negative to reduce)" : ""}
              <input
                type="number"
                min={form.type === "Adjustment" ? undefined : "0.1"}
                step="0.1"
                value={form.quantity}
                onChange={(event) => setForm({ ...form, quantity: event.target.value })}
                required
              />
            </label>
            <label>
              Date
              <input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} required />
            </label>
            <label className="movement-note">
              Note
              <input
                type="text"
                value={form.note}
                onChange={(event) => setForm({ ...form, note: event.target.value })}
                placeholder="Supplier, batch, or reason"
                maxLength={100}
              />
            </label>
            <button className="inventory-primary-button" type="submit">Save movement</button>
          </form>
        </section>
      )}

      <section className="inventory-stock-section">
        <div className="inventory-section-heading">
          <div>
            <span className="inventory-eyebrow">OPENING TO CLOSING</span>
            <h2>Product stock</h2>
          </div>
          {lowStockCount > 0 && <span className="low-stock-indicator">{lowStockCount} low-stock {lowStockCount === 1 ? "item" : "items"}</span>}
        </div>
        <div className="inventory-table-wrap">
          <table className="inventory-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Opening</th>
                <th>Purchases</th>
                <th>Sales</th>
                <th>Production</th>
                <th>Wastage</th>
                <th>Adjustments</th>
                <th>Closing</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {productStock.map((product) => (
                <tr key={product.id}>
                  <td><strong>{product.name}</strong><small>{product.category}</small></td>
                  <td>{formatQuantity(product.opening)} {product.unit}</td>
                  <td className="positive-stock">+{formatQuantity(product.purchases)} {product.unit}</td>
                  <td className="negative-stock">−{formatQuantity(product.sales)} {product.unit}</td>
                  <td className="positive-stock">+{formatQuantity(product.production)} {product.unit}</td>
                  <td className="negative-stock">−{formatQuantity(product.wastage)} {product.unit}</td>
                  <td className={product.adjustment < 0 ? "negative-stock" : "positive-stock"}>
                    {product.adjustment > 0 ? "+" : ""}{formatQuantity(product.adjustment)} {product.unit}
                  </td>
                  <td><strong>{formatQuantity(product.closing)} {product.unit}</strong></td>
                  <td><span className={`stock-status-pill ${product.closing <= product.reorderAt ? "low" : "healthy"}`}>
                    {product.closing <= product.reorderAt ? "Low stock" : "Healthy"}
                  </span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="inventory-movement-section">
        <div className="inventory-section-heading movement-heading">
          <div>
            <span className="inventory-eyebrow">PURCHASES · SALES · PRODUCTION · WASTAGE · ADJUSTMENTS</span>
            <h2>Stock movement ledger</h2>
          </div>
          <label className="movement-filter">
            <span className="visually-hidden">Filter movements</span>
            <select value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option>All</option>
              {movementTypes.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
        </div>
        <div className="inventory-table-wrap">
          <table className="inventory-table movement-table">
            <thead>
              <tr><th>Date</th><th>Product</th><th>Movement</th><th>Quantity</th><th>Notes</th></tr>
            </thead>
            <tbody>
              {visibleTransactions.length ? visibleTransactions.map((transaction) => {
                const product = products.find((item) => item.id === transaction.productId);
                const incoming = transaction.type === "Purchase" || transaction.type === "Production" || (transaction.type === "Adjustment" && transaction.quantity > 0);
                const quantityPrefix = transaction.type === "Adjustment" && transaction.quantity < 0 ? "−" : incoming ? "+" : "−";
                return (
                  <tr key={transaction.id}>
                    <td>{formatDate(transaction.date)}</td>
                    <td><strong>{product.name}</strong></td>
                    <td><span className={`movement-type ${transaction.type.toLowerCase()}`}>{transaction.type}</span></td>
                    <td className={incoming ? "positive-stock" : "negative-stock"}>{quantityPrefix}{formatQuantity(Math.abs(transaction.quantity))} {product.unit}</td>
                    <td>{transaction.note}</td>
                  </tr>
                );
              }) : <tr><td className="empty-ledger" colSpan="5">No movements match this filter.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {notice && <div className="inventory-toast" role="status">{notice}</div>}
    </main>
  );
}