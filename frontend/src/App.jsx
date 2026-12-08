import { lazy, Suspense, useEffect } from 'react'
import AppLayout from './Components/AppLayout'
import Home from './pages/Home'
import Inventory from './pages/Inventory'
import Sales from './pages/Sales'
import Collection from './pages/Collection'
import Finance from './pages/Finance'
import Customer from './pages/CustomerDetails'
import Vendor from './pages/vendorDetails'
import Login from './pages/Login'
import Signup from './pages/Signup'
import MyAccount from './pages/MyAccount'
import Billing from './pages/Billing'
import DeliverySheet from './pages/DeliverySheet'
import DairySettings from './pages/DairySettings'
import Platform from './pages/Platform'
import Procurement from './pages/Procurement'
import StockProduction from './pages/StockProduction'
import Accounts from './pages/Accounts'
import Requests from './pages/Requests'
import Reports from './pages/Reports'
import Security from './pages/Security'
import Staff from './pages/Staff'
import VendorPortal from './pages/VendorPortal'
import InstallPrompt from './Components/InstallPrompt'
import './Components/InstallPrompt.css'
import { LanguageProvider } from './i18n/LanguageContext'
import { AuthProvider, canOpen, homeFor, useAuth } from './context/AuthContext'
import { BrowserRouter, Navigate, Routes, Route, Outlet, useLocation } from 'react-router-dom'

const Manager = lazy(() => import('./pages/Manager'))

function ProtectedRoute() {
  const { loading, isAuthenticated, role } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="app-auth-loading" role="status">
        Checking login...
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  // Each role only opens its own pages; the backend enforces the same rules.
  if (!canOpen(role, location.pathname)) {
    return <Navigate to={homeFor(role)} replace />
  }

  return <Outlet />
}

function SelfService() {
  const { role } = useAuth()
  return role === 'vendor' ? <VendorPortal /> : <MyAccount />
}

function StartPage() {
  const { loading, isAuthenticated, role } = useAuth()
  if (loading) return null
  return <Navigate to={isAuthenticated ? homeFor(role) : '/login'} replace />
}

export default function App() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return

    navigator.serviceWorker.register('/sw.js')
      .then((registration) => {
        console.log('Service worker registered:', registration.scope)
      })
      .catch((error) => {
        console.error('Service worker registration failed:', error)
      })
  }, [])

  return (
    <AuthProvider>
    <LanguageProvider>
      <BrowserRouter>
        <InstallPrompt />

        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/" element={<StartPage />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/my" element={<SelfService />} />
            <Route path="/platform" element={<Platform />} />
            <Route path="/security" element={<Security />} />
            <Route element={<AppLayout />}>
              <Route path="/home" element={<Home />} />
              <Route path="/inventory" element={<Inventory />} />
              <Route path="/sales" element={<Sales />} />
              <Route path="/collection" element={<Collection />} />
              <Route path="/finance" element={<Finance />} />
              <Route path="/billing" element={<Billing />} />
              <Route path="/delivery" element={<DeliverySheet />} />
              <Route path="/settings" element={<DairySettings />} />
              <Route path="/procurement" element={<Procurement />} />
              <Route path="/stock" element={<StockProduction />} />
              <Route path="/accounts" element={<Accounts />} />
              <Route path="/requests" element={<Requests />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/staff" element={<Staff />} />

              <Route
                path="/manager"
                element={
                  <Suspense
                    fallback={
                      <div className="app-auth-loading" role="status">
                        Loading manager tools...
                      </div>
                    }
                  >
                    <Manager />
                  </Suspense>
                }
              />

              <Route path="/customer" element={<Customer />} />
              <Route path="/vendor" element={<Vendor />} />
            </Route>
          </Route>

          <Route path="*" element={<StartPage />} />
        </Routes>
      </BrowserRouter>
    </LanguageProvider>
    </AuthProvider>
  )
}
