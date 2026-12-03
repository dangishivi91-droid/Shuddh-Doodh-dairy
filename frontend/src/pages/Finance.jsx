import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./Finance.css";

const transactionTypes = [
  "Sale invoice",
  "Customer receipt",
  "Vendor bill",
  "Vendor payment",
  "Expense",
];
const paymentMethods = ["Cash", "UPI", "Bank"];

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

function createInitialTransactions() {
  return [
    { id: 1, date: localDateValue(), type: "Sale invoice", party: "Anita Sharma", amount: 6000 },
    { id: 2, date: localDateValue(), type: "Customer receipt", party: "Anita Sharma", amount: 3000, method: "UPI" },
    { id: 3, date: localDateValue(), type: "Customer receipt", party: "Manoj Patel", amount: 2000, method: "Cash" },
    { id: 4, date: localDateValue(), type: "Vendor bill", party: "Rajesh Kumar", amount: 3000 },
    { id: 5, date: localDateValue(), type: "Vendor payment", party: "Rajesh Kumar", amount: 1500, method: "Bank" },
    { id: 6, date: localDateValue(), type: "Expense", party: "Fuel and delivery", amount: 1800, method: "Cash" },
    { id: 7, date: currentMonthDate(2), type: "Sale invoice", party: "Sita Rao", amount: 3200 },
    { id: 8, date: currentMonthDate(3), type: "Customer receipt", party: "Sita Rao", amount: 1500, method: "Bank" },
    { id: 9, date: currentMonthDate(4), type: "Vendor bill", party: "Morning milk intake", amount: 2200 },
    { id: 10, date: currentMonthDate(5), type: "Vendor payment", party: "Morning milk intake", amount: 1400, method: "UPI" },
    { id: 11, date: currentMonthDate(6), type: "Expense", party: "Packaging supplies", amount: 1250, method: "UPI" },
    { id: 12, date: currentMonthDate(8), type: "Sale invoice", party: "Pooja Shah", amount: 2600 },
    { id: 13, date: currentMonthDate(10), type: "Vendor bill", party: "Feed and supplies", amount: 1800 },
    { id: 14, date: currentMonthDate(11), type: "Customer receipt", party: "Pooja Shah", amount: 2400, method: "UPI" },
    { id: 15, date: currentMonthDate(12), type: "Vendor payment", party: "Feed and supplies", amount: 1200, method: "Cash" },
    { id: 16, date: currentMonthDate(14), type: "Expense", party: "Utilities", amount: 3200, method: "Bank" },
    { id: 17, date: currentMonthDate(17), type: "Sale invoice", party: "Route customers", amount: 5500 },
    { id: 18, date: currentMonthDate(18), type: "Vendor bill", party: "Dairy ingredients", amount: 1200 },
    { id: 19, date: currentMonthDate(20), type: "Customer receipt", party: "Route customers", amount: 4000, method: "Cash" },
    { id: 20, date: currentMonthDate(23), type: "Expense", party: "Equipment repairs", amount: 950, method: "Cash" },
  ];
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function isInflow(type) {
  return type === "Customer receipt";
}

function isOutflow(type) {
  return type === "Vendor payment" || type === "Expense";
}

export default function Finance() {
  const navigate = useNavigate();
  const [transactions, setTransactions] = useState(createInitialTransactions);
  const [period, setPeriod] = useState("Daily");
  const [selectedDate, setSelectedDate] = useState(localDateValue());
  const [selectedMonth, setSelectedMonth] = useState(localDateValue().slice(0, 7));
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    type: "Customer receipt",
    party: "",
    amount: "",
    method: "Cash",
    date: localDateValue(),
  });

  const startDate = period === "Daily" ? selectedDate : `${selectedMonth}-01`;
  const endDate = period === "Daily"
    ? selectedDate
    : localDateValue(new Date(Number(selectedMonth.slice(0, 4)), Number(selectedMonth.slice(5, 7)), 0));
  const periodTransactions = useMemo(
    () => transactions.filter((item) => item.date >= startDate && item.date <= endDate),
    [transactions, startDate, endDate],
  );
  const balanceTransactions = transactions.filter((item) => item.date <= endDate);

  const amounts = useMemo(() => {
    const sumType = (items, type) => items
      .filter((item) => item.type === type)
      .reduce((sum, item) => sum + item.amount, 0);
    const collections = sumType(periodTransactions, "Customer receipt");
    const vendorPayments = sumType(periodTransactions, "Vendor payment");
    const expenses = sumType(periodTransactions, "Expense");
    const revenue = sumType(periodTransactions, "Sale invoice");
    const costOfGoods = sumType(periodTransactions, "Vendor bill");
    const receivables = sumType(balanceTransactions, "Sale invoice") - sumType(balanceTransactions, "Customer receipt");
    const payables = sumType(balanceTransactions, "Vendor bill") - sumType(balanceTransactions, "Vendor payment");

    return {
      cash: periodTransactions.filter((item) => item.type === "Customer receipt" && item.method === "Cash").reduce((sum, item) => sum + item.amount, 0),
      upi: periodTransactions.filter((item) => item.type === "Customer receipt" && item.method === "UPI").reduce((sum, item) => sum + item.amount, 0),
      bank: periodTransactions.filter((item) => item.type === "Customer receipt" && item.method === "Bank").reduce((sum, item) => sum + item.amount, 0),
      collections,
      vendorPayments,
      expenses,
      revenue,
      costOfGoods,
      receivables,
      payables,
      grossProfit: revenue - costOfGoods,
      netProfit: revenue - costOfGoods - expenses,
      cashInflow: collections,
      cashOutflow: vendorPayments + expenses,
    };
  }, [periodTransactions, balanceTransactions]);

  const methodSummary = [
    { name: "Cash", value: amounts.cash, className: "cash" },
    { name: "UPI", value: amounts.upi, className: "upi" },
    { name: "Bank", value: amounts.bank, className: "bank" },
  ];
  const maxMethodValue = Math.max(...methodSummary.map((item) => item.value), 1);
  const visibleTransactions = periodTransactions
    .slice()
    .sort((left, right) => right.date.localeCompare(left.date) || right.id - left.id);

  function recordTransaction(event) {
    event.preventDefault();
    const amount = Number(form.amount);
    if (!form.party.trim() || !Number.isFinite(amount) || amount <= 0) {
      setNotice("Enter a description or party and a valid amount.");
      return;
    }

    const transaction = {
      id: Date.now(),
      date: form.date,
      type: form.type,
      party: form.party.trim(),
      amount,
      ...(form.type !== "Sale invoice" && form.type !== "Vendor bill" ? { method: form.method } : {}),
    };
    setTransactions((current) => [transaction, ...current]);
    setNotice(`${form.type} recorded.`);
    setForm((current) => ({ ...current, party: "", amount: "" }));
    setFormOpen(false);
  }

  const periodLabel = period === "Daily"
    ? formatDate(selectedDate)
    : new Date(`${selectedMonth}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  return (
    <main className="finance-page">
      <header className="finance-header">
        <div>
          <button className="finance-back" type="button" onClick={() => navigate("/home")}>← Dashboard</button>
          <p className="finance-eyebrow">SHUDDH DAIRY FARM · ACCOUNTS</p>
          <h1>Finance report</h1>
          <p className="finance-subtitle">Track collections, obligations, expenses, cash flow, and profitability.</p>
        </div>
        <button className="finance-primary-button" type="button" onClick={() => { setNotice(""); setFormOpen((open) => !open); }}>
          {formOpen ? "Close form" : "+ Add transaction"}
        </button>
      </header>

      <section className="finance-toolbar" aria-label="Finance report period">
        <div className="finance-period-toggle">
          {["Daily", "Monthly"].map((item) => (
            <button key={item} type="button" className={period === item ? "active" : ""} onClick={() => setPeriod(item)}>{item}</button>
          ))}
        </div>
        <label className="finance-date-picker">
          <span>{period === "Daily" ? "Report date" : "Report month"}</span>
          <input
            type={period === "Daily" ? "date" : "month"}
            value={period === "Daily" ? selectedDate : selectedMonth}
            onChange={(event) => period === "Daily" ? setSelectedDate(event.target.value) : setSelectedMonth(event.target.value)}
          />
        </label>
        <span className="finance-period-label">{periodLabel}</span>
      </section>

      <section className="finance-summary" aria-label={`${period} financial summary`}>
        <article className="finance-summary-card">
          <span className="finance-summary-icon green">₹</span>
          <span className="finance-summary-label">Customer collections</span>
          <strong>{formatCurrency(amounts.collections)}</strong>
          <small>Cash, UPI and bank receipts</small>
        </article>
        <article className="finance-summary-card">
          <span className="finance-summary-icon amber">↗</span>
          <span className="finance-summary-label">Vendor payables</span>
          <strong>{formatCurrency(amounts.payables)}</strong>
          <small>Outstanding as of {periodLabel}</small>
        </article>
        <article className="finance-summary-card">
          <span className="finance-summary-icon blue">↙</span>
          <span className="finance-summary-label">Customer receivables</span>
          <strong>{formatCurrency(amounts.receivables)}</strong>
          <small>Outstanding as of {periodLabel}</small>
        </article>
        <article className="finance-summary-card">
          <span className="finance-summary-icon rose">−</span>
          <span className="finance-summary-label">Expenses</span>
          <strong>{formatCurrency(amounts.expenses)}</strong>
          <small>Recorded for this {period.toLowerCase()} period</small>
        </article>
      </section>

      {formOpen && (
        <section className="finance-form-card" aria-labelledby="finance-form-title">
          <div className="finance-section-heading">
            <div><span className="finance-eyebrow">LEDGER ENTRY</span><h2>Add a transaction</h2></div>
          </div>
          <form className="finance-form" onSubmit={recordTransaction}>
            <label>Transaction type
              <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
                {transactionTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            <label>{form.type === "Expense" ? "Expense description" : "Customer / vendor"}
              <input value={form.party} onChange={(event) => setForm({ ...form, party: event.target.value })} placeholder="Name or description" maxLength={80} required />
            </label>
            <label>Amount (₹)
              <input type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} required />
            </label>
            {form.type !== "Sale invoice" && form.type !== "Vendor bill" && (
              <label>Payment method
                <select value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}>
                  {paymentMethods.map((method) => <option key={method}>{method}</option>)}
                </select>
              </label>
            )}
            <label>Date
              <input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} required />
            </label>
            <button className="finance-primary-button" type="submit">Save transaction</button>
          </form>
        </section>
      )}

      <section className="finance-analysis-grid">
        <article className="finance-panel">
          <div className="finance-section-heading">
            <div><span className="finance-eyebrow">RECEIPTS</span><h2>Payment method summary</h2></div>
            <strong className="panel-total">{formatCurrency(amounts.collections)}</strong>
          </div>
          <div className="method-list">
            {methodSummary.map((method) => (
              <div className="method-row" key={method.name}>
                <div className="method-row-top"><span>{method.name}</span><strong>{formatCurrency(method.value)}</strong></div>
                <div className="method-track"><span className={method.className} style={{ width: `${(method.value / maxMethodValue) * 100}%` }} /></div>
              </div>
            ))}
          </div>
          <p className="finance-note">Collections are customer receipts recorded during the selected period.</p>
        </article>

        <article className="finance-panel cashflow-panel">
          <div className="finance-section-heading">
            <div><span className="finance-eyebrow">CASH FLOW</span><h2>Money in vs. money out</h2></div>
          </div>
          <div className="cashflow-line"><span>Cash inflow</span><strong className="money-positive">+{formatCurrency(amounts.cashInflow)}</strong></div>
          <div className="cashflow-line"><span>Vendor payments</span><strong>{formatCurrency(amounts.vendorPayments)}</strong></div>
          <div className="cashflow-line"><span>Expenses paid</span><strong>{formatCurrency(amounts.expenses)}</strong></div>
          <div className="cashflow-net"><span>Net cash flow</span><strong className={amounts.cashInflow - amounts.cashOutflow >= 0 ? "money-positive" : "money-negative"}>{formatCurrency(amounts.cashInflow - amounts.cashOutflow)}</strong></div>
        </article>
      </section>

      <section className="finance-panel profit-loss-panel">
        <div className="finance-section-heading">
          <div><span className="finance-eyebrow">PERFORMANCE</span><h2>Profit & loss</h2></div>
          <span className="finance-period-chip">{periodLabel}</span>
        </div>
        <div className="profit-loss-table">
          <div><span>Sales revenue</span><strong>{formatCurrency(amounts.revenue)}</strong></div>
          <div><span>Cost of goods / vendor bills</span><strong>− {formatCurrency(amounts.costOfGoods)}</strong></div>
          <div className="profit-subtotal"><span>Gross profit</span><strong>{formatCurrency(amounts.grossProfit)}</strong></div>
          <div><span>Operating expenses</span><strong>− {formatCurrency(amounts.expenses)}</strong></div>
          <div className="profit-total"><span>Net profit / (loss)</span><strong className={amounts.netProfit >= 0 ? "money-positive" : "money-negative"}>{formatCurrency(amounts.netProfit)}</strong></div>
        </div>
      </section>

      <section className="finance-panel ledger-panel">
        <div className="finance-section-heading">
          <div><span className="finance-eyebrow">ACCOUNT ACTIVITY</span><h2>Transactions</h2></div>
          <span className="finance-period-chip">{visibleTransactions.length} entries</span>
        </div>
        <div className="finance-table-wrap">
          <table className="finance-table">
            <thead><tr><th>Date</th><th>Transaction</th><th>Customer / vendor / description</th><th>Method</th><th>Amount</th></tr></thead>
            <tbody>
              {visibleTransactions.length ? visibleTransactions.map((transaction) => (
                <tr key={transaction.id}>
                  <td>{formatDate(transaction.date)}</td>
                  <td><span className={`transaction-type ${transaction.type.toLowerCase().replaceAll(" ", "-")}`}>{transaction.type}</span></td>
                  <td><strong>{transaction.party}</strong></td>
                  <td>{transaction.method || "—"}</td>
                  <td className={isInflow(transaction.type) || transaction.type === "Sale invoice" ? "money-positive" : isOutflow(transaction.type) || transaction.type === "Vendor bill" ? "money-negative" : ""}>
                    {isOutflow(transaction.type) || transaction.type === "Vendor bill" ? "− " : ""}{formatCurrency(transaction.amount)}
                  </td>
                </tr>
              )) : <tr><td className="finance-empty" colSpan="5">No transactions recorded for this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {notice && <div className="finance-toast" role="status">{notice}</div>}
    </main>
  );
}