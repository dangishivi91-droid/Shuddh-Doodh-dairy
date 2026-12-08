import { useCallback, useEffect, useState } from 'react'
import { useApi } from '../api'
import { useLanguage } from '../i18n/LanguageContext'

const KINDS = [
  ['pause', 'Pause delivery'],
  ['quantity', 'Change daily quantity'],
  ['extra', 'Extra product'],
  ['address', 'Change address'],
  ['complaint', 'Complaint'],
]

// Customer requests. Staff approve them before anything changes.
export default function MyRequests({ subscriptions }) {
  const { request } = useApi()
  const { t } = useLanguage()
  const [info, setInfo] = useState(null)
  const [notice, setNotice] = useState('')
  const blank = { kind: 'pause', subscription: '', product: '', quantity: '', from_date: '', to_date: '', message: '' }
  const [form, setForm] = useState(blank)

  const load = useCallback(
    () => request('me/requests').then(setInfo).catch((err) => setNotice(err.message)),
    [request],
  )
  useEffect(() => { load() }, [load])

  const send = async (event) => {
    event.preventDefault()
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ''))
    try {
      await request('me/requests', { method: 'POST', body: JSON.stringify(body) })
      setForm(blank)
      setNotice(t('Request sent. The dairy will reply.'))
      load()
    } catch (err) { setNotice(err.message) }
  }

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const needsDate = ['pause', 'quantity', 'extra'].includes(form.kind)

  return (
    <section className="my-panel">
      <h2>{t('Ask the dairy')}</h2>
      {notice && <p role="status">{notice}</p>}
      <form className="my-form" onSubmit={send}>
        <label>{t('Request')}<select value={form.kind} onChange={(e) => setForm({ ...blank, kind: e.target.value })}>
          {KINDS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
        </select></label>
        {['pause', 'quantity'].includes(form.kind) && (
          <label>{t('Subscription')}<select required value={form.subscription} onChange={set('subscription')}>
            <option value="">—</option>{subscriptions.map((s) => <option key={s.id} value={s.id}>{s.product} · {s.quantity}</option>)}
          </select></label>
        )}
        {form.kind === 'extra' && (
          <label>{t('Product')}<select required value={form.product} onChange={set('product')}>
            <option value="">—</option>{info?.products.map((p) => <option key={p.id} value={p.id}>{p.name} · ₹{p.rate}/{p.unit}</option>)}
          </select></label>
        )}
        {['quantity', 'extra'].includes(form.kind) && (
          <label>{t('Qty')}<input type="number" required min="0.25" step="0.25" value={form.quantity} onChange={set('quantity')} /></label>
        )}
        {needsDate && (
          <label>{t('From')}<input type="date" required min={info?.earliest_date} value={form.from_date} onChange={set('from_date')} /></label>
        )}
        {form.kind === 'pause' && (
          <label>{t('To')}<input type="date" required min={form.from_date || info?.earliest_date} value={form.to_date} onChange={set('to_date')} /></label>
        )}
        <label>{t('Message')}<input required={['address', 'complaint'].includes(form.kind)} maxLength="500" value={form.message} onChange={set('message')} /></label>
        <button type="submit">{t('Send request')}</button>
      </form>
      {info?.requests.length > 0 && (
        <table>
          <thead><tr><th>{t('Request')}</th><th>{t('From')}</th><th>{t('Status')}</th><th>{t('Reply')}</th></tr></thead>
          <tbody>{info.requests.map((r) => (
            <tr key={r.id}><td>{t(KINDS.find(([v]) => v === r.kind)?.[1])}</td><td>{r.from_date || '—'}</td><td>{t(r.status)}</td><td>{r.response || '—'}</td></tr>
          ))}</tbody>
        </table>
      )}
    </section>
  )
}
