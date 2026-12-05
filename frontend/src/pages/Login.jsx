import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import './Signup.css'

export default function Login() {
  const navigate = useNavigate()
  const { login, error: authError } = useAuth()
  const [form, setForm] = useState({ name: '', phone: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login({ name: form.name.trim(), phone: form.phone.trim() })
      navigate('/home', { replace: true })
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
          <h1>Welcome back</h1>
          <p>Sign in with the name and phone number on your account</p>
        </header>
        {(error || authError) && <div className="auth-error" role="alert">{error || authError}</div>}
        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="login-name">Full Name</label>
            <input id="login-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} autoComplete="name" required />
          </div>
          <div className="form-group">
            <label htmlFor="login-phone">Phone Number</label>
            <input id="login-phone" type="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} autoComplete="tel" required />
          </div>
          <button className="auth-button" type="submit" disabled={loading}>{loading ? 'Signing in...' : 'Sign in'}</button>
        </form>
        <footer className="auth-footer">
          <p>New to Shuddh Dairy?</p>
          <button className="auth-link" type="button" onClick={() => navigate('/signup')}>Create an account</button>
        </footer>
      </section>
    </main>
  )
}
