import React, { useState, useEffect, useRef } from 'react';
import {
  IconEye,
  IconEyeOff,
  IconUser,
  IconMail,
  IconLock,
  IconX,
  IconCheck,
} from '@tabler/icons-react';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../shared';
import { buildApiUrl, checkBackendHealth } from '../../../lib/api-client';

const BTN_INTERACTION =
  'transition-[transform,background-color,color,opacity,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

const NAME_REGEX = /^[a-zA-Z\s]+$/;
const PASSWORD_COMPLEXITY_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/;

const AuthModal = ({ isOpen, onClose, initialMode = 'login', requireAuth = false }) => {
  const [mode, setMode] = useState(initialMode);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [backendOnline, setBackendOnline] = useState(true);
  const [gsiReady, setGsiReady] = useState(null);

  const { login, register, loginWithToken } = useAuth();
  const toast = useToast();

  const toastRef = useRef(toast);
  const loginWithTokenRef = useRef(loginWithToken);
  const onCloseRef = useRef(onClose);
  const googleButtonRef = useRef(null);

  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    loginWithTokenRef.current = loginWithToken;
  }, [loginWithToken]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (!isOpen || requireAuth) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onCloseRef.current?.();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, requireAuth]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const validateInput = () => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const trimmedEmail = formData.email.trim();

    if (mode === 'login') {
      if (!trimmedEmail || !emailRegex.test(trimmedEmail)) {
        toastRef.current?.error('Please enter a valid email address');
        return false;
      }
      if (!formData.password) {
        toastRef.current?.error('Password is required');
        return false;
      }
      return true;
    }

    const trimmedName = formData.name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 50) {
      toastRef.current?.error('Name must be between 2 and 50 characters');
      return false;
    }
    if (!NAME_REGEX.test(trimmedName)) {
      toastRef.current?.error('Name can only contain letters and spaces');
      return false;
    }
    if (!trimmedEmail || !emailRegex.test(trimmedEmail)) {
      toastRef.current?.error('Please enter a valid email address');
      return false;
    }
    if (formData.password.length < 8) {
      toastRef.current?.error('Password must be at least 8 characters long');
      return false;
    }
    if (!PASSWORD_COMPLEXITY_REGEX.test(formData.password)) {
      toastRef.current?.error(
        'Password must include uppercase, lowercase, number, and special character (@$!%*?&)'
      );
      return false;
    }
    if (formData.password !== formData.confirmPassword) {
      toastRef.current?.error('Passwords do not match');
      return false;
    }
    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (!validateInput()) {
      return;
    }

    setLoading(true);
    try {
      const result =
        mode === 'login'
          ? await login(formData.email.trim(), formData.password)
          : await register(formData.name.trim(), formData.email.trim(), formData.password);

      if (result.success) {
        toastRef.current?.success(
          mode === 'login' ? 'Welcome back!' : 'Account created successfully!'
        );
        setFormData({
          name: '',
          email: '',
          password: '',
          confirmPassword: '',
        });
        onCloseRef.current?.();
      } else {
        const errorMessage = result.error || 'Authentication failed';
        const lower = errorMessage.toLowerCase();

        if (lower.includes('already exists') || lower.includes('already registered')) {
          toastRef.current?.error('An account with this email already exists. Try signing in.');
          setMode('login');
        } else if (lower.includes('not found')) {
          toastRef.current?.error('No account found with this email. Please create one.');
          setMode('register');
        } else {
          toastRef.current?.error(errorMessage);
        }

        setFormData((prev) => ({
          ...prev,
          password: '',
          confirmPassword: '',
        }));
      }
    } catch (error) {
      console.error('Auth error:', error);
      toastRef.current?.error(
        error?.message?.includes('fetch')
          ? 'Unable to connect to server. Please check your internet connection.'
          : error?.message || 'Something went wrong. Please try again.'
      );
      setFormData((prev) => ({
        ...prev,
        password: '',
        confirmPassword: '',
      }));
    } finally {
      setLoading(false);
    }
  };

  // Google Identity Services integration
  useEffect(() => {
    if (!isOpen) return undefined;

    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId) {
      return undefined;
    }

    const loadScript = () =>
      new Promise((resolve, reject) => {
        if (document.getElementById('gsi-client')) return resolve();
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.id = 'gsi-client';
        script.async = true;
        script.defer = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Failed to load Google Identity script'));
        document.head.appendChild(script);
      });

    let cancelled = false;

    loadScript()
      .then(async () => {
        if (cancelled) return;

        const waitForGsi = () =>
          new Promise((resolve) => {
            const start = Date.now();
            const check = () => {
              if (window.google?.accounts?.id) return resolve(true);
              if (Date.now() - start > 1500) return resolve(false);
              setTimeout(check, 60);
            };
            check();
          });

        const gsiPresent = await waitForGsi();
        if (!gsiPresent || cancelled) {
          setGsiReady(false);
          return;
        }

        if (!window.google.__aipasta_gsi_initialized) {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: async (response) => {
              const idToken = response?.credential;
              if (!idToken) {
                toastRef.current?.error('Google authentication failed');
                return;
              }

              try {
                const resp = await fetch(buildApiUrl('/api/auth/google'), {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ idToken }),
                });

                if (!resp.ok) {
                  let errorMessage = 'Google login failed';
                  try {
                    const data = await resp.json();
                    errorMessage = data.message || errorMessage;
                  } catch {
                    // ignore
                  }
                  toastRef.current?.error(errorMessage);
                  return;
                }

                const data = await resp.json();
                await loginWithTokenRef.current?.(data.token, data.data?.user);
                toastRef.current?.success('Logged in with Google');
                onCloseRef.current?.();
              } catch (err) {
                toastRef.current?.error(
                  err?.message?.includes('fetch')
                    ? 'Backend server is currently offline.'
                    : `Google sign-in failed: ${err?.message || 'Unknown error'}`
                );
              }
            },
          });
          window.google.__aipasta_gsi_initialized = true;
        }

        if (googleButtonRef.current) {
          window.google.accounts.id.renderButton(googleButtonRef.current, {
            theme: 'outline',
            size: 'large',
          });
          setGsiReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) setGsiReady(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Backend health check when modal opens
  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;

    checkBackendHealth()
      .then((isHealthy) => {
        if (!active) return;
        setBackendOnline(isHealthy);
        if (!isHealthy) {
          toastRef.current?.warning(
            'Backend server appears offline. Authentication may not work until it reconnects.'
          );
        }
      })
      .catch(() => {
        if (active) setBackendOnline(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen]);

  const switchMode = (newMode) => {
    setMode(newMode);
    setFormData({
      name: '',
      email: '',
      password: '',
      confirmPassword: '',
    });
  };

  if (!isOpen) return null;

  const passwordChecks = [
    { label: '8+ characters', pass: formData.password.length >= 8 },
    { label: 'Uppercase & lowercase', pass: /[a-z]/.test(formData.password) && /[A-Z]/.test(formData.password) },
    { label: 'Number & symbol (@$!%*?&)', pass: /\d/.test(formData.password) && /[@$!%*?&]/.test(formData.password) },
  ];

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={() => {
        if (!requireAuth) onClose?.();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-md w-full p-6 relative shadow-2xl max-h-[92vh] overflow-y-auto"
      >
        {!requireAuth && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className={`absolute top-4 right-4 p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 ${BTN_INTERACTION}`}
          >
            <IconX size={20} />
          </button>
        )}

        <div className="mb-5">
          <h2
            id="auth-modal-title"
            className="text-2xl font-bold text-neutral-900 dark:text-white mb-1"
          >
            {mode === 'login' ? 'Welcome back' : 'Create account'}
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {mode === 'login'
              ? 'Sign in to access your AI Pasta workspace'
              : 'Join AI Pasta and start with 10,000 free tokens'}
          </p>
        </div>

        {!backendOnline && (
          <div
            role="status"
            className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-center gap-2"
          >
            <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse flex-shrink-0" />
            <span className="text-xs sm:text-sm text-red-700 dark:text-red-300">
              Backend offline — authentication unavailable until server connects
            </span>
          </div>
        )}

        {/* Mode Tabs */}
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="flex bg-neutral-100 dark:bg-neutral-800 rounded-xl p-1 mb-5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => switchMode('login')}
            className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium ${BTN_INTERACTION} ${
              mode === 'login'
                ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => switchMode('register')}
            className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium ${BTN_INTERACTION} ${
              mode === 'register'
                ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-name"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Full Name
              </label>
              <div className="relative">
                <IconUser
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                  size={18}
                />
                <input
                  id="auth-name"
                  type="text"
                  name="name"
                  placeholder="Letters and spaces only"
                  value={formData.name}
                  onChange={handleInputChange}
                  required
                  className="w-full pl-10 pr-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 bg-neutral-50 dark:bg-neutral-800 text-sm text-neutral-900 dark:text-white placeholder-neutral-400"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
            >
              Email Address
            </label>
            <div className="relative">
              <IconMail
                className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                size={18}
              />
              <input
                id="auth-email"
                type="email"
                name="email"
                placeholder="you@example.com"
                value={formData.email}
                onChange={handleInputChange}
                required
                className="w-full pl-10 pr-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 bg-neutral-50 dark:bg-neutral-800 text-sm text-neutral-900 dark:text-white placeholder-neutral-400"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
            >
              Password
            </label>
            <div className="relative">
              <IconLock
                className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                size={18}
              />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                name="password"
                placeholder={mode === 'register' ? 'Min 8 chars, Aa1@' : 'Enter your password'}
                value={formData.password}
                onChange={handleInputChange}
                required
                minLength={mode === 'register' ? 8 : 1}
                className="w-full pl-10 pr-11 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 bg-neutral-50 dark:bg-neutral-800 text-sm text-neutral-900 dark:text-white placeholder-neutral-400"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 p-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
              >
                {showPassword ? <IconEyeOff size={18} /> : <IconEye size={18} />}
              </button>
            </div>

            {mode === 'register' && formData.password.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {passwordChecks.map((check) => (
                  <span
                    key={check.label}
                    className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full ${
                      check.pass
                        ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    <IconCheck className="w-3 h-3" />
                    {check.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-confirm-password"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Confirm Password
              </label>
              <div className="relative">
                <IconLock
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                  size={18}
                />
                <input
                  id="auth-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  name="confirmPassword"
                  placeholder="Re-enter password"
                  value={formData.confirmPassword}
                  onChange={handleInputChange}
                  required
                  minLength={8}
                  className="w-full pl-10 pr-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 bg-neutral-50 dark:bg-neutral-800 text-sm text-neutral-900 dark:text-white placeholder-neutral-400"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className={`w-full bg-purple-600 hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed text-white py-2.5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 shadow-sm ${BTN_INTERACTION}`}
          >
            {loading && (
              <span className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
            )}
            <span>
              {loading
                ? 'Processing...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account'}
            </span>
          </button>
        </form>

        <div className="mt-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="h-px bg-neutral-200 dark:bg-neutral-800 flex-1" />
            <div className="text-xs text-neutral-400">OR</div>
            <div className="h-px bg-neutral-200 dark:bg-neutral-800 flex-1" />
          </div>
          <div className="w-full flex flex-col items-center gap-2">
            <div ref={googleButtonRef} className="min-h-[40px] flex items-center justify-center" />
            {gsiReady === false && (
              <button
                type="button"
                onClick={() =>
                  toastRef.current?.info(
                    'Google Sign-In is unavailable in this environment. Use email and password.'
                  )
                }
                className={`inline-flex items-center justify-center px-4 py-2 border border-neutral-200 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-800 text-sm text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-700 ${BTN_INTERACTION}`}
              >
                Continue with Google
              </button>
            )}
          </div>
        </div>

        <div className="mt-5 text-center text-sm text-neutral-600 dark:text-neutral-400">
          {mode === 'login' ? (
            <p>
              Don&apos;t have an account?{' '}
              <button
                type="button"
                onClick={() => switchMode('register')}
                className="text-purple-600 dark:text-purple-400 hover:underline font-medium"
              >
                Sign up
              </button>
            </p>
          ) : (
            <p>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-purple-600 dark:text-purple-400 hover:underline font-medium"
              >
                Sign in
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default AuthModal;
