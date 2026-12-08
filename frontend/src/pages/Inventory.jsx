import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useApi, useApiList } from "../api";
import "./Inventory.css";

const movementTypes = ["Purchase", "Sale", "Production", "Consumption", "Return", "Wastage", "Adjustment"];
const OUT_TYPES = ["Sale", "Wastage", "Consumption"];

function localDateValue() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function stockImpact(transaction) {
  if (OUT_TYPES.includes(transaction.type)) {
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
  const [searchParams] = useSearchParams();
  const { request } = useApi();
  const { data: apiProducts, reload: reloadProducts, error: productsError } = useApiList("products");
  const { data: apiMovements, reload: reloadMovements, error: movementsError } = useApiList("stock-movements");
  const products = useMemo(() => apiProducts.map((product) => ({
    ...product,
    opening: Number(product.opening_stock),
    reorderAt: Number(product.reorder_at),
    purchaseRate: Number(product.purchase_rate),
    saleRate: Number(product.sale_rate),
  })), [apiProducts]);
  const transactions = useMemo(() => apiMovements.map((movement) => ({
    ...movement,
    productId: movement.product,
    type: movement.movement_type,
    quantity: Number(movement.quantity),
  })), [apiMovements]);
  const [filter, setFilter] = useState("All");
  const [formOpen, setFormOpen] = useState(searchParams.get("new") === "movement");
  const [productFormOpen, setProductFormOpen] = useState(searchParams.get("new") === "product");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    type: "Purchase",
    productId: "",
    quantity: "",
    date: localDateValue(),
    note: "",
  });
  const [productForm, setProductForm] = useState({
    name: "",
    category: "",
    unit: "L",
    opening_stock: "",
    reorder_at: "",
    purchase_rate: "",
    sale_rate: "",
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
  }), [products, transactions]);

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

  async function recordMovement(event) {
    event.preventDefault();
    const quantity = Number(form.quantity);
    const selectedProductId = form.productId || String(products[0]?.id ?? "");
    const product = products.find((item) => String(item.id) === selectedProductId);

    if (!Number.isFinite(quantity) || quantity === 0 || !product) {
      setNotice("Enter a valid non-zero quantity and product.");
      return;
    }

    if (form.type === "Adjustment" && !form.note.trim()) {
      setNotice("Give a reason for the adjustment.");
      return;
    }

    if (form.type !== "Adjustment" && quantity < 0) {
      setNotice("Use a positive quantity. Only adjustments can be negative.");
      return;
    }

    const currentProduct = productStock.find((item) => item.id === product.id);
    const impact = OUT_TYPES.includes(form.type) ? -quantity : quantity;
    if (currentProduct.closing + impact < 0) {
      setNotice("This movement cannot reduce stock below zero.");
      return;
    }

    try {
      await request("stock-movements", {
        method: "POST",
        body: JSON.stringify({
          product: product.id,
          date: form.date,
          movement_type: form.type,
          quantity,
          note: form.note.trim(),
        }),
      });
      await reloadMovements();
      setNotice(`${form.type} recorded for ${product.name}.`);
      setForm((current) => ({ ...current, quantity: "", note: "" }));
      setFormOpen(false);
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function addProduct(event) {
    event.preventDefault();
    try {
      await request("products", {
        method: "POST",
        body: JSON.stringify({
          ...productForm,
          opening_stock: Number(productForm.opening_stock || 0),
          reorder_at: Number(productForm.reorder_at || 0),
          purchase_rate: Number(productForm.purchase_rate || 0),
          sale_rate: Number(productForm.sale_rate || 0),
          is_active: true,
        }),
      });
      await reloadProducts();
      setProductForm({ name: "", category: "", unit: "L", opening_stock: "", reorder_at: "", purchase_rate: "", sale_rate: "" });
      setProductFormOpen(false);
      setNotice("Product added.");
    } catch (error) {
      setNotice(error.message);
    }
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
        <div>
          <button className="inventory-primary-button" type="button" onClick={() => { setNotice(""); setProductFormOpen((open) => !open); }}>
            {productFormOpen ? "Close product form" : "+ Add product"}
          </button>
          <button className="inventory-primary-button" type="button" onClick={() => { setNotice(""); setFormOpen((open) => !open); }}>
            {formOpen ? "Close movement form" : "+ Record movement"}
          </button>
        </div>
      </header>
      {(productsError || movementsError) && <p role="alert">{productsError || movementsError}</p>}

      {productFormOpen && (
        <section className="movement-form-card" aria-labelledby="product-form-title">
          <div className="inventory-section-heading"><div><span className="inventory-eyebrow">PRODUCT CATALOG</span><h2 id="product-form-title">Add a product</h2></div></div>
          <form className="movement-form" onSubmit={addProduct}>
            <label>Name<input value={productForm.name} onChange={(event) => setProductForm({ ...productForm, name: event.target.value })} maxLength={100} required /></label>
            <label>Category<input value={productForm.category} onChange={(event) => setProductForm({ ...productForm, category: event.target.value })} maxLength={60} /></label>
            <label>Unit<input value={productForm.unit} onChange={(event) => setProductForm({ ...productForm, unit: event.target.value })} maxLength={20} required /></label>
            <label>Opening stock<input type="number" min="0" step="0.01" value={productForm.opening_stock} onChange={(event) => setProductForm({ ...productForm, opening_stock: event.target.value })} /></label>
            <label>Reorder at<input type="number" min="0" step="0.01" value={productForm.reorder_at} onChange={(event) => setProductForm({ ...productForm, reorder_at: event.target.value })} /></label>
            <label>Purchase rate<input type="number" min="0" step="0.01" value={productForm.purchase_rate} onChange={(event) => setProductForm({ ...productForm, purchase_rate: event.target.value })} /></label>
            <label>Sale rate<input type="number" min="0" step="0.01" value={productForm.sale_rate} onChange={(event) => setProductForm({ ...productForm, sale_rate: event.target.value })} /></label>
            <button className="inventory-primary-button" type="submit">Save product</button>
          </form>
        </section>
      )}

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
              <select value={form.productId || String(products[0]?.id ?? "")} onChange={(event) => setForm({ ...form, productId: event.target.value })} required>
                <option value="" disabled>Select a product</option>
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
                const incoming = transaction.type === "Adjustment" ? transaction.quantity > 0 : !OUT_TYPES.includes(transaction.type);
                const quantityPrefix = transaction.type === "Adjustment" && transaction.quantity < 0 ? "−" : incoming ? "+" : "−";
                return (
                  <tr key={transaction.id}>
                    <td>{formatDate(transaction.date)}</td>
                    <td><strong>{product?.name || transaction.product_name}</strong></td>
                    <td><span className={`movement-type ${transaction.type.toLowerCase()}`}>{transaction.type}</span></td>
                    <td className={incoming ? "positive-stock" : "negative-stock"}>{quantityPrefix}{formatQuantity(Math.abs(transaction.quantity))} {product?.unit || ""}</td>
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