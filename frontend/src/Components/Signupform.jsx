import './Signupform.css'
import { Show, SignIn, SignUp, UserButton } from '@clerk/react'
import { Navigate } from 'react-router-dom'

function Signupform({ mode = 'sign-in' }) {
  return (
    <main className="signup-page">
      <header className="signup-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">SD</span>
          <span className="brand-name">Shuddh Doodh</span>
        </div>
        <Show when="signed-in">
          <UserButton />
        </Show>
      </header>

      <section className="signup-card">
        <div className="signup-copy">
          <span className="signup-eyebrow">Fresh. Pure. Trusted.</span>
          <h1>{mode === 'sign-up' ? 'Join Shuddh Doodh.' : 'Good dairy starts here.'}</h1>
          <p>{mode === 'sign-up'
            ? 'Create your account to manage dairy orders and farm operations.'
            : 'Sign in to manage your dairy orders and farm operations.'}</p>
        </div>
        <div className="auth-panel" aria-label={mode === 'sign-up' ? 'Create account' : 'Sign in'}>
          <Show when="signed-out">
            {mode === 'sign-up' ? (
              <SignUp
                routing="hash"
                signInUrl="/"
                forceRedirectUrl="/home"
              />
            ) : (
              <SignIn
                routing="hash"
                signUpUrl="/signup"
                forceRedirectUrl="/home"
              />
            )}
          </Show>
          <Show when="signed-in">
            <Navigate to="/home" replace />
          </Show>
        </div>
      </section>
    </main>
  )
}

export default Signupform