import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApi } from '../api'
import { useAuth } from '../context/AuthContext'
import LanguageSwitch from '../Components/LanguageSwitch'
import NotificationBell from '../Components/NotificationBell'
import { useLanguage } from '../i18n/LanguageContext'
import './MyAccount.css'
import { Receipt } from '../Components/PrintDoc'

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const iso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export default function VendorPortal() {
  const { request } = useApi()
  const { user, logout } = useAuth()
  const { t } = useLanguage()
  const navigate = useNavigate()
  const [range, setRange] = useState({ from: iso(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), to: iso() })
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState(null)

  useEffect(() => {
    let active = true
    request(`me/supply?from=${range.from}&to=${range.to}`)
      .then((d) => { if (active) { setData(d); setError('') } })
      .catch((err) => { if (active) setError(err.message) })
    return () => { active = false }
  }, [request, range])

  const signOut = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <main className="my-page">
      <header className="my-header">
        <div>
          <small>{user?.dairy?.name}</small>
          <h1>{t('Namaste')}, {user?.name}</h1>
        </div>
        <NotificationBell />
        <LanguageSwitch />
        <button type="button" onClick={signOut}>{t('Sign out')}</button>
      </header>

      <section className="my-panel">
        <label>{t('From')} <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>{' '}
        <label>{t('To')} <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>{' '}
        <button type="button" onClick={() => window.print()}>{t('Print / save PDF')}</button>
      </section>

      {receipt && data && <Receipt dairy={data.dairy_name} party={data.vendor_name} payment={receipt} paidToVendor onClose={() => setReceipt(null)} />}

      {error && <p className="my-error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{t('Loading your account...')}</p>}

      {data && (
        <>
          <section className="my-cards">
            <article><span>{t('Milk supplied')}</span><b>{data.statement.summary.quantity} L</b></article>
            <article><span>{t('Average fat / SNF')}</span><b>{data.statement.summary.avg_fat}% / {data.statement.summary.avg_snf}%</b></article>
            <article><span>{t('Milk value')}</span><b>{money(data.statement.summary.purchase_value)}</b></article>
            <article><span>{t('Dairy has to pay you')}</span><b>{money(data.balance)}</b></article>
          </section>
          <section className="my-panel">
            <h2>{t('Milk and quality')}</h2>
            {data.collections.length === 0 ? <p className="my-empty">{t('No milk in these dates.')}</p> : (
              <table>
                <thead><tr><th>{t('Date')}</th><th>{t('Shift')}</th><th>{t('Qty')}</th><th>Fat</th><th>SNF</th><th>{t('Rate')}</th><th>{t('Amount')}</th><th>{t('Status')}</th></tr></thead>
                <tbody>{data.collections.map((c) => (
                  <tr key={c.id}><td>{c.date}</td><td>{t(c.shift)}</td><td>{c.quantity} {c.unit}</td><td>{c.fat}</td><td>{c.snf}</td><td>{money(c.rate)}</td><td>{money(c.amount)}</td><td>{t(c.result)}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>
          <section className="my-panel">
            <h2>{t('Payments')}</h2>
            {data.payments.length === 0 ? <p className="my-empty">{t('No payments yet.')}</p> : (
              <table>
                <thead><tr><th>{t('Date')}</th><th>{t('Amount')}</th><th>{t('Method')}</th><th>{t('Status')}</th><th /></tr></thead>
                <tbody>{data.payments.map((p) => (
                  <tr key={p.id}><td>{p.date}</td><td>{money(p.amount)}</td><td>{p.method}</td><td>{t(p.status)}</td>
                    <td><button type="button" onClick={() => setReceipt(p)}>{t('Receipt')}</button></td></tr>
                ))}</tbody>
              </table>
            )}
          </section>
          <section className="my-panel">
            <h2>{t('Statement')}</h2>
            <table>
              <thead><tr><th>{t('Date')}</th><th>{t('Details')}</th><th>{t('Payable')}</th><th>{t('Paid')}</th><th>{t('Balance')}</th></tr></thead>
              <tbody>
                <tr><td>—</td><td>{t('Opening balance')}</td><td /><td /><td>{money(data.statement.opening)}</td></tr>
                {data.statement.rows.map((r) => (
                  <tr key={r.id}><td>{r.date}</td><td>{r.description}</td><td>{money(r.payable)}</td><td>{money(r.paid)}</td><td>{money(r.balance)}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </main>
  )
}
