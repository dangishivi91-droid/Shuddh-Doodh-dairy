import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { homeFor, useAuth } from '../context/AuthContext'
import LanguageSwitch from '../Components/LanguageSwitch'
import { useLanguage } from '../i18n/LanguageContext'
import './Signup.css'

export default function Login() {
  const navigate = useNavigate()
  const { t } = useLanguage()
  const { login, error: authError } = useAuth()
  const [form, setForm] = useState({ phone: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const user = await login({ phone: form.phone.trim(), password: form.password })
      navigate(homeFor(user.role), { replace: true })
    } catch (err) {
      setError(err?.message || 'Login failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <header className="auth-header">
          <div className="auth-logo">SD</div>
          <h1>{t('Welcome back')}</h1>
          <p>{t('Sign in with your mobile number and password')}</p>
        </header>
        {(error || authError) && <div className="auth-error" role="alert">{error || authError}</div>}
        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="login-phone">{t('Mobile Number')}</label>
            <input id="login-phone" type="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} autoComplete="username" required />
          </div>
          <div className="form-group">
            <label htmlFor="login-password">{t('Password')}</label>
            <input id="login-password" type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} autoComplete="current-password" required />
          </div>
          <button className="auth-button" type="submit" disabled={loading}>{t(loading ? 'Signing in...' : 'Sign in')}</button>
        </form>
        <footer className="auth-footer">
          <LanguageSwitch className="auth-link" />
          <p>{t('New customer?')}</p>
          <button className="auth-link" type="button" onClick={() => navigate('/signup')}>{t('Create an account')}</button>
        </footer>
      </section>
    </main>
  )
}
