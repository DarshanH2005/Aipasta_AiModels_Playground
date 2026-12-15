const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { AppError } = require('./errorHandler');

const authenticateToken = async (req, res, next) => {
  try {
    // 1) Getting token and check if it exists
    let token;
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return next(new AppError('You are not logged in! Please log in to get access.', 401));
    }

    // 2) Verification token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // 3) Check if user still exists
    const currentUser = await User.findById(decoded.id).select('-password');
    if (!currentUser) {
      return next(new AppError('The user belonging to this token does no longer exist.', 401));
    }

    // 4) Check if user is active
    if (!currentUser.isActive) {
      return next(new AppError('Your account has been deactivated. Please contact support.', 401));
    }

    // 5) Check if user changed password after the token was issued
    if (currentUser.changedPasswordAfter(decoded.iat)) {
      return next(new AppError('User recently changed password! Please log in again.', 401));
    }

    // Grant access to protected route
    req.user = currentUser;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return next(new AppError('Invalid token. Please log in again!', 401));
    } else if (error.name === 'TokenExpiredError') {
      return next(new AppError('Your token has expired! Please log in again.', 401));
    }
    return next(error);
  }
};

const optionalAuth = async (req, res, next) => {
  try {
    let token;
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return next(); // Continue without authentication
    }

    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Check if user still exists
    const currentUser = await User.findById(decoded.id).select('-password');
    if (!currentUser || !currentUser.isActive) {
      return next(); // Continue without authentication
    }

    // Check if user changed password after the token was issued
    if (currentUser.changedPasswordAfter(decoded.iat)) {
      return next(); // Continue without authentication
    }

    req.user = currentUser;
    next();
  } catch (error) {
    // If token is invalid, continue without authentication
    next();
  }
};

const restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action', 403));
    }
    next();
  };
};

const requireAdmin = (req, res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required', 401));
  }
  if (req.user.role !== 'admin') {
    return next(new AppError('Admin access required', 403));
  }
  next();
};

const checkApiKeyOrAuth = async (req, res, next) => {
  try {
    // Check for API key first
    const apiKey = req.headers['x-api-key'];
    if (apiKey && typeof apiKey === 'string') {
      const trimmedKey = apiKey.trim();
      const candidateHashes = [
        crypto.createHash('sha256').update(trimmedKey).digest('hex')
      ];
      if (trimmedKey.startsWith('aipasta_')) {
        candidateHashes.push(
          crypto.createHash('sha256').update(trimmedKey.slice('aipasta_'.length)).digest('hex')
        );
      }

      const user = await User.findOne({
        'apiKeys.key': { $in: candidateHashes }
      }).select('-password');

      if (user && user.isActive) {
        const now = new Date();
        const matchedKey = user.apiKeys.find(
          (k) =>
            candidateHashes.includes(k.key) &&
            k.isActive !== false &&
            (!k.expiresAt || new Date(k.expiresAt) > now)
        );

        if (matchedKey) {
          matchedKey.lastUsedAt = now;
          user.save({ validateBeforeSave: false }).catch(() => {});
          req.user = user;
          req.apiKey = matchedKey;
          return next();
        }
      }
    }

    // Fall back to JWT authentication
    return authenticateToken(req, res, next);
  } catch (error) {
    return next(error);
  }
};

const rateLimitByUser = (maxRequests = 100, windowMs = 15 * 60 * 1000) => {
  const userRequests = new Map();

  const sweepExpired = (now = Date.now()) => {
    for (const [key, entry] of userRequests.entries()) {
      if (!entry || now > entry.resetTime) {
        userRequests.delete(key);
      }
    }
  };

  const cleanupIntervalMs = Math.min(Math.max(windowMs, 1000), 5 * 60 * 1000);
  const cleanupTimer = setInterval(() => sweepExpired(), cleanupIntervalMs);
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return (req, res, next) => {
    if (!req.user) {
      return next(); // Skip rate limiting for unauthenticated users
    }

    const userId = req.user._id.toString();
    const now = Date.now();

    if (userRequests.size > 500) {
      sweepExpired(now);
    }

    const userLimit = userRequests.get(userId);
    if (!userLimit || now > userLimit.resetTime) {
      userRequests.set(userId, { count: 1, resetTime: now + windowMs });
      return next();
    }

    if (userLimit.count >= maxRequests) {
      const retrySeconds = Math.max(1, Math.ceil((userLimit.resetTime - now) / 1000));
      return res.status(429).json({
        status: 'fail',
        code: 'RATE_LIMIT',
        error: 'Rate limit exceeded',
        message: `Too many requests. Try again in ${retrySeconds} seconds.`,
        retryAfter: retrySeconds
      });
    }

    userLimit.count++;
    next();
  };
};

module.exports = {
  authenticateToken,
  optionalAuth,
  restrictTo,
  requireAdmin,
  checkApiKeyOrAuth,
  rateLimitByUser
};