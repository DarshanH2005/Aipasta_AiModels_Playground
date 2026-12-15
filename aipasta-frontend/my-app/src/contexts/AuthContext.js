import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { logAuthError } from '../lib/error-logger';
import { clearChatSessionsCache } from '../lib/api-client';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== 'undefined' && window.location.hostname === 'localhost'
    ? 'http://localhost:5000'
    : '');

const AuthContext = createContext();

const extractUserBalance = (userObj) => {
  if (!userObj || typeof userObj !== 'object') return 0;
  return userObj.tokens?.balance ?? userObj.credits ?? 0;
};

// Local safe parse helper for client-side fetch responses
async function safeParseResponse(response) {
  try {
    const text = await response.text();
    const contentType = response.headers.get('content-type') || '';
    if (contentType.toLowerCase().includes('application/json')) {
      try {
        return JSON.parse(text);
      } catch {
        return { __nonJson: true, text };
      }
    }
    const trimmed = (text || '').trim();
    if (
      trimmed.startsWith('<!DOCTYPE') ||
      trimmed.toLowerCase().startsWith('<html') ||
      trimmed.startsWith('<div')
    ) {
      return { __nonJson: true, html: true, text };
    }
    try {
      return JSON.parse(text);
    } catch {
      return { __nonJson: true, text };
    }
  } catch (err) {
    return { __nonJson: true, text: String(err) };
  }
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [credits, setCredits] = useState(0);

  // Get auth headers with token
  const getAuthHeaders = useCallback(() => {
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
    return {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    };
  }, []);

  // Login function
  const login = async (email, password) => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });

      const data = await safeParseResponse(response);

      if (!response.ok) {
        if (response.status === 429) {
          return {
            success: false,
            error: 'Server is temporarily busy. Please try again in a few minutes.',
          };
        }

        return { success: false, error: data?.message || 'Login failed' };
      }

      const token = data?.token;
      const loggedInUser = data?.data?.user;
      if (!token || !loggedInUser) {
        return {
          success: false,
          error: data?.message || 'Invalid response received from authentication server.',
        };
      }

      localStorage.setItem('authToken', token);
      setUser(loggedInUser);
      setCredits(extractUserBalance(loggedInUser));

      return { success: true, user: loggedInUser };
    } catch (error) {
      await logAuthError('login', error, { email });
      console.error('Login error:', error);

      if (error?.name === 'TypeError' && error?.message?.includes('fetch')) {
        return {
          success: false,
          error: 'Unable to connect to server. Please check your connection and try again.',
        };
      }
      if (
        error?.message?.includes('NetworkError') ||
        error?.message?.includes('Failed to fetch')
      ) {
        return {
          success: false,
          error: 'Network error. Please check your internet connection.',
        };
      }

      return { success: false, error: error?.message || 'Network error occurred' };
    }
  };

  // Get current user (only clears authToken on explicit 401/403 rejection, never on network errors)
  const getCurrentUser = useCallback(async () => {
    if (typeof window === 'undefined') {
      setLoading(false);
      return;
    }

    const token = localStorage.getItem('authToken');
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      const response = await fetch(`${API_BASE}/api/auth/me`, {
        method: 'GET',
        headers: getAuthHeaders(),
      });

      if (response.ok) {
        const data = await safeParseResponse(response);
        const currentUser = data?.data?.user;
        if (currentUser) {
          setUser(currentUser);
          setCredits(extractUserBalance(currentUser));
        }
      } else if (response.status === 401 || response.status === 403) {
        localStorage.removeItem('authToken');
        setUser(null);
        setCredits(0);
      } else {
        console.warn('getCurrentUser returned non-auth error:', response.status);
      }
    } catch (error) {
      console.error('Get current user error (preserving token on network failure):', error);
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  // Accept a JWT token and user object from external providers (e.g., Google)
  const loginWithToken = async (token, userObj) => {
    try {
      if (!token) return { success: false, error: 'No token provided' };
      localStorage.setItem('authToken', token);
      if (userObj) {
        setUser(userObj);
        setCredits(extractUserBalance(userObj));
      } else {
        await getCurrentUser();
      }
      return { success: true };
    } catch (err) {
      console.error('loginWithToken error:', err);
      return { success: false, error: err?.message || 'Failed to set token' };
    }
  };

  // Register function
  const register = async (name, email, password) => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name, email, password }),
      });

      const data = await safeParseResponse(response);

      if (!response.ok) {
        if (response.status === 429) {
          return {
            success: false,
            error: 'Server is temporarily busy. Please try again in a few minutes.',
          };
        }

        return { success: false, error: data?.message || 'Registration failed' };
      }

      const token = data?.token;
      const registeredUser = data?.data?.user;
      if (!token || !registeredUser) {
        return {
          success: false,
          error: data?.message || 'Invalid response received from registration server.',
        };
      }

      localStorage.setItem('authToken', token);
      setUser(registeredUser);
      setCredits(extractUserBalance(registeredUser));

      return { success: true, user: registeredUser };
    } catch (error) {
      console.error('Registration error:', error);

      if (error?.name === 'TypeError' && error?.message?.includes('fetch')) {
        return {
          success: false,
          error: 'Unable to connect to server. Please check your connection and try again.',
        };
      }
      if (
        error?.message?.includes('NetworkError') ||
        error?.message?.includes('Failed to fetch')
      ) {
        return {
          success: false,
          error: 'Network error. Please check your internet connection.',
        };
      }

      return { success: false, error: error?.message || 'Network error occurred' };
    }
  };

  // Logout function
  const logout = async () => {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('authToken');
          localStorage.removeItem('ai_pasta_wallet');
          localStorage.removeItem('aipasta-wallet');
          localStorage.removeItem('modelFavoriteGroups');
        } catch (storageErr) {
          console.warn('Failed to clear localStorage on logout:', storageErr);
        }

        if (window.sessionStorage) {
          try {
            sessionStorage.clear();
          } catch {
            // Ignore storage errors
          }
        }
      }

      clearChatSessionsCache();
      setUser(null);
      setCredits(0);

      if (typeof window !== 'undefined') {
        window.location.href = '/';
      }
    }
  };

  // Deduct credits
  const deductCredits = async (amount) => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/deduct-credits`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ amount }),
      });

      const data = await safeParseResponse(response);

      if (!response.ok) {
        if (response.status === 403 && data?.message?.includes('Insufficient credits')) {
          return {
            success: false,
            error: 'Insufficient credits',
            type: 'INSUFFICIENT_CREDITS',
          };
        }
        return { success: false, error: data?.message || 'Failed to deduct credits' };
      }

      const remaining = data?.data?.creditsRemaining ?? 0;
      setCredits(remaining);
      return { success: true, creditsRemaining: remaining };
    } catch (error) {
      console.error('Deduct credits error:', error);
      return { success: false, error: error?.message || 'Failed to deduct credits' };
    }
  };

  // Get credits
  const getCredits = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/credits`, {
        method: 'GET',
        headers: getAuthHeaders(),
      });

      const data = await safeParseResponse(response);

      if (response.ok && data?.data?.credits !== undefined) {
        const fetchedCredits = data.data.credits ?? 0;
        setCredits(fetchedCredits);
        return fetchedCredits;
      }
    } catch (error) {
      console.error('Get credits error:', error);
    }
    return credits;
  };

  // Update credits (for when we get updated credits from API responses)
  const updateCredits = (newCredits) => {
    setCredits(newCredits ?? 0);
  };

  // Load user on app start
  useEffect(() => {
    getCurrentUser();
  }, [getCurrentUser]);

  // Listen for global user updates from API calls (e.g., after chat responses)
  useEffect(() => {
    const handler = (e) => {
      const detail = e?.detail;
      let updatedUser = null;

      if (!detail || typeof detail !== 'object') {
        updatedUser = null;
      } else if ('_id' in detail || 'email' in detail) {
        updatedUser = detail;
      } else if ('credits' in detail || 'tokens' in detail) {
        updatedUser = detail;
      } else if (detail.user && typeof detail.user === 'object') {
        updatedUser = detail.user;
      } else if (detail.data?.user && typeof detail.data.user === 'object') {
        updatedUser = detail.data.user;
      }

      if (updatedUser) {
        try {
          setUser((prev) => {
            if (!prev) {
              return '_id' in updatedUser || 'email' in updatedUser ? updatedUser : null;
            }
            const mergedTokens = {
              ...(prev.tokens || {}),
              ...(updatedUser.tokens && typeof updatedUser.tokens === 'object'
                ? updatedUser.tokens
                : {}),
            };
            return {
              ...prev,
              ...updatedUser,
              tokens: mergedTokens,
            };
          });

          const hasTokensBalance =
            updatedUser.tokens &&
            typeof updatedUser.tokens === 'object' &&
            'balance' in updatedUser.tokens;

          if (hasTokensBalance) {
            setCredits(updatedUser.tokens.balance ?? 0);
          } else if ('credits' in updatedUser) {
            setCredits(updatedUser.credits ?? 0);
          }
        } catch (err) {
          console.warn('Failed to apply global user update:', err);
        }
      } else {
        try {
          getCurrentUser();
        } catch (err) {
          console.warn('Failed to refresh user after userUpdated event:', err);
        }
      }
    };

    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('aiPasta:userUpdated', handler);
    }

    return () => {
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('aiPasta:userUpdated', handler);
      }
    };
  }, [getCurrentUser]);

  const value = {
    user,
    credits,
    loading,
    login,
    register,
    loginWithToken,
    logout,
    deductCredits,
    getCredits,
    updateCredits,
    refreshUser: getCurrentUser,
    isAuthenticated: !!user,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export default AuthProvider;
