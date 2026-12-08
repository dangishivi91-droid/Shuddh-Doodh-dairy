import { useLanguage } from "../i18n/LanguageContext";
import "./PrintDoc.css";

// A bill, receipt or statement that prints (or saves as PDF) on its own page.
export default function PrintDoc({ title, subtitle, onClose, children }) {
  const { t } = useLanguage();
  return (
    <section className="print-doc">
      <div className="print-doc-actions">
        <button type="button" onClick={() => window.print()}>{t("Print / save PDF")}</button>
        <button type="button" onClick={onClose}>{t("Close")}</button>
      </div>
      <h2>{title}</h2>
      {subtitle && <p>{subtitle}</p>}
      {children}
    </section>
  );
}

const money = (v) => `\u20b9${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function Receipt({ dairy, party, payment, paidToVendor, onClose }) {
  const { t } = useLanguage();
  const rows = [
    [t("Receipt no."), `${paidToVendor ? "VP" : "RC"}-${String(payment.id).padStart(6, "0")}`],
    [t("Date"), payment.date],
    [paidToVendor ? t("Paid to") : t("Received from"), party],
    [t("Amount"), money(payment.amount)],
    [t("Method"), payment.method],
    [t("Reference"), payment.reference || "\u2014"],
  ];
  return (
    <PrintDoc title={`${dairy || ""} \u00b7 ${t("Payment receipt")}`} onClose={onClose}>
      <table><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
      {payment.status === "reversed" && <p><b>{t("REVERSED")}</b></p>}
    </PrintDoc>
  );
}
