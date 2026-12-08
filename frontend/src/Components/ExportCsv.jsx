import T from "../i18n/T";
import { downloadTable } from "../utils/csv";

// Exports the first table inside the same panel as the button.
export default function ExportCsv({ filename }) {
  return (
    <button type="button" className="ops-btn no-print"
      onClick={(e) => downloadTable(e.currentTarget.closest(".ops-panel")?.querySelector("table"), filename)}>
      <T>Export CSV</T>
    </button>
  );
}
