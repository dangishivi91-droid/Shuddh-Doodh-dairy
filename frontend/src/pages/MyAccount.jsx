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
              const last = data.transactions.find((t) => t.type === 'Customer receipt')
              return last ? `${money(last.amount)} · ${last.date}` : '—'
            })()}</b></article>
          </section>

          <section className="my-panel">
            <h2>Delivery history</h2>
            {data.deliveries.length === 0 ? <p className="my-empty">No deliveries yet.</p> : (
              <table>
                <thead><tr><th>Date</th><th>Product</th><th>Qty</th><th>Status</th></tr></thead>
                <tbody>{data.deliveries.map((d) => (
                  <tr key={d.id}><td>{d.date}</td><td>{d.product}</td><td>{d.quantity}</td><td>{d.status}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>

          <section className="my-panel">
            <h2>Bills and payments</h2>
            {data.transactions.length === 0 ? <p className="my-empty">No bills or payments yet.</p> : (
              <table>
                <thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Method</th></tr></thead>
                <tbody>{data.transactions.map((t) => (
                  <tr key={t.id}><td>{t.date}</td><td>{t.type === 'Sale invoice' ? 'Bill' : 'Payment'}</td><td>{money(t.amount)}</td><td>{t.method || '—'}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>
        </>
      )}
    </main>
  )
}
