import { createRoot } from 'react-dom/client'
import './index.css'
import './Components/Clerk.css'
import App from './App.jsx'
import { ClerkProvider } from '@clerk/react'

const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY

if (!clerkPublishableKey) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY. Add it to the frontend environment.')
}

createRoot(document.getElementById('root')).render(
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      appearance={{
        variables: {
          colorPrimary: '#86b894',
          colorPrimaryForeground: '#16352c',
          colorText: '#16352c',
          colorInputText: '#16352c',
          colorBackground: '#ffffff',
          colorInputBackground: '#f7faf8',
        },
        elements: {
          card: 'clerk-card',
          headerTitle: 'clerk-title',
          headerSubtitle: 'clerk-subtitle',
          formButtonPrimary: 'clerk-primary-button',
          footerActionLink: 'clerk-footer-link',
        },
      }}
    >
      <App />
    </ClerkProvider>
)
