import T from "../i18n/T";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useApi, useApiList } from "../api";
import "./Collection.css";

const milkTypes = ["Cow milk", "Buffalo milk"];
const qualityResults = ["Passed", "Needs review", "Rejected"];

function localDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatQuantity(value) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(value);
}

function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function summarizeRecords(records, key, labelFor) {
  const groups = new Map();
  records.forEach((record) => {
    const groupKey = record[key];
    if (!groups.has(groupKey)) {
      groups.set(groupKey, { id: groupKey, name: labelFor ? labelFor(groupKey) : groupKey, intakes: 0, quantity: 0, fatTotal: 0, snfTotal: 0, qualityIssues: 0 });
    }

    const group = groups.get(groupKey);
    group.intakes += 1;
    group.quantity += record.quantity;
    group.fatTotal += record.fat * record.quantity;
    group.snfTotal += record.snf * record.quantity;
    group.qualityIssues += record.result === "Passed" ? 0 : 1;
  });

  return [...groups.values()]
    .map((group) => ({
      ...group,
      averageFat: group.quantity ? group.fatTotal / group.quantity : 0,
      averageSnf: group.quantity ? group.snfTotal / group.quantity : 0,
    }))
    .sort((left, right) => right.quantity - left.quantity);
}

export default function Collection() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { request } = useApi();
  const { data: apiRecords, reload: reloadRecords, error: recordsError } = useApiList("collections");
  const { data: vendors, reload: reloadVendors, error: vendorsError } = useApiList("vendors");
  const records = apiRecords.map((record) => ({
    ...record,
    vendor: record.vendor_name,
    milkType: record.milk_type,
    quantity: Number(record.quantity),
    fat: Number(record.fat),
    snf: Number(record.snf),
    temperature: Number(record.temperature),
  }));
  const [period, setPeriod] = useState("Daily");
  const [selectedDate, setSelectedDate] = useState(localDateValue());
  const [selectedMonth, setSelectedMonth] = useState(localDateValue().slice(0, 7));
  const [formOpen, setFormOpen] = useState(searchParams.get("new") === "1");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    vendor: "",
    milkType: milkTypes[0],
    quantity: "",
    shift: "Morning",
    date: localDateValue(),
    fat: "",
    snf: "",
    temperature: "",
    result: "Passed",
    ratePerLitre: "",
  });


  const scopedRecords = useMemo(() => records.filter((record) => (
    period === "Daily"
      ? record.date === selectedDate
      : record.date.slice(0, 7) === selectedMonth
  )), [records, period, selectedDate, selectedMonth]);

  const totalQuantity = scopedRecords.reduce((sum, record) => sum + record.quantity, 0);
  const vendorCount = new Set(scopedRecords.map((record) => record.vendor)).size;
  const passedCount = scopedRecords.filter((record) => record.result === "Passed").length;
  const qualityIssueCount = scopedRecords.length - passedCount;
  const weightedFat = totalQuantity
    ? scopedRecords.reduce((sum, record) => sum + record.fat * record.quantity, 0) / totalQuantity
    : 0;
  const weightedSnf = totalQuantity
    ? scopedRecords.reduce((sum, record) => sum + record.snf * record.quantity, 0) / totalQuantity
    : 0;

  const vendorSummary = useMemo(
    () => summarizeRecords(scopedRecords, "vendor"),
    [scopedRecords],
  );
  const milkSummary = useMemo(
    () => summarizeRecords(scopedRecords, "milkType"),
    [scopedRecords],
  );
  const visibleRecords = scopedRecords.slice().sort(
    (left, right) => right.date.localeCompare(left.date) || right.id - left.id,
  );

  async function recordIntake(event) {
    event.preventDefault();
    const quantity = Number(form.quantity);
    const fat = Number(form.fat);
    const snf = Number(form.snf);
    const temperature = Number(form.temperature);

    if (!form.vendor.trim() || !Number.isFinite(quantity) || quantity <= 0 ||
      !Number.isFinite(fat) || fat < 0 || !Number.isFinite(snf) || snf < 0 ||
      !Number.isFinite(temperature)) {
      setNotice("Enter a vendor, positive quantity, and valid quality test values.");
      return;
    }

    try {
      const vendorName = form.vendor.trim();
      const currentVendors = await reloadVendors();
      let vendor = currentVendors.find((item) => item.name.toLowerCase() === vendorName.toLowerCase());
      if (!vendor) {
        vendor = await request("vendors", {
          method: "POST",
          body: JSON.stringify({ name: vendorName, milk_type: form.milkType }),
        });
      }

      await request("collections", {
        method: "POST",
        body: JSON.stringify({
          vendor: vendor.id,
          date: form.date,
          shift: form.shift,
          milk_type: form.milkType,
          quantity,
          fat,
          snf,
          temperature,
          result: form.result,
          rate_per_litre: Number(form.ratePerLitre || 0),
        }),
      });
      await Promise.all([reloadRecords(), reloadVendors()]);
      setNotice(`Intake saved for ${vendorName}.`);
      setForm((current) => ({ ...current, vendor: "", quantity: "", fat: "", snf: "", temperature: "", ratePerLitre: "" }));
      setFormOpen(false);
    } catch (error) {
      setNotice(error.message);
    }
  }

  const periodLabel = period === "Daily"
    ? formatDate(selectedDate)
    : new Date(`${selectedMonth}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  return (
    <main className="collection-page">
      <header className="collection-header">
        <div>
          <button className="collection-back" type="button" onClick={() => navigate("/home")}><T>← Dashboard</T></button>
          <p className="collection-eyebrow"><T>SHUDDH DAIRY FARM · PROCUREMENT</T></p>
          <h1><T>Collection report</T></h1>
          <p className="collection-subtitle"><T>Track vendor milk intake, quality testing, and collection totals.</T></p>
        </div>
        <button className="collection-primary-button" type="button" onClick={() => { setNotice(""); setFormOpen((open) => !open); }}>
          {formOpen ? "Close form" : "+ Record intake"}
        </button>
      </header>

      <section className="collection-toolbar" aria-label="Collection report period">
        <div className="collection-period-toggle">
          {["Daily", "Monthly"].map((item) => (
            <button key={item} type="button" className={period === item ? "active" : ""} onClick={() => setPeriod(item)}><T>{item}</T></button>
          ))}
        </div>
        <label className="collection-date-picker">
          <span>{period === "Daily" ? "Collection date" : "Collection month"}</span>
          <input
            type={period === "Daily" ? "date" : "month"}
            value={period === "Daily" ? selectedDate : selectedMonth}
            onChange={(event) => period === "Daily" ? setSelectedDate(event.target.value) : setSelectedMonth(event.target.value)}
          />
        </label>
        <span className="collection-period-label">{periodLabel}</span>
      </section>
      {(recordsError || vendorsError) && <p role="alert">{recordsError || vendorsError}</p>}

      <section className="collection-summary" aria-label={`${period} collection summary`}>
        <article className="collection-summary-card">
          <span className="collection-summary-icon green">◉</span>
          <span className="collection-summary-label"><T>Milk collected</T></span>
          <strong>{formatQuantity(totalQuantity)} L</strong>
          <small>{scopedRecords.length} <T>intake records</T></small>
        </article>
        <article className="collection-summary-card">
          <span className="collection-summary-icon blue">♙</span>
          <span className="collection-summary-label"><T>Vendors supplied</T></span>
          <strong>{vendorCount}</strong>
          <small><T>Unique vendors for this period</T></small>
        </article>
        <article className="collection-summary-card">
          <span className="collection-summary-icon sage">◌</span>
          <span className="collection-summary-label"><T>Average quality</T></span>
          <strong>{weightedFat.toFixed(1)}% <small><T>fat</T></small> · {weightedSnf.toFixed(1)}% <small><T>SNF</T></small></strong>
          <small><T>Weighted by intake quantity</T></small>
        </article>
        <article className="collection-summary-card">
          <span className={`collection-summary-icon ${qualityIssueCount ? "amber" : "green"}`}>✓</span>
          <span className="collection-summary-label"><T>Quality checks</T></span>
          <strong>{passedCount} / {scopedRecords.length}</strong>
          <small>{qualityIssueCount} <T>need review or were rejected</T></small>
        </article>
      </section>

      {formOpen && (
        <section className="collection-form-card" aria-labelledby="intake-form-title">
          <div className="collection-section-heading">
            <div><span className="collection-eyebrow"><T>VENDOR INTAKE & TESTING</T></span><h2><T>Record milk collection</T></h2></div>
          </div>
          <form className="collection-form" onSubmit={recordIntake}>
            <label><T>Vendor</T><input list="collection-vendors" value={form.vendor} onChange={(event) => setForm({ ...form, vendor: event.target.value })} placeholder="Vendor name" maxLength={100} required /><datalist id="collection-vendors">{vendors.map((vendor) => <option key={vendor.id} value={vendor.name} />)}</datalist></label>
            <label><T>Milk type</T><select value={form.milkType} onChange={(event) => setForm({ ...form, milkType: event.target.value })}>{milkTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
            <label><T>Quantity (L)</T><input type="number" min="0.1" step="0.1" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} required /></label>
            <label><T>Shift</T><select value={form.shift} onChange={(event) => setForm({ ...form, shift: event.target.value })}><option>Morning</option><option>Evening</option></select></label>
            <label><T>Fat (%)</T><input type="number" min="0" max="20" step="0.1" value={form.fat} onChange={(event) => setForm({ ...form, fat: event.target.value })} required /></label>
            <label><T>SNF (%)</T><input type="number" min="0" max="20" step="0.1" value={form.snf} onChange={(event) => setForm({ ...form, snf: event.target.value })} required /></label>
            <label><T>Temperature (°C)</T><input type="number" min="-5" max="40" step="0.1" value={form.temperature} onChange={(event) => setForm({ ...form, temperature: event.target.value })} required /></label>
            <label><T>Rate per litre</T><input type="number" min="0" step="0.01" value={form.ratePerLitre} onChange={(event) => setForm({ ...form, ratePerLitre: event.target.value })} /></label>
            <label><T>Test result</T><select value={form.result} onChange={(event) => setForm({ ...form, result: event.target.value })}>{qualityResults.map((result) => <option key={result}>{result}</option>)}</select></label>
            <label className="collection-date-field"><T>Collection date</T><input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} required /></label>
            <button className="collection-primary-button" type="submit"><T>Save intake</T></button>
          </form>
          <p className="quality-note"><T>Record the test result according to your dairy’s quality standards.</T></p>
        </section>
      )}

      <section className="collection-breakdown-grid">
        <article className="collection-table-card">
          <div className="collection-section-heading">
            <div><span className="collection-eyebrow"><T>SUPPLIER INTAKE</T></span><h2><T>Vendor summary</T></h2></div>
          </div>
          <div className="collection-table-wrap">
            <table className="collection-table">
              <thead><tr><th><T>Vendor</T></th><th><T>Intakes</T></th><th><T>Quantity</T></th><th><T>Avg. fat</T></th><th><T>Avg. SNF</T></th><th><T>Issues</T></th></tr></thead>
              <tbody>
                {vendorSummary.length ? vendorSummary.map((vendor) => (
                  <tr key={vendor.id}><td><strong>{vendor.name}</strong></td><td>{vendor.intakes}</td><td>{formatQuantity(vendor.quantity)} L</td><td>{vendor.averageFat.toFixed(1)}%</td><td>{vendor.averageSnf.toFixed(1)}%</td><td>{vendor.qualityIssues}</td></tr>
                )) : <tr><td className="collection-empty" colSpan="6"><T>No vendor intake for this period.</T></td></tr>}
              </tbody>
            </table>
          </div>
        </article>

        <article className="collection-table-card">
          <div className="collection-section-heading">
            <div><span className="collection-eyebrow"><T>MILK MIX</T></span><h2><T>Milk type summary</T></h2></div>
          </div>
          <div className="collection-table-wrap">
            <table className="collection-table">
              <thead><tr><th><T>Milk type</T></th><th><T>Intakes</T></th><th><T>Quantity</T></th><th><T>Avg. fat</T></th><th><T>Avg. SNF</T></th></tr></thead>
              <tbody>
                {milkSummary.length ? milkSummary.map((milk) => (
                  <tr key={milk.id}><td><strong>{milk.name}</strong></td><td>{milk.intakes}</td><td>{formatQuantity(milk.quantity)} L</td><td>{milk.averageFat.toFixed(1)}%</td><td>{milk.averageSnf.toFixed(1)}%</td></tr>
                )) : <tr><td className="collection-empty" colSpan="5"><T>No milk intake for this period.</T></td></tr>}
              </tbody>
            </table>
          </div>
        </article>
      </section>

      <section className="collection-records-card">
        <div className="collection-section-heading">
          <div><span className="collection-eyebrow"><T>INTAKE & QUALITY TESTS</T></span><h2><T>Collection records</T></h2></div>
        </div>
        <div className="collection-table-wrap">
          <table className="collection-table records-table">
            <thead><tr><th><T>Date</T></th><th><T>Shift</T></th><th><T>Vendor</T></th><th><T>Milk type</T></th><th><T>Quantity</T></th><th><T>Fat</T></th><th><T>SNF</T></th><th><T>Temp.</T></th><th><T>Result</T></th></tr></thead>
            <tbody>
              {visibleRecords.length ? visibleRecords.map((record) => (
                <tr key={record.id}>
                  <td>{formatDate(record.date)}</td><td>{record.shift}</td><td><strong>{record.vendor}</strong></td><td>{record.milkType}</td>
                  <td>{formatQuantity(record.quantity)} L</td><td>{record.fat.toFixed(1)}%</td><td>{record.snf.toFixed(1)}%</td><td>{record.temperature.toFixed(1)}°C</td>
                  <td><span className={`quality-result ${record.result.toLowerCase().replaceAll(" ", "-")}`}>{record.result}</span></td>
                </tr>
              )) : <tr><td className="collection-empty" colSpan="9"><T>No collection records for this period.</T></td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {notice && <div className="collection-toast" role="status">{notice}</div>}
    </main>
  );
}