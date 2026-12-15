const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const morgan = require('morgan');
require('dotenv').config();

// Import routes
const authRoutes = require('./routes/auth');
const modelsRoutes = require('./routes/models');
const chatRoutes = require('./routes/chat');
const userRoutes = require('./routes/user');
const adminRoutes = require('./routes/admin');
const planRoutes = require('./routes/plans');
const webhookRoutes = require('./routes/webhooks');

// Import middleware
const { errorHandler } = require('./middleware/errorHandler');
const { authenticateToken, optionalAuth } = require('./middleware/auth');

// Create Express app
const app = express();

// Trust proxy for Render deployment
app.set('trust proxy', 1); // Limit to 1 proxy hop

// ... other code ...

// Temporary IP check endpoint for MongoDB whitelist (DISABLED FOR SECURITY)
// app.get('/api/check-ip', async (req, res) => {
//   try {
//     const fetch = require('node-fetch');
//     const response = await fetch('https://api.ipify.org?format=json');
//     const data = await response.json();
//     console.log('🌐 Render Server IP:', data.ip);
//     res.json({
//       message: 'Add this IP to MongoDB Atlas whitelist',
//       serverIP: data.ip,
//       instructions: 'Go to MongoDB Atlas → Security → Network Access → Add IP Address'
//     });
//   } catch (error) {
//     console.error('❌ Error getting IP:', error);
//     res.json({
//       message: 'Could not fetch IP',
//       error: error.message,
//       fallback: 'Use 0.0.0.0/0 to allow all IPs temporarily'
//     });
//   }
// });

// Security middleware
const cspSources = process.env.HELMET_CSP_SOURCES 
  ? process.env.HELMET_CSP_SOURCES.split(' ')
  : ['https://checkout.razorpay.com', 'https://api.razorpay.com'];

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      // Allow Google Identity scripts and Razorpay
      scriptSrc: ["'self'", 'https://accounts.google.com', "'unsafe-eval'", ...cspSources],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: [
        "'self'", 
        "https://api.openai.com", 
        "https://api-inference.huggingface.co",
        "https://router.huggingface.co",
        "https://openrouter.ai",
        "https://*.razorpay.com",
        ...cspSources
      ],
      // Allow Google Identity iframe resources and Razorpay
      frameSrc: ["'self'", 'https://accounts.google.com', 'https://*.razorpay.com', ...cspSources],
      childSrc: ["'self'", 'https://accounts.google.com', 'https://*.razorpay.com']
    }
  },
  crossOriginEmbedderPolicy: false,
  // Disable permissions that cause issues
  permissionsPolicy: {
    vibrate: ["'none'"],
    geolocation: ["'none'"],
    camera: ["'none'"],
    microphone: ["'none'"]
  }
}));

// CORS configuration
const parseAllowedOrigins = () => {
  const origins = new Set();
  const addOrigins = (raw) => {
    if (!raw || typeof raw !== 'string') return;
    raw.split(',').forEach((item) => {
      const normalized = item.trim().replace(/\/+$/, '');
      if (normalized) origins.add(normalized);
    });
  };

  addOrigins(process.env.FRONTEND_URL);
  addOrigins(process.env.ALLOWED_ORIGINS);

  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://localhost:3001');
    origins.add('http://127.0.0.1:3000');
    origins.add('http://127.0.0.1:3001');
  }

  return origins;
};

const allowedOrigins = parseAllowedOrigins();
const isLocalhostOrigin = (origin) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }
    const normalizedOrigin = origin.trim().replace(/\/+$/, '');
    if (
      allowedOrigins.has(normalizedOrigin) ||
      (process.env.NODE_ENV !== 'production' && isLocalhostOrigin(normalizedOrigin))
    ) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type', 
    'Authorization', 
    'X-Requested-With', 
    'x-api-key',
    'x-admin-bootstrap-secret',
    'x-fingerprint-id',
    'x-rtb-fingerprint-id',
    'x-client-info',
    'Accept',
    'Origin',
    'Cache-Control',
    'Pragma'
  ],
  exposedHeaders: [
    'x-fingerprint-id',
    'x-rtb-fingerprint-id',
    'x-client-info'
  ]
};

app.use(cors(corsOptions));
app.use(compression({
  filter: (req, res) => {
    const contentType = res.getHeader('Content-Type');
    if (
      req.path.endsWith('/stream') ||
      (typeof contentType === 'string' && contentType.includes('text/event-stream'))
    ) {
      return false;
    }
    return compression.filter(req, res);
  }
}));

// Rate limiting
const rateLimitWindowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000;
const rateLimitMaxRequests = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS, 10) || (process.env.NODE_ENV === 'production' ? 100 : 1000);
const authRateLimitMaxRequests = parseInt(process.env.AUTH_RATE_LIMIT_MAX_REQUESTS, 10) || (process.env.NODE_ENV === 'production' ? 10 : 100);

const limiter = rateLimit({
  windowMs: rateLimitWindowMs,
  max: rateLimitMaxRequests,
  message: {
    status: 'fail',
    code: 'RATE_LIMIT',
    error: 'Too many requests from this IP, please try again later.',
    retryAfter: `${Math.ceil(rateLimitWindowMs / 60000)} minutes`
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip
});

app.use(limiter);

// More strict rate limiting for auth routes
const authLimiter = rateLimit({
  windowMs: rateLimitWindowMs,
  max: authRateLimitMaxRequests,
  message: {
    status: 'fail',
    code: 'RATE_LIMIT',
    error: 'Too many authentication attempts, please try again later.',
    retryAfter: `${Math.ceil(rateLimitWindowMs / 60000)} minutes`
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip
});

// Body parsing middleware
app.use(express.json({ 
  limit: '10mb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Logging
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

// Health check endpoint
app.get('/health', (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;
  res.status(isDbConnected ? 200 : 503).json({
    status: isDbConnected ? 'OK' : 'DEGRADED',
    db: isDbConnected ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    version: process.env.npm_package_version || '1.0.0'
  });
});

// Temporary IP check endpoint for MongoDB whitelist (DISABLED FOR SECURITY)
// app.get('/api/check-ip', async (req, res) => {
//   try {
//     const fetch = require('node-fetch');
//     const response = await fetch('https://api.ipify.org?format=json');
//     const data = await response.json();
//     console.log('🌐 Render Server IP:', data.ip);
//     res.json({
//       message: 'Add this IP to MongoDB Atlas whitelist',
//       serverIP: data.ip,
//       instructions: 'Go to MongoDB Atlas → Security → Network Access → Add IP Address'
//     });
//   } catch (error) {
//     console.error('❌ Error getting IP:', error);
//     res.json({
//       message: 'Could not fetch IP',
//       error: error.message,
//       fallback: 'Use 0.0.0.0/0 to allow all IPs temporarily'
//     });
//   }
// });

// API Routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/models', optionalAuth, modelsRoutes);
app.use('/api/chat', authenticateToken, chatRoutes);
app.use('/api/user', authenticateToken, userRoutes);
app.use('/api/admin', adminRoutes); // Auth enforced per-route inside adminRoutes (allows safe bootstrap when 0 admins)
app.use('/api/plans', planRoutes); // Plans route (some endpoints require auth, handled in route)
app.use('/api/webhooks', webhookRoutes); // Webhook routes for payment providers

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'AI Pasta Backend',
    version: process.env.npm_package_version || '1.0.0',
    description: 'Backend API for AI Pasta - Multi-provider AI model playground',
    endpoints: {
      health: '/health',
      auth: '/api/auth',
      models: '/api/models',
      chat: '/api/chat',
      user: '/api/user',
      admin: '/api/admin',
      plans: '/api/plans',
      webhooks: '/api/webhooks'
    }
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    error: 'Not Found',
    message: `Route ${req.originalUrl} not found`,
    availableEndpoints: ['/health', '/api/auth', '/api/models', '/api/chat', '/api/user', '/api/admin', '/api/plans', '/api/webhooks']
  });
});

// Error handling middleware (must be last)
app.use(errorHandler);

// Database connection
const connectDB = async () => {
  try {
    const mongoOptions = {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000
    };

    // Optional: enable insecure TLS for debugging only. Set MONGODB_TLS_INSECURE=true
    // to allow connecting when there's TLS interception or invalid certs. Do NOT
    // enable in production.
    if (process.env.MONGODB_TLS_INSECURE === 'true' && process.env.NODE_ENV !== 'production') {
      mongoOptions.tls = true;
      mongoOptions.tlsAllowInvalidCertificates = true;
      mongoOptions.tlsAllowInvalidHostnames = true;
      console.warn('⚠️  MONGODB_TLS_INSECURE enabled - accepting invalid TLS certificates (development only)');
    }

    await mongoose.connect(process.env.MONGODB_URI, mongoOptions);
    
    console.log('✅ MongoDB connected successfully');
    
    // Log database info
    const dbName = mongoose.connection.db.databaseName;
    console.log(`📦 Connected to database: ${dbName}`);
    
  } catch (error) {
    console.error('❌ MongoDB connection error:', error);
    process.exit(1);
  }
};

// Graceful shutdown
const gracefulShutdown = async () => {
  console.log('\n🔄 Received shutdown signal, closing server gracefully...');
  
  try {
    await mongoose.connection.close();
    console.log('📦 MongoDB connection closed');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error during shutdown:', error);
    process.exit(1);
  }
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

// Start server
const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();
    
    const server = app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`📡 API Base URL: http://localhost:${PORT}`);
      console.log('\n📋 Available endpoints:');
      console.log(`   GET  /health - Health check`);
      console.log(`   POST /api/auth/register - User registration`);
      console.log(`   POST /api/auth/login - User login`);
      console.log(`   GET  /api/models - List available models`);
      console.log(`   POST /api/chat - Send chat message`);
      console.log(`   GET  /api/user/profile - Get user profile`);
      console.log(`   GET  /api/admin/stats - Admin statistics`);
    });

    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        console.error(`❌ Port ${PORT} is already in use`);
      } else {
        console.error('❌ Server error:', error);
      }
      process.exit(1);
    });

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
};

// Only start server if this file is run directly
if (require.main === module) {
  startServer();
}

module.exports = app;