import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApi } from '../api'
import { useAuth } from '../context/AuthContext'
import './MyAccount.css'

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

export default function MyAccount() {
  const { request } = useApi()
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    request('me').then(setData).catch((err) => setError(err.message))
  }, [request])

  const signOut = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <main className="my-page">
      <header className="my-header">
        <div>
          <small>Shuddh Dairy</small>
          <h1>Namaste, {user?.name}</h1>
        </div>
        <button type="button" onClick={signOut}>Sign out</button>
      </header>

      {error && <p className="my-error" role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading your account...</p>}

      {data && (
        <>
          <section className="my-cards">
            <article><span>Outstanding</span><b>{money(data.outstanding)}</b></article>
            <article><span>Deliveries (last 200)</span><b>{data.deliveries.length}</b></article>
            <article><span>Last payment</span><b>{(() => {
              const last = data.payments[0]
              return last ? `${money(last.amount)} · ${last.date}` : '—'
            })()}</b></article>
            {Number(data.advance) > 0 && <article><span>Advance paid</span><b>{money(data.advance)}</b></article>}
          </section>

          <section className="my-panel">
            <h2>My subscriptions</h2>
            {data.subscriptions.length === 0 ? <p className="my-empty">No active subscription. Contact the dairy to start one.</p> : (
              <table>
                <thead><tr><th>Product</th><th>Qty</th><th>Schedule</th><th>Rate</th><th>Status</th></tr></thead>
                <tbody>{data.subscriptions.map((s) => (
                  <tr key={s.id}><td>{s.product}</td><td>{s.quantity}</td><td>{s.schedule}</td><td>{money(s.rate)}</td><td>{s.status}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>

          <section className="my-panel">
            <h2>Monthly bills</h2>
            {data.invoices.length === 0 ? <p className="my-empty">No bills yet.</p> : (
              <table>
                <thead><tr><th>Bill no.</th><th>Period</th><th>Amount</th><th>Still due</th><th>Pay by</th></tr></thead>
                <tbody>{data.invoices.map((i) => (
                  <tr key={i.id}><td>{i.number}</td><td>{i.period}</td><td>{money(i.amount)}</td><td>{money(i.due)}</td><td>{i.due_date}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>

          <section className="my-panel">
            <h2>Delivery history</h2>
            {data.deliveries.length === 0 ? <p className="my-empty">No deliveries yet.</p> : (
              <table>
                <thead><tr><th>Date</th><th>Product</th><th>Qty</th><th>Rate</th><th>Status</th></tr></thead>
                <tbody>{data.deliveries.map((d) => (
                  <tr key={d.id}><td>{d.date}</td><td>{d.product}</td><td>{d.quantity}</td><td>{d.rate ? money(d.rate) : '—'}</td><td>{d.status}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>

          <section className="my-panel">
            <h2>Payments</h2>
            {data.payments.length === 0 && data.transactions.length === 0 ? <p className="my-empty">No payments yet.</p> : (
              <table>
                <thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Method</th></tr></thead>
                <tbody>
                  {data.payments.map((p) => (
                    <tr key={`p${p.id}`}><td>{p.date}</td><td>Payment</td><td>{money(p.amount)}</td><td>{p.method}</td></tr>
                  ))}
                  {data.transactions.map((t) => (
                    <tr key={`t${t.id}`}><td>{t.date}</td><td>{t.type === 'Sale invoice' ? 'Bill (old)' : 'Payment (old)'}</td><td>{money(t.amount)}</td><td>{t.method || '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </main>
  )
}
