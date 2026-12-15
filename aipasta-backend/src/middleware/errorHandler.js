class AppError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    this.isOperational = true;

    Error.captureStackTrace(this, this.constructor);
  }
}

const handleCastErrorDB = (err) => {
  const message = `Invalid ${err.path}: ${err.value}`;
  return new AppError(message, 400);
};

const handleDuplicateFieldsDB = (err) => {
  let value = 'duplicate value';
  if (err.keyValue && typeof err.keyValue === 'object') {
    value = Object.entries(err.keyValue)
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');
  } else if (typeof err.message === 'string') {
    const match = err.message.match(/(["'])(\\?.)*?\1/);
    if (match && match[0]) {
      value = match[0];
    }
  }
  const message = `Duplicate field value: ${value}. Please use another value!`;
  return new AppError(message, 400);
};

const handleValidationErrorDB = (err) => {
  const errors = Object.values(err.errors || {}).map(el => el.message);
  const message = `Invalid input data. ${errors.join('. ')}`;
  return new AppError(message, 400);
};

const handleJWTError = () =>
  new AppError('Invalid token. Please log in again!', 401);

const handleJWTExpiredError = () =>
  new AppError('Your token has expired! Please log in again.', 401);

const buildSafeUserSnapshot = (user) => {
  if (!user) return undefined;
  const tokens = user.tokens || {};
  return {
    credits: user.credits,
    tokens: {
      balance: tokens.balance ?? 0,
      freeTokens: tokens.freeTokens ?? 0,
      paidTokens: tokens.paidTokens ?? 0,
      totalUsed: tokens.totalUsed ?? 0
    }
  };
};

const attachErrorMetadata = (payload, err) => {
  if (err.code !== undefined) payload.code = err.code;
  if (err.requiredPlan !== undefined) payload.requiredPlan = err.requiredPlan;
  if (err.provider !== undefined) payload.provider = err.provider;
  if (err.retryAfter !== undefined) payload.retryAfter = err.retryAfter;
  if (err.suggestion !== undefined) payload.suggestion = err.suggestion;
  return payload;
};

const sendErrorDev = (err, req, res) => {
  const payload = attachErrorMetadata({
    status: err.status,
    error: err,
    message: err.message,
    stack: err.stack,
    timestamp: new Date().toISOString()
  }, err);

  // If request has an authenticated user, include a minimal safe summary so clients can update UI
  try {
    if (req && req.user) {
      const safeUser = buildSafeUserSnapshot(req.user);
      payload.user = safeUser;
      payload.data = payload.data || {};
      payload.data.user = safeUser;
    }
  } catch (e) {
    // ignore
  }

  res.status(err.statusCode).json(payload);
};

const sendErrorProd = (err, req, res) => {
  // Operational, trusted error: send message to client
  if (err.isOperational) {
    const payload = attachErrorMetadata({
      status: err.status,
      message: err.message,
      timestamp: new Date().toISOString()
    }, err);

    // Include minimal user summary for operational errors when available (helps client update wallet)
    try {
      if (req && req.user) {
        const safeUser = buildSafeUserSnapshot(req.user);
        payload.user = safeUser;
        payload.data = payload.data || {};
        payload.data.user = safeUser;
      }
    } catch (e) {
      // ignore
    }

    res.status(err.statusCode).json(payload);
  }
  // Programming or other unknown error: don't leak error details
  else {
    console.error('ERROR 💥:', err);
    res.status(500).json({
      status: 'error',
      message: 'Something went wrong!',
      timestamp: new Date().toISOString()
    });
  }
};

const errorHandler = (err, req, res, next) => {
  err.statusCode = err.statusCode || 500;
  err.status = err.status || 'error';

  if (process.env.NODE_ENV === 'development') {
    sendErrorDev(err, req, res);
  } else {
    let error = Object.assign(Object.create(Object.getPrototypeOf(err)), err);
    error.name = err.name;
    error.message = err.message;
    error.code = err.code;
    error.requiredPlan = err.requiredPlan;
    error.provider = err.provider;
    error.statusCode = err.statusCode;
    error.status = err.status;
    error.isOperational = err.isOperational;
    error.retryAfter = err.retryAfter;
    error.suggestion = err.suggestion;

    // Handle specific error types
    if (error.name === 'CastError') error = handleCastErrorDB(error);
    if (error.code === 11000) error = handleDuplicateFieldsDB(error);
    if (error.name === 'ValidationError') error = handleValidationErrorDB(error);
    if (error.name === 'JsonWebTokenError') error = handleJWTError();
    if (error.name === 'TokenExpiredError') error = handleJWTExpiredError();

    sendErrorProd(error, req, res);
  }
};

module.exports = {
  AppError,
  errorHandler,
  buildSafeUserSnapshot
};