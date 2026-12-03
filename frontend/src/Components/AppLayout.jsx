import { ClerkLoaded, ClerkLoading, Show } from '@clerk/react'
import { Navigate, Outlet } from 'react-router-dom'
import AppSidebar from './AppSidebar'

export default function AppLayout() {
  return (
    <>
      <ClerkLoading>
        <div className="app-auth-loading" role="status">Loading your workspace...</div>
      </ClerkLoading>
      <ClerkLoaded>
        <Show when="signed-in">
          <div className="app-layout">
            <AppSidebar />
            <div className="app-content">
              <Outlet />
            </div>
          </div>
        </Show>
        <Show when="signed-out">
          <Navigate to="/" replace />
        </Show>
      </ClerkLoaded>
    </>
  )
}
