import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApi } from '../api'
import { useAuth } from '../context/AuthContext'
import MyRequests from '../Components/MyRequests'
import LanguageSwitch from '../Components/LanguageSwitch'
import NotificationBell from '../Components/NotificationBell'
import { useLanguage } from '../i18n/LanguageContext'
import './MyAccount.css'
import PrintDoc, { Receipt } from '../Components/PrintDoc'

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

export default function MyAccount() {
  const { request } = useApi()
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { t } = useLanguage()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [doc, setDoc] = useState(null)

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
          <h1>{t('Namaste')}, {user?.name}</h1>
        </div>
        <NotificationBell />
        <LanguageSwitch />
        <button type="button" onClick={signOut}>{t('Sign out')}</button>
      </header>

      {error && <p className="my-error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{t('Loading your account...')}</p>}

      {data && doc?.type === 'receipt' && <Receipt dairy={data.dairy_name} party={data.customer.name} payment={doc.item} onClose={() => setDoc(null)} />}
      {data && doc?.type === 'bill' && (
        <PrintDoc title={`${data.dairy_name} · ${t('Bill')} ${doc.item.number}`}
          subtitle={`${data.customer.name} · ${doc.item.period} · ${t('Pay by')} ${doc.item.due_date}`} onClose={() => setDoc(null)}>
          <table>
            <thead><tr><th>{t('Item')}</th><th>{t('Qty')}</th><th>{t('Rate')}</th><th>{t('Amount')}</th></tr></thead>
            <tbody>
              {doc.item.items.map((x) => <tr key={x.id}><td>{x.description}</td><td>{x.quantity}</td><td>{money(x.rate)}</td><td>{money(x.amount)}</td></tr>)}
              <tr><th colSpan={3}>{t('This bill')}</th><td>{money(doc.item.amount)}</td></tr>
              <tr><th colSpan={3}>{t('Previous balance')}</th><td>{money(doc.item.previous_balance)}</td></tr>
              <tr><th colSpan={3}>{t('Net payable')}</th><td>{money(doc.item.net_payable)}</td></tr>
            </tbody>
          </table>
        </PrintDoc>
      )}
      {data && doc?.type === 'statement' && (
        <PrintDoc title={`${data.dairy_name} · ${t('Statement')}`} subtitle={data.customer.name} onClose={() => setDoc(null)}>
          <table>
            <thead><tr><th>{t('Date')}</th><th>{t('Details')}</th><th>{t('Debit')}</th><th>{t('Credit')}</th><th>{t('Balance')}</th></tr></thead>
            <tbody>{data.statement.map((r, i) => <tr key={r.id || `row-${i}`}><td>{r.date || '—'}</td><td>{r.description}</td><td>{money(r.debit)}</td><td>{money(r.credit)}</td><td>{money(r.balance)}</td></tr>)}</tbody>
          </table>
        </PrintDoc>
      )}

      {data && (
        <>
          <section className="my-cards">
            <article><span>{t('Outstanding')}</span><b>{money(data.outstanding)}</b></article>
            <article><span>{t('Deliveries (last 200)')}</span><b>{data.deliveries.length}</b></article>
            <article><span>{t('Last payment')}</span><b>{(() => {
              const last = data.payments[0]
              return last ? `${money(last.amount)} · ${last.date}` : '—'
            })()}</b></article>
            {Number(data.advance) > 0 && <article><span>{t('Advance paid')}</span><b>{money(data.advance)}</b></article>}
          </section>

          <section className="my-panel">
            <h2>{t('My subscriptions')}</h2>
            {data.subscriptions.length === 0 ? <p className="my-empty">{t('No active subscription. Contact the dairy to start one.')}</p> : (
              <table>
                <thead><tr><th>{t('Product')}</th><th>{t('Qty')}</th><th>{t('Schedule')}</th><th>{t('Rate')}</th><th>{t('Status')}</th></tr></thead>
                <tbody>{data.subscriptions.map((s) => (
                  <tr key={s.id}><td>{s.product}</td><td>{s.quantity}</td><td>{s.schedule}</td><td>{money(s.rate)}</td><td>{t(s.status)}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>

          <MyRequests subscriptions={data.subscriptions} />

          <section className="my-panel">
            <h2>{t('Monthly bills')}</h2>
            <button type="button" onClick={() => { setDoc({ type: 'statement' }); window.scrollTo(0, 0) }}>{t('View statement')}</button>
            {data.invoices.length === 0 ? <p className="my-empty">{t('No bills yet.')}</p> : (
              <table>
                <thead><tr><th>{t('Bill no.')}</th><th>{t('Period')}</th><th>{t('Amount')}</th><th>{t('Still due')}</th><th>{t('Pay by')}</th><th /></tr></thead>
                <tbody>{data.invoices.map((i) => (
                  <tr key={i.id}><td>{i.number}</td><td>{i.period}</td><td>{money(i.amount)}</td><td>{money(i.due)}</td><td>{i.due_date}</td>
                    <td><button type="button" onClick={() => { setDoc({ type: 'bill', item: i }); window.scrollTo(0, 0) }}>{t('View bill')}</button></td></tr>
                ))}</tbody>
              </table>
            )}
          </section>

          <section className="my-panel">
            <h2>{t('Delivery history')}</h2>
            {data.deliveries.length === 0 ? <p className="my-empty">{t('No deliveries yet.')}</p> : (
              <table>
                <thead><tr><th>{t('Date')}</th><th>{t('Product')}</th><th>{t('Qty')}</th><th>{t('Rate')}</th><th>{t('Status')}</th></tr></thead>
                <tbody>{data.deliveries.map((d) => (
                  <tr key={d.id}><td>{d.date}</td><td>{d.product}</td><td>{d.quantity}</td><td>{d.rate ? money(d.rate) : '—'}</td><td>{t(d.status)}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>

          <section className="my-panel">
            <h2>{t('Payments')}</h2>
            {data.payments.length === 0 && data.transactions.length === 0 ? <p className="my-empty">{t('No payments yet.')}</p> : (
              <table>
                <thead><tr><th>{t('Date')}</th><th>{t('Type')}</th><th>{t('Amount')}</th><th>{t('Method')}</th><th /></tr></thead>
                <tbody>
                  {data.payments.map((p) => (
                    <tr key={`p${p.id}`}><td>{p.date}</td><td>{t('Payment')}</td><td>{money(p.amount)}</td><td>{p.method}</td>
                      <td><button type="button" onClick={() => { setDoc({ type: 'receipt', item: p }); window.scrollTo(0, 0) }}>{t('Receipt')}</button></td></tr>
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
