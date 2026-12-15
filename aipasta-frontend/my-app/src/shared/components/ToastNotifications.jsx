import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  IconX,
  IconCheck,
  IconExclamationCircle,
  IconInfoCircle,
  IconAlertTriangle,
} from '@tabler/icons-react';

const ToastContext = React.createContext(null);

const EASE_OUT = [0.23, 1, 0.32, 1];
const MAX_TOASTS = 5;

export const useToast = () => {
  const context = React.useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return context;
};

export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const timeoutsRef = useRef(new Map());

  const clearTimer = useCallback((id) => {
    const timer = timeoutsRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timeoutsRef.current.delete(id);
    }
  }, []);

  const removeToast = useCallback(
    (id) => {
      clearTimer(id);
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    },
    [clearTimer]
  );

  const addToast = useCallback(
    (message, type = 'info', optsOrDuration = 5000) => {
      const isOptionsObj = optsOrDuration !== null && typeof optsOrDuration === 'object';
      const duration = isOptionsObj
        ? typeof optsOrDuration.duration === 'number'
          ? optsOrDuration.duration
          : 5000
        : typeof optsOrDuration === 'number'
          ? optsOrDuration
          : 5000;
      const description = isOptionsObj ? optsOrDuration.description : undefined;

      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const newToast = {
        id,
        message,
        description,
        type,
        duration,
        timestamp: Date.now(),
      };

      setToasts((prev) => {
        const trimmed = prev.length >= MAX_TOASTS ? prev.slice(-(MAX_TOASTS - 1)) : prev;
        return [...trimmed, newToast];
      });

      if (duration > 0) {
        const timeoutId = setTimeout(() => {
          removeToast(id);
        }, duration);
        timeoutsRef.current.set(id, timeoutId);
      }

      return id;
    },
    [removeToast]
  );

  const clearAllToasts = useCallback(() => {
    timeoutsRef.current.forEach((timer) => clearTimeout(timer));
    timeoutsRef.current.clear();
    setToasts([]);
  }, []);

  useEffect(() => {
    const timers = timeoutsRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const success = useCallback(
    (message, optsOrDuration) => addToast(message, 'success', optsOrDuration),
    [addToast]
  );
  const error = useCallback(
    (message, optsOrDuration) => addToast(message, 'error', optsOrDuration),
    [addToast]
  );
  const warning = useCallback(
    (message, optsOrDuration) => addToast(message, 'warning', optsOrDuration),
    [addToast]
  );
  const info = useCallback(
    (message, optsOrDuration) => addToast(message, 'info', optsOrDuration),
    [addToast]
  );

  // Keep contextValue referentially stable (never include `toasts` in dependencies)
  const contextValue = useMemo(
    () => ({
      addToast,
      removeToast,
      clearAllToasts,
      success,
      error,
      warning,
      info,
    }),
    [addToast, removeToast, clearAllToasts, success, error, warning, info]
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </ToastContext.Provider>
  );
};

const TOAST_STYLES = {
  success: {
    container:
      'bg-white/95 dark:bg-zinc-900/95 border-emerald-200/80 dark:border-emerald-500/30 text-slate-900 dark:text-zinc-100',
    iconWrap: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    progress: 'bg-emerald-500',
    Icon: IconCheck,
  },
  error: {
    container:
      'bg-white/95 dark:bg-zinc-900/95 border-rose-200/80 dark:border-rose-500/30 text-slate-900 dark:text-zinc-100',
    iconWrap: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    progress: 'bg-rose-500',
    Icon: IconExclamationCircle,
  },
  warning: {
    container:
      'bg-white/95 dark:bg-zinc-900/95 border-amber-200/80 dark:border-amber-500/30 text-slate-900 dark:text-zinc-100',
    iconWrap: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    progress: 'bg-amber-500',
    Icon: IconAlertTriangle,
  },
  info: {
    container:
      'bg-white/95 dark:bg-zinc-900/95 border-slate-200/90 dark:border-zinc-700/80 text-slate-900 dark:text-zinc-100',
    iconWrap: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    progress: 'bg-violet-500',
    Icon: IconInfoCircle,
  },
};

const Toast = ({ toast, onRemove }) => {
  const variant = TOAST_STYLES[toast.type] || TOAST_STYLES.info;
  const Icon = variant.Icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, scale: 0.96 }}
      transition={{ duration: 0.22, ease: EASE_OUT }}
      className={`
        ${variant.container}
        pointer-events-auto relative overflow-hidden
        w-full max-w-sm rounded-2xl border p-3.5
        shadow-xl shadow-black/10 dark:shadow-black/40 backdrop-blur-xl
      `}
    >
      {toast.duration > 0 && (
        <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-slate-900/5 dark:bg-white/10">
          <div
            className={`h-full w-full toast-progress-bar ${variant.progress}`}
            style={{ animationDuration: `${toast.duration}ms` }}
          />
        </div>
      )}

      <div className="flex items-start gap-3">
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${variant.iconWrap}`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </motion.div>

        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-sm font-medium leading-snug break-words">
            {toast.message}
          </p>
          {toast.description && (
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-zinc-400 break-words">
              {toast.description}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => onRemove(toast.id)}
          aria-label="Dismiss notification"
          className="
            inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg
            text-slate-400 dark:text-zinc-500
            hover:bg-slate-100 dark:hover:bg-zinc-800
            hover:text-slate-700 dark:hover:text-zinc-200
            active:scale-[0.97]
            transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500
          "
        >
          <IconX className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </motion.div>
  );
};

const ToastContainer = ({ toasts, onRemove }) => {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed top-4 right-4 z-[90] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} onRemove={onRemove} />
        ))}
      </AnimatePresence>
    </div>
  );
};

export default ToastProvider;
