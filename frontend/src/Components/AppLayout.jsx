import { Outlet, useNavigate } from 'react-router-dom'
import AppSidebar from './AppSidebar'
import { useAuth } from '../context/AuthContext'

export default function AppLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  return (
    <div className="app-layout">
      <AppSidebar user={user} onLogout={() => { logout(); navigate('/login') }} />
      <div className="app-content">
        <Outlet />
      </div>
    </div>
  )
}
