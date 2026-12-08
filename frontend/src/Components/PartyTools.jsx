import T from "../i18n/T";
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
      <h2><T>Import</T> {kind} <T>from CSV</T></h2>
      <p className="ops-hint"><T>Download the sample, fill it in Excel, save as CSV, then check it before importing.</T></p>
      <div className="ops-toolbar">
        <button className="ops-btn" type="button" onClick={sample}><T>Sample file</T></button>
        <label><T>CSV file</T><input type="file" accept=".csv,text/csv" onChange={(e) => { setFile(e.target.files[0] || null); setResult(null); setMessage(""); }} /></label>
        <button className="ops-btn" type="button" disabled={!file || busy} onClick={() => send(false)}><T>Check file</T></button>
        {result?.counts.new > 0 && <button className="ops-btn" type="button" disabled={busy} onClick={() => send(true)}><T>Import</T> {result.counts.new} <T>new</T></button>}
      </div>
      {message && <p className="ops-notice" role="status">{message}</p>}
      {result && <p>{result.counts.new} <T>new ·</T> {result.counts.duplicate} <T>duplicate ·</T> {result.counts.error} <T>with errors</T></p>}
      {skipped.length > 0 && (
        <table className="ops-table">
          <thead><tr><th><T>Row</T></th><th><T>Name</T></th><th><T>Phone</T></th><th><T>Why skipped</T></th></tr></thead>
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
      <h2><T>Documents of</T> {party.name}</h2>
      <p className="ops-hint"><T>PDF, JPG or PNG up to 5 MB. Visible to owner, manager and accountant only.</T></p>
      {canEdit && (
        <form className="ops-toolbar" onSubmit={add}>
          <label><T>Title</T><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required /></label>
          <label><T>File</T><input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" required /></label>
          <button className="ops-btn" type="submit"><T>Upload</T></button>
        </form>
      )}
      {(message || error) && <p className="ops-notice" role="status">{message || error}</p>}
      {data.length === 0 ? <p className="ops-empty"><T>No documents.</T></p> : (
        <table className="ops-table">
          <thead><tr><th><T>Title</T></th><th><T>Added</T></th><th /></tr></thead>
          <tbody>{data.map((item) => (
            <tr key={item.id}>
              <td>{item.title}</td>
              <td>{item.created_at.slice(0, 10)}</td>
              <td className="ops-actions">
                <button className="ops-btn" type="button" onClick={() => downloadFile(`documents/${item.id}/download`, item.title).catch((e) => setMessage(e.message))}><T>Download</T></button>
                {canEdit && <button className="ops-btn" type="button" onClick={() => remove(item)}><T>Delete</T></button>}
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
