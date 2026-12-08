import T from "../i18n/T";
import { useEffect, useState } from 'react'
import { API_BASE_URL } from '../apiConfig'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import './Signup.css'

export default function Signup() {
  const navigate = useNavigate()
  const { signup, requestOtp, error: authError } = useAuth()
  const [codeSent, setCodeSent] = useState(false)
  const [info, setInfo] = useState('')

  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    password: '',
    confirm: '',
    dairy: '',
    code: '',
  })
  const [dairies, setDairies] = useState([])

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/dairies/public/`)
      .then((response) => (response.ok ? response.json() : []))
      .then(setDairies)
      .catch(() => setDairies([]))
  }, [])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleChange = (event) => {
    const { name, value } = event.target

    setForm((currentForm) => ({
      ...currentForm,
      [name]: value,
    }))
    if (name === 'phone') setCodeSent(false)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    if (form.password !== form.confirm) {
      setError('Passwords do not match.')
      return
    }
    setLoading(true)

    try {
      // First step: send a code to prove the mobile number is theirs.
      if (!codeSent) {
        const data = await requestOtp(form.phone.trim(), 'signup')
        setCodeSent(true)
        setInfo(data.message)
        return
      }
      await signup({
        code: form.code.trim(),
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
        password: form.password,
        dairy: form.dairy || undefined,
      })

      navigate('/my', { replace: true })
    } catch (err) {
      setError(err?.message || 'Signup failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-header">
          <div className="auth-logo"><T>SD</T></div>
          <h1><T>Create Account</T></h1>
          <p><T>Customer account: see your deliveries and bills</T></p>
        </div>

        {(error || authError) && (
          <div className="auth-error" role="alert">
            {error || authError}
          </div>
        )}

        {info && <p role="status">{info}</p>}

        <form className="auth-form" onSubmit={handleSubmit}>
          {dairies.length > 1 && (
            <div className="form-group">
              <label htmlFor="signup-dairy"><T>Your dairy</T></label>
              <select id="signup-dairy" name="dairy" value={form.dairy} onChange={handleChange} required>
                <option value="">Choose your dairy</option>
                {dairies.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}
              </select>
            </div>
          )}
          <div className="form-group">
            <label htmlFor="signup-name"><T>Full Name</T></label>
            <input
              id="signup-name"
              name="name"
              type="text"
              placeholder="Enter your full name"
              value={form.name}
              onChange={handleChange}
              autoComplete="name"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="signup-phone"><T>Phone Number</T></label>
            <input
              id="signup-phone"
              name="phone"
              type="tel"
              placeholder="10-digit mobile number"
              value={form.phone}
              onChange={handleChange}
              autoComplete="tel"
              maxLength={20}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="signup-email"><T>Email (optional)</T></label>
            <input
              id="signup-email"
              name="email"
              type="email"
              placeholder="Enter your email address"
              value={form.email}
              onChange={handleChange}
              autoComplete="email"
            />
          </div>

          <div className="form-group">
            <label htmlFor="signup-address"><T>Address</T></label>
            <input
              id="signup-address"
              name="address"
              type="text"
              placeholder="Enter your address"
              value={form.address}
              onChange={handleChange}
              autoComplete="street-address"
            />
          </div>

          <div className="form-group">
            <label htmlFor="signup-password"><T>Password</T></label>
            <input
              id="signup-password"
              name="password"
              type="password"
              placeholder="At least 8 characters"
              value={form.password}
              onChange={handleChange}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="signup-confirm"><T>Confirm password</T></label>
            <input
              id="signup-confirm"
              name="confirm"
              type="password"
              value={form.confirm}
              onChange={handleChange}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>

          {codeSent && (
            <div className="form-group">
              <label htmlFor="signup-code"><T>6-digit code</T></label>
              <input id="signup-code" name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={form.code} onChange={handleChange} autoComplete="one-time-code" required />
            </div>
          )}

          <button
            type="submit"
            className="auth-button"
            disabled={loading}
          >
            {loading ? 'Please wait...' : codeSent ? 'Create Account' : 'Send OTP'}
          </button>
        </form>

        <div className="auth-footer">
          <p><T>Already have an account?</T></p>
          <button
            type="button"
            className="auth-link"
            onClick={() => navigate('/login')}
          >
            <T>Sign in</T>
          </button>
        </div>
      </div>
    </div>
  )
}