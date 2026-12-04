import { Outlet } from 'react-router-dom'
import AppSidebar from './AppSidebar'

export default function AppLayout() {
  return (
    <div className="app-layout">
      <AppSidebar />
      <div className="app-content">
        <Outlet />
      </div>
    </div>
  )
}
