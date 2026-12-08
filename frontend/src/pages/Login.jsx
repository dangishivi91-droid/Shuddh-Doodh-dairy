import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { homeFor, useAuth } from '../context/AuthContext'
import LanguageSwitch from '../Components/LanguageSwitch'
import { useLanguage } from '../i18n/LanguageContext'
import './Signup.css'

// OTP is the main way in; a password also works. "reset" sets a new password with a code.
export default function Login() {
  const navigate = useNavigate()
  const { t } = useLanguage()
  const { login, otpLogin, requestOtp, resetPassword, error: authError } = useAuth()
  const [mode, setMode] = useState('otp')
  const [form, setForm] = useState({ phone: '', password: '', code: '' })
  const [codeSent, setCodeSent] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value })
  const switchTo = (next) => {
    setMode(next)
    setCodeSent(false)
    setError('')
    setMessage('')
    setForm((current) => ({ ...current, password: '', code: '' }))
  }

  const run = async (work) => {
    setError('')
    setMessage('')
    setLoading(true)
    try {
      await work()
    } catch (err) {
      setError(err?.message || 'Login failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const sendCode = () => run(async () => {
    const data = await requestOtp(form.phone.trim(), mode === 'reset' ? 'reset' : 'login')
    setCodeSent(true)
    setMessage(data.message)
  })

  function handleSubmit(event) {
    event.preventDefault()
    if (mode !== 'password' && !codeSent) return sendCode()
    return run(async () => {
      if (mode === 'reset') {
        await resetPassword({ phone: form.phone.trim(), code: form.code, new_password: form.password })
        switchTo('password')
        setMessage(t('Password changed. Please sign in.'))
        return
      }
      const user = mode === 'otp'
        ? await otpLogin({ phone: form.phone.trim(), code: form.code })
        : await login({ phone: form.phone.trim(), password: form.password })
      navigate(homeFor(user.role), { replace: true })
    })
  }

  const needsCode = mode !== 'password' && codeSent
  const button = mode !== 'password' && !codeSent ? 'Send OTP' : mode === 'reset' ? 'Set new password' : 'Sign in'

  return (
    <main className="auth-page">
      <section className="auth-card">
        <header className="auth-header">
          <div className="auth-logo">SD</div>
          <h1>{t(mode === 'reset' ? 'Reset password' : 'Welcome back')}</h1>
          <p>{t(mode === 'password' ? 'Sign in with your mobile number and password' : 'We send a one-time code to your mobile number')}</p>
        </header>
        {(error || authError) && <div className="auth-error" role="alert">{error || authError}</div>}
        {message && <p role="status">{message}</p>}
        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="login-phone">{t('Mobile Number')}</label>
            <input id="login-phone" type="tel" value={form.phone} onChange={set('phone')} autoComplete="username" required />
          </div>
          {needsCode && (
            <div className="form-group">
              <label htmlFor="login-code">{t('6-digit code')}</label>
              <input id="login-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={form.code} onChange={set('code')} autoComplete="one-time-code" required />
            </div>
          )}
          {(mode === 'password' || (mode === 'reset' && codeSent)) && (
            <div className="form-group">
              <label htmlFor="login-password">{t(mode === 'reset' ? 'New password' : 'Password')}</label>
              <input id="login-password" type="password" value={form.password} onChange={set('password')} autoComplete={mode === 'reset' ? 'new-password' : 'current-password'} required />
            </div>
          )}
          <button className="auth-button" type="submit" disabled={loading}>{t(loading ? 'Please wait...' : button)}</button>
        </form>
        <footer className="auth-footer">
          {needsCode && <button className="auth-link" type="button" disabled={loading} onClick={sendCode}>{t('Send the code again')}</button>}
          {mode !== 'otp' && <button className="auth-link" type="button" onClick={() => switchTo('otp')}>{t('Sign in with OTP')}</button>}
          {mode !== 'password' && <button className="auth-link" type="button" onClick={() => switchTo('password')}>{t('Use password instead')}</button>}
          {mode === 'password' && <button className="auth-link" type="button" onClick={() => switchTo('reset')}>{t('Forgot password?')}</button>}
          <LanguageSwitch className="auth-link" />
          <p>{t('New customer?')}</p>
          <button className="auth-link" type="button" onClick={() => navigate('/signup')}>{t('Create an account')}</button>
        </footer>
      </section>
    </main>
  )
}
