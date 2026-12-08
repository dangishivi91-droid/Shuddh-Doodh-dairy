/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { API_BASE_URL } from '../apiConfig';

const AuthContext = createContext(null);
const STORAGE_KEY = 'sd_auth';

export const ROLE_LABELS = {
  superadmin: 'Platform admin',
  owner: 'Dairy owner',
  manager: 'Manager',
  accountant: 'Accountant',
  collection: 'Collection operator',
  delivery: 'Delivery staff',
  customer: 'Customer',
  vendor: 'Vendor',
};

// Which admin pages each role may open. Owner and manager see everything.
export const ROLE_PAGES = {
  accountant: ['/billing', '/home', '/customer', '/vendor', '/procurement', '/sales', '/finance', '/inventory', '/stock', '/accounts', '/requests', '/reports'],
  collection: ['/procurement', '/collection'],
  delivery: ['/delivery', '/sales', '/requests'],
  customer: ['/my'],
  superadmin: ['/platform'],
  vendor: ['/my'],
};

export function canOpen(role, path) {
  if (path === '/security') return Boolean(role);
  if (role === 'owner' || role === 'manager') return path !== '/my' && path !== '/platform';
  return (ROLE_PAGES[role] || []).includes(path);
}

export function homeFor(role) {
  if (role === 'owner' || role === 'manager') return '/home';
  return (ROLE_PAGES[role] || ['/login'])[0];
}

export function getStoredToken() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY))?.token || null;
  } catch {
    return null;
  }
}

async function postJson(path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Token ${token}`;
  const response = await fetch(`${API_BASE_URL}/api/${path}/`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 429) throw new Error('Too many attempts. Please wait a minute and try again.');
    throw new Error(data.error || data.detail || `Request failed (${response.status}).`);
  }
  return data;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getStoredToken()));
  const [error, setError] = useState('');

  const clear = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('sd_user');
    setUser(null);
  }, []);

  // On load, confirm the saved token with the server instead of trusting localStorage.
  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    fetch(`${API_BASE_URL}/api/auth/profile/`, { headers: { Authorization: `Token ${token}` } })
      .then((response) => (response.ok ? response.json() : Promise.reject(response)))
      .then((data) => setUser(data.user))
      .catch(() => clear())
      .finally(() => setLoading(false));
  }, [clear]);

  useEffect(() => {
    const onExpired = () => clear();
    window.addEventListener('sd-auth-expired', onExpired);
    return () => window.removeEventListener('sd-auth-expired', onExpired);
  }, [clear]);

  const save = (data) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: data.token }));
    setUser(data.user);
    return data.user;
  };

  const signup = async (formData) => {
    setError('');
    try {
      return save(await postJson('auth/register', formData));
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  const login = async ({ phone, password }) => {
    setError('');
    try {
      return save(await postJson('auth/login', { phone, password }));
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  const otpLogin = async ({ phone, code }) => {
    setError('');
    return save(await postJson('auth/otp/login', { phone, code }));
  };

  const requestOtp = (phone, purpose) => postJson('auth/otp/request', { phone, purpose });

  const resetPassword = (data) => postJson('auth/password/reset', data);

  // After a password change the server issues a new session key.
  const replaceToken = (token) => localStorage.setItem(STORAGE_KEY, JSON.stringify({ token }));

  const logout = async () => {
    const token = getStoredToken();
    clear();
    setError('');
    if (token) await postJson('auth/logout', {}, token).catch(() => {});
  };

  const value = {
    user,
    role: user?.role || null,
    loading,
    error,
    signup,
    login,
    otpLogin,
    requestOtp,
    resetPassword,
    replaceToken,
    logout,
    isAuthenticated: !!user,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
