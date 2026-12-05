import { lazy, Suspense, useEffect } from 'react'
import AppLayout from './Components/AppLayout'
import Home from './pages/Home'
import Inventory from './pages/Inventory'
import Sales from './pages/Sales'
import Collection from './pages/Collection'
import Finance from './pages/Finance'
import Customer from './pages/CustomerDetails'
import Vendor from './pages/vendorDetails'
import InstallPrompt from './Components/InstallPrompt'
import './Components/InstallPrompt.css'
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom'

const Manager = lazy(() => import('./pages/Manager'))

export default function App() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return

    navigator.serviceWorker.register('/sw.js').then((registration) => {
      console.log('Service worker registered:', registration.scope)
    }).catch((error) => {
      console.error('Service worker registration failed:', error)
    })
  }, [])

  return (
    <BrowserRouter>
      <InstallPrompt />
      <Routes>
        <Route path="/" element={<Navigate to="/home" replace />} />
        <Route element={<AppLayout />}>
          <Route path="/home" element={<Home />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/sales" element={<Sales />} />
          <Route path="/collection" element={<Collection />} />
          <Route path="/finance" element={<Finance />} />
          <Route path="/manager" element={
            <Suspense fallback={<div className="app-auth-loading" role="status">Loading manager tools...</div>}>
              <Manager />
            </Suspense>
          } />
          <Route path="/customer" element={<Customer />} />
          <Route path="/vendor" element={<Vendor />} />
        </Route>
        <Route path="*" element={<Navigate to="/home" replace />} />
      </Routes>
    </BrowserRouter>
  )
}