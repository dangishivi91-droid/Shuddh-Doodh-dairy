import { createContext, useContext, useState, useEffect } from 'react';
import { API_BASE_URL } from '../apiConfig';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    // Check for existing user in localStorage
    const stored = localStorage.getItem('sd_user');
    if (stored) {
      try {
        setUser(JSON.parse(stored));
      } catch {
        localStorage.removeItem('sd_user');
      }
    }
    setLoading(false);
  }, []);

  const signup = async (formData) => {
    try {
      setError('');
      const response = await fetch(`${API_BASE_URL}/api/customers/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          phone: formData.phone,
          address: formData.address || '',
          is_active: true,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const message = errorData.detail || Object.values(errorData).flat().join(' ');
        throw new Error(message || `Signup failed (${response.status}). Please try again.`);
      }

      const customer = await response.json();

      const authUser = {
        id: `customer_${customer.id}`,
        email: formData.email,
        name: formData.name,
        phone: formData.phone,
        role: 'customer',
        customerId: customer.id,
        token: 'local-' + Math.random().toString(36).substr(2),
      };

      localStorage.setItem('sd_user', JSON.stringify(authUser));
      setUser(authUser);
      return authUser;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  const login = async (formData) => {
    try {
      setError('');
      const response = await fetch(`${API_BASE_URL}/api/customers/`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || `Failed to load customers (${response.status}).`);
      }

      const customers = await response.json();
      const customer = customers.find(
        (c) => c.name.toLowerCase() === formData.name.toLowerCase() && c.phone === formData.phone
      );

      if (!customer) {
        throw new Error('Invalid name or phone number.');
      }

      const authUser = {
        id: `customer_${customer.id}`,
        email: formData.email || '',
        name: customer.name,
        phone: customer.phone,
        role: 'customer',
        customerId: customer.id,
        token: 'local-' + Math.random().toString(36).substr(2),
      };

      localStorage.setItem('sd_user', JSON.stringify(authUser));
      setUser(authUser);
      return authUser;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  const logout = () => {
    localStorage.removeItem('sd_user');
    setUser(null);
    setError('');
  };

  const value = {
    user,
    loading,
    error,
    signup,
    login,
    logout,
    isAuthenticated: !!user,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
