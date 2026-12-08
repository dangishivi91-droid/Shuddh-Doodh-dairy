import { useState } from "react";
import { useApi, useApiList } from "../api";
import { useAuth } from "../context/AuthContext";
import "../pages/Ops.css";

// CSV import (owner/manager) and private documents for one customer or vendor.
function ImportCsv({ kind, onImported }) {
  const { request } = useApi();
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (commit) => {
    setBusy(true);
    setMessage("");
    const body = new FormData();
    body.append("file", file);
    if (commit) body.append("commit", "true");
    try {
      const data = await request(`imports/${kind}`, { method: "POST", body });
      setResult(commit ? null : data);
      if (commit) {
        setMessage(`${data.created} added. Duplicates and rows with errors were skipped.`);
        await onImported();
      }
    } catch (error) {
      setResult(null);
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const sample = async () => {
    try {
      const { columns } = await request(`imports/${kind}`);
      const url = URL.createObjectURL(new Blob([`${columns.join(",")}\n`], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${kind}-sample.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setMessage(error.message);
    }
  };

  const skipped = result?.rows.filter((row) => row.status !== "new") || [];

  return (
    <section className="ops-panel">
      <h2>Import {kind} from CSV</h2>
      <p className="ops-hint">Download the sample, fill it in Excel, save as CSV, then check it before importing.</p>
      <div className="ops-toolbar">
        <button className="ops-btn" type="button" onClick={sample}>Sample file</button>
        <label>CSV file<input type="file" accept=".csv,text/csv" onChange={(e) => { setFile(e.target.files[0] || null); setResult(null); setMessage(""); }} /></label>
        <button className="ops-btn" type="button" disabled={!file || busy} onClick={() => send(false)}>Check file</button>
        {result?.counts.new > 0 && <button className="ops-btn" type="button" disabled={busy} onClick={() => send(true)}>Import {result.counts.new} new</button>}
      </div>
      {message && <p className="ops-notice" role="status">{message}</p>}
      {result && <p>{result.counts.new} new · {result.counts.duplicate} duplicate · {result.counts.error} with errors</p>}
      {skipped.length > 0 && (
        <table className="ops-table">
          <thead><tr><th>Row</th><th>Name</th><th>Phone</th><th>Why skipped</th></tr></thead>
          <tbody>{skipped.map((row) => <tr key={row.row}><td>{row.row}</td><td>{row.name}</td><td>{row.phone}</td><td>{row.message}</td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}

function Documents({ field, party, canEdit }) {
  const { request, downloadFile } = useApi();
  const { data, error, reload } = useApiList(`documents?${field}=${party.id}`);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");

  const add = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData();
    body.append(field, party.id);
    body.append("title", title.trim());
    body.append("file", form.elements.file.files[0]);
    try {
      await request("documents", { method: "POST", body });
      form.reset();
      setTitle("");
      setMessage("Document saved.");
      await reload();
    } catch (requestError) {
      setMessage(requestError.message);
    }
  };

  const remove = async (item) => {
    if (!window.confirm(`Delete "${item.title}"? This cannot be undone.`)) return;
    try {
      await request(`documents/${item.id}`, { method: "DELETE" });
      await reload();
    } catch (requestError) {
      setMessage(requestError.message);
    }
  };

  return (
    <section className="ops-panel">
      <h2>Documents of {party.name}</h2>
      <p className="ops-hint">PDF, JPG or PNG up to 5 MB. Visible to owner, manager and accountant only.</p>
      {canEdit && (
        <form className="ops-toolbar" onSubmit={add}>
          <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required /></label>
          <label>File<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" required /></label>
          <button className="ops-btn" type="submit">Upload</button>
        </form>
      )}
      {(message || error) && <p className="ops-notice" role="status">{message || error}</p>}
      {data.length === 0 ? <p className="ops-empty">No documents.</p> : (
        <table className="ops-table">
          <thead><tr><th>Title</th><th>Added</th><th /></tr></thead>
          <tbody>{data.map((item) => (
            <tr key={item.id}>
              <td>{item.title}</td>
              <td>{item.created_at.slice(0, 10)}</td>
              <td className="ops-actions">
                <button className="ops-btn" type="button" onClick={() => downloadFile(`documents/${item.id}/download`, item.title).catch((e) => setMessage(e.message))}>Download</button>
                {canEdit && <button className="ops-btn" type="button" onClick={() => remove(item)}>Delete</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}

export default function PartyTools({ kind, party, onImported }) {
  const { user } = useAuth();
  const canEdit = ["owner", "manager"].includes(user?.role);
  if (!canEdit && user?.role !== "accountant") return null;
  return (
    <div className="no-print">
      {party && <Documents key={party.id} field={kind === "customers" ? "customer" : "vendor"} party={party} canEdit={canEdit} />}
      {canEdit && <ImportCsv kind={kind} onImported={onImported} />}
    </div>
  );
}
