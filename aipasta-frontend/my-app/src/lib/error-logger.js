// Error logging and monitoring utilities (local ring-buffer + console logging; no dead /api/errors calls)
class ErrorLogger {
  constructor() {
    this.isProduction = process.env.NODE_ENV === 'production';
    this.maxBufferSize = 100;
    this.errorBuffer = [];
  }

  _normalizeError(error) {
    if (!error) {
      return { message: 'Unknown error', stack: null, name: 'Error' };
    }
    if (error instanceof Error) {
      return {
        message: error.message || 'Unknown error',
        stack: error.stack || null,
        name: error.name || 'Error',
      };
    }
    if (typeof error === 'object') {
      return {
        message: error.message || error.error || JSON.stringify(error),
        stack: error.stack || null,
        name: error.name || error.code || 'Error',
      };
    }
    return { message: String(error), stack: null, name: 'Error' };
  }

  _pushToBuffer(errorData) {
    this.errorBuffer.push(errorData);
    if (this.errorBuffer.length > this.maxBufferSize) {
      this.errorBuffer.shift();
    }
  }

  getRecentErrors() {
    return [...this.errorBuffer];
  }

  clearErrors() {
    this.errorBuffer = [];
  }

  // Log errors safely to console and bounded local ring buffer
  async logError(error, context = {}) {
    const normalized = this._normalizeError(error);
    const errorData = {
      name: normalized.name,
      message: normalized.message,
      stack: this.isProduction ? undefined : normalized.stack,
      timestamp: new Date().toISOString(),
      userAgent: typeof window !== 'undefined' && window.navigator ? window.navigator.userAgent : 'unknown',
      url: typeof window !== 'undefined' && window.location ? window.location.href : 'unknown',
      context,
    };

    this._pushToBuffer(errorData);

    if (!this.isProduction) {
      console.error('Error logged:', errorData);
    } else {
      console.error(`[ErrorLogger] ${errorData.name}: ${errorData.message}`, context?.type || '');
    }

    // Optional external error tracker hook (no backend /api/errors network call)
    if (this.isProduction && typeof window !== 'undefined' && window.Sentry?.captureException) {
      try {
        window.Sentry.captureException(error instanceof Error ? error : new Error(normalized.message), {
          extra: context,
        });
      } catch {
        // Ignore telemetry hook errors
      }
    }
  }

  // Log user actions for debugging
  logUserAction(action, data = {}) {
    if (!this.isProduction) {
      console.log('User Action:', { action, data, timestamp: new Date().toISOString() });
    }
  }

  // Log API errors with more context
  async logAPIError(endpoint, error, requestData = {}) {
    const normalized = this._normalizeError(error);
    const context = {
      type: 'API_ERROR',
      endpoint,
      requestData,
      errorType: normalized.name || 'Unknown',
    };

    await this.logError(error, context);
  }

  // Log authentication errors
  async logAuthError(action, error, userData = {}) {
    const safeUserData =
      userData && typeof userData === 'object'
        ? {
            ...userData,
            password: undefined,
            token: undefined,
          }
        : {};

    const context = {
      type: 'AUTH_ERROR',
      action,
      userData: safeUserData,
    };

    await this.logError(error, context);
  }

  // Performance monitoring
  startPerformanceTimer(label) {
    if (!this.isProduction && typeof window !== 'undefined' && window.performance?.mark) {
      try {
        window.performance.mark(`${label}-start`);
      } catch {
        // Ignore invalid mark names
      }
    }
  }

  endPerformanceTimer(label) {
    if (!this.isProduction && typeof window !== 'undefined' && window.performance?.measure) {
      try {
        window.performance.mark(`${label}-end`);
        window.performance.measure(label, `${label}-start`, `${label}-end`);

        const measures = window.performance.getEntriesByName(label);
        if (measures.length > 0) {
          console.log(`Performance: ${label} took ${measures[0].duration.toFixed(2)}ms`);
        }
      } catch (error) {
        console.warn('Performance measurement failed:', error);
      }
    }
  }
}

// Create singleton instance
const errorLogger = new ErrorLogger();

// Convenience functions
export const logError = (error, context) => errorLogger.logError(error, context);
export const logUserAction = (action, data) => errorLogger.logUserAction(action, data);
export const logAPIError = (endpoint, error, requestData) => errorLogger.logAPIError(endpoint, error, requestData);
export const logAuthError = (action, error, userData) => errorLogger.logAuthError(action, error, userData);
export const startTimer = (label) => errorLogger.startPerformanceTimer(label);
export const endTimer = (label) => errorLogger.endPerformanceTimer(label);
export const getRecentErrors = () => errorLogger.getRecentErrors();
export const clearErrors = () => errorLogger.clearErrors();

// Global error handler for unhandled promise rejections and uncaught errors (attached once)
if (typeof window !== 'undefined' && !window.__aiPastaErrorLoggerAttached) {
  window.__aiPastaErrorLoggerAttached = true;

  window.addEventListener('unhandledrejection', (event) => {
    logError(event.reason || 'Unhandled promise rejection', {
      type: 'UNHANDLED_PROMISE_REJECTION',
    });
  });

  window.addEventListener('error', (event) => {
    logError(event.error || event.message || 'Uncaught error', {
      type: 'UNCAUGHT_ERROR',
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    });
  });
}

export default errorLogger;
