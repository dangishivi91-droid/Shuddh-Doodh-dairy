// Download an on-screen table as CSV, so the file always matches what was shown.
function cell(value) {
  let text = value.replace(/\s+/g, " ").trim().replace(/₹\s?/g, "");
  if (/^-?[\d,]+(\.\d+)?$/.test(text)) text = text.replace(/,/g, "");
  // Spreadsheet formula injection: text that starts like a formula is quoted as plain text.
  else if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function downloadTable(table, filename) {
  if (!table) return;
  // One entry per column, so merged footer cells stay lined up.
  const rows = [...table.rows].map((row) => [...row.cells]
    .flatMap((c) => [c, ...Array(c.colSpan - 1).fill(null)]));
  // Leave out button columns (View, Void, Pay…): they are controls, not data.
  const actions = new Set();
  rows.forEach((row) => row.forEach((c, i) => { if (c?.querySelector("button")) actions.add(i); }));
  const lines = rows.map((row) => row
    .map((c, i) => (actions.has(i) ? null : cell(c?.textContent || "")))
    .filter((value) => value !== null)
    .join(","));
  // The BOM lets Excel read Hindi and other non-English names correctly.
  const url = URL.createObjectURL(new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
