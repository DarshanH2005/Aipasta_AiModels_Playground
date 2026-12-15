const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const ChatSession = require('../models/ChatSession');
const ChatMessage = require('../models/ChatMessage');
const AIModel = require('../models/AIModel');
const Plan = require('../models/Plan');
const { AppError } = require('../middleware/errorHandler');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const { validateUserUpdate, validatePagination } = require('../middleware/validation');

const router = express.Router();

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ALLOWED_USER_SORT_FIELDS = ['createdAt', 'name', 'email', 'role', 'isActive', 'lastLoginAt', 'credits'];

// @desc    Create initial admin user (no auth required for first setup)
// @route   POST /api/admin/create-initial-admin
// @access  Public (only works when 0 admins exist AND non-production or valid ADMIN_BOOTSTRAP_SECRET header)
const createInitialAdmin = async (req, res, next) => {
  try {
    if (process.env.NODE_ENV === 'production') {
      const expectedSecret = process.env.ADMIN_BOOTSTRAP_SECRET;
      const providedSecret = req.headers['x-admin-bootstrap-secret'];

      if (!expectedSecret || !providedSecret || typeof providedSecret !== 'string') {
        return next(new AppError('Admin bootstrap is disabled in production without a valid bootstrap secret', 403));
      }

      const expectedBuf = Buffer.from(expectedSecret, 'utf8');
      const providedBuf = Buffer.from(providedSecret, 'utf8');
      if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
        return next(new AppError('Invalid admin bootstrap secret', 403));
      }
    }

    // Check if any admin user already exists
    const existingAdmin = await User.findOne({ role: 'admin' });
    if (existingAdmin) {
      return res.status(400).json({
        status: 'error',
        message: 'Admin user already exists. Use regular admin panel to manage users.'
      });
    }

    const { email, password, name } = req.body;

    if (!email || !password || typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({
        status: 'error',
        message: 'Valid email and password (minimum 8 characters) are required'
      });
    }

    const adminUser = new User({
      email,
      password,
      name: name || 'Admin User',
      role: 'admin',
      authProvider: 'local',
      isActive: true,
      credits: 10000,
      tokens: {
        balance: 10000,
        freeTokens: 10000,
        paidTokens: 0,
        totalUsed: 0
      },
      preferences: {
        theme: 'light',
        language: 'en'
      },
      usage: {
        totalRequests: 0,
        totalTokens: 0,
        totalCost: 0
      },
      stats: {
        lastActive: new Date()
      }
    });

    const savedAdmin = await adminUser.save();

    res.status(201).json({
      status: 'success',
      message: 'Initial admin user created successfully',
      data: {
        user: {
          id: savedAdmin._id,
          email: savedAdmin.email,
          name: savedAdmin.name,
          role: savedAdmin.role,
          tokenBalance: savedAdmin.tokens.balance
        }
      }
    });
  } catch (error) {
    next(new AppError(`Error creating admin user: ${error.message}`, 500));
  }
};

// Public route for initial admin creation (before auth & admin middleware)
router.post('/create-initial-admin', createInitialAdmin);

// Apply authentication and admin middleware to all other routes
router.use(authenticateToken);
router.use(requireAdmin);

// @desc    Get admin dashboard stats
// @route   GET /api/admin/stats
// @access  Private (Admin only)
const getAdminStats = async (req, res, next) => {
  try {
    const { period = '30d' } = req.query;

    // Calculate date range
    let startDate = new Date();
    switch (period) {
      case '7d':
        startDate.setDate(startDate.getDate() - 7);
        break;
      case '30d':
        startDate.setDate(startDate.getDate() - 30);
        break;
      case '90d':
        startDate.setDate(startDate.getDate() - 90);
        break;
      case '1y':
        startDate.setFullYear(startDate.getFullYear() - 1);
        break;
      default:
        startDate.setDate(startDate.getDate() - 30);
    }

    // Get comprehensive stats
    const [userStats, sessionStats, messageStats, modelStats, recentActivity] = await Promise.all([
      // User statistics
      User.aggregate([
        {
          $facet: {
            total: [{ $count: 'count' }],
            active: [
              { $match: { 'stats.lastActive': { $gte: startDate } } },
              { $count: 'count' }
            ],
            byRole: [
              { $group: { _id: '$role', count: { $sum: 1 } } }
            ],
            newUsers: [
              { $match: { createdAt: { $gte: startDate } } },
              { $count: 'count' }
            ],
            topUsers: [
              { $sort: { 'stats.tokensUsed': -1 } },
              { $limit: 10 },
              {
                $project: {
                  name: 1,
                  email: 1,
                  role: 1,
                  tokensUsed: '$stats.tokensUsed',
                  messagesGenerated: '$stats.messagesGenerated',
                  totalCost: '$stats.totalCost'
                }
              }
            ]
          }
        }
      ]),

      // Session statistics
      ChatSession.aggregate([
        {
          $facet: {
            total: [{ $count: 'count' }],
            recent: [
              { $match: { createdAt: { $gte: startDate } } },
              { $count: 'count' }
            ],
            avgDuration: [
              {
                $group: {
                  _id: null,
                  avgDuration: {
                    $avg: {
                      $subtract: ['$lastMessageAt', '$createdAt']
                    }
                  }
                }
              }
            ],
            byModel: [
              { $unwind: '$models' },
              { $group: { _id: '$models.id', count: { $sum: '$models.usageCount' } } },
              { $sort: { count: -1 } },
              { $limit: 10 }
            ],
            totalTokensUsed: [
              { $group: { _id: null, total: { $sum: '$totalTokens' } } }
            ],
            totalCost: [
              {
                $group: {
                  _id: null,
                  usd: { $sum: '$totalCost' },
                  inr: { $sum: { $multiply: ['$totalCost', 83] } }
                }
              }
            ]
          }
        }
      ]),

      // Message statistics
      ChatMessage.aggregate([
        {
          $facet: {
            total: [{ $count: 'count' }],
            recent: [
              { $match: { createdAt: { $gte: startDate } } },
              { $count: 'count' }
            ],
            byRole: [
              { $group: { _id: '$role', count: { $sum: 1 } } }
            ],
            avgTokensPerMessage: [
              { $match: { role: 'assistant' } },
              {
                $group: {
                  _id: null,
                  avgTokens: { $avg: '$usage.totalTokens' }
                }
              }
            ],
            dailyActivity: [
              { $match: { createdAt: { $gte: startDate } } },
              {
                $group: {
                  _id: {
                    year: { $year: '$createdAt' },
                    month: { $month: '$createdAt' },
                    day: { $dayOfMonth: '$createdAt' }
                  },
                  messages: { $sum: 1 },
                  tokens: { $sum: '$usage.totalTokens' }
                }
              },
              { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
            ]
          }
        }
      ]),

      // Model statistics
      AIModel.aggregate([
        {
          $facet: {
            total: [{ $count: 'count' }],
            byProvider: [
              { $group: { _id: '$provider', count: { $sum: 1 } } },
              { $sort: { count: -1 } }
            ],
            byCategory: [
              { $group: { _id: '$category', count: { $sum: 1 } } },
              { $sort: { count: -1 } }
            ],
            mostUsed: [
              { $sort: { 'metadata.popularity.usage': -1 } },
              { $limit: 10 },
              {
                $project: {
                  modelId: 1,
                  name: 1,
                  provider: 1,
                  usage: '$metadata.popularity.usage',
                  pricing: 1
                }
              }
            ]
          }
        }
      ]),

      // Recent activity
      ChatMessage.find({ createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } })
        .populate('userId', 'name email')
        .sort({ createdAt: -1 })
        .limit(20)
        .select('userId model role content createdAt usage cost')
    ]);

    // Format the response
    const stats = {
      users: {
        total: userStats[0].total[0]?.count || 0,
        active: userStats[0].active[0]?.count || 0,
        new: userStats[0].newUsers[0]?.count || 0,
        byRole: userStats[0].byRole,
        topUsers: userStats[0].topUsers
      },
      sessions: {
        total: sessionStats[0].total[0]?.count || 0,
        recent: sessionStats[0].recent[0]?.count || 0,
        avgDuration: sessionStats[0].avgDuration[0]?.avgDuration || 0,
        totalTokens: sessionStats[0].totalTokensUsed[0]?.total || 0,
        totalCost: sessionStats[0].totalCost[0] || { usd: 0, inr: 0 },
        byModel: sessionStats[0].byModel
      },
      messages: {
        total: messageStats[0].total[0]?.count || 0,
        recent: messageStats[0].recent[0]?.count || 0,
        avgTokens: messageStats[0].avgTokensPerMessage[0]?.avgTokens || 0,
        byRole: messageStats[0].byRole,
        dailyActivity: messageStats[0].dailyActivity.map(day => ({
          date: `${day._id.year}-${day._id.month.toString().padStart(2, '0')}-${day._id.day.toString().padStart(2, '0')}`,
          messages: day.messages,
          tokens: day.tokens
        }))
      },
      models: {
        total: modelStats[0].total[0]?.count || 0,
        byProvider: modelStats[0].byProvider,
        byCategory: modelStats[0].byCategory,
        mostUsed: modelStats[0].mostUsed
      },
      recentActivity
    };

    res.status(200).json({
      status: 'success',
      data: {
        period,
        stats
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all users with pagination and filtering
// @route   GET /api/admin/users
// @access  Private (Admin only)
const getAllUsers = async (req, res, next) => {
  try {
    const {
      search,
      role,
      status,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 20));

    // Build filter
    const filter = {};

    if (search) {
      const safeRegex = new RegExp(escapeRegExp(search), 'i');
      filter.$or = [
        { name: { $regex: safeRegex } },
        { email: { $regex: safeRegex } }
      ];
    }

    if (role) filter.role = role;
    if (status === 'active') filter.isActive = true;
    if (status === 'inactive') filter.isActive = false;

    // Build sort with field whitelist
    const safeSortField = ALLOWED_USER_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
    const sort = { [safeSortField]: sortOrder === 'asc' ? 1 : -1 };

    const skip = (pageNum - 1) * limitNum;

    const [users, total] = await Promise.all([
      User.find(filter)
        .sort(sort)
        .skip(skip)
        .limit(limitNum)
        .select('-password'),
      User.countDocuments(filter)
    ]);

    const totalPages = Math.ceil(total / limitNum);

    res.status(200).json({
      status: 'success',
      results: users.length,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages
      },
      data: {
        users
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get specific user details
// @route   GET /api/admin/users/:userId
// @access  Private (Admin only)
const getUserDetails = async (req, res, next) => {
  try {
    const { userId } = req.params;

    const user = await User.findById(userId).select('-password').populate('currentPlan');
    if (!user) {
      return next(new AppError('User not found', 404));
    }

    const [sessions, totalSessions, messages, recentActivity] = await Promise.all([
      ChatSession.find({ userId }).sort({ createdAt: -1 }).limit(5),
      ChatSession.countDocuments({ userId }),
      ChatMessage.countDocuments({ userId }),
      ChatMessage.find({ userId })
        .sort({ createdAt: -1 })
        .limit(10)
        .select('model role content createdAt usage cost')
    ]);

    res.status(200).json({
      status: 'success',
      data: {
        user,
        activity: {
          totalSessions,
          totalMessages: messages,
          recentSessions: sessions,
          recentMessages: recentActivity
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update user (admin action)
// @route   PATCH /api/admin/users/:userId
// @access  Private (Admin only)
const updateUser = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { role, isActive, usageLimits, preferences } = req.body;

    const user = await User.findById(userId);
    if (!user) {
      return next(new AppError('User not found', 404));
    }

    // Prevent admin from demoting themselves
    if (userId === req.user._id.toString() && role && role !== 'admin') {
      return next(new AppError('Cannot change your own admin role', 400));
    }

    // Update allowed fields
    if (role !== undefined) user.role = role;
    if (isActive !== undefined) user.isActive = isActive;
    if (usageLimits) {
      if (usageLimits.dailyRequests !== undefined) {
        user.usageLimits.dailyRequests = usageLimits.dailyRequests;
      }
      if (usageLimits.monthlyRequests !== undefined) {
        user.usageLimits.monthlyRequests = usageLimits.monthlyRequests;
      }
      if (usageLimits.monthlyTokens !== undefined) {
        user.usageLimits.monthlyTokens = usageLimits.monthlyTokens;
      }
    }

    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'User updated successfully',
      data: {
        user
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete user (admin action)
// @route   DELETE /api/admin/users/:userId
// @access  Private (Admin only)
const deleteUser = async (req, res, next) => {
  try {
    const { userId } = req.params;

    if (userId === req.user._id.toString()) {
      return next(new AppError('Cannot delete your own account', 400));
    }

    const user = await User.findById(userId);
    if (!user) {
      return next(new AppError('User not found', 404));
    }

    // Delete all user data
    await Promise.all([
      ChatMessage.deleteMany({ userId }),
      ChatSession.deleteMany({ userId }),
      User.findByIdAndDelete(userId)
    ]);

    res.status(200).json({
      status: 'success',
      message: 'User deleted successfully'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get system health and performance metrics
// @route   GET /api/admin/system
// @access  Private (Admin only)
const getSystemMetrics = async (req, res, next) => {
  try {
    const metrics = {
      timestamp: new Date(),
      server: {
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        cpuUsage: process.cpuUsage(),
        nodeVersion: process.version,
        platform: process.platform
      },
      database: {
        // Basic connection status
        isConnected: mongoose.connection.readyState === 1,
        collections: {
          users: await User.estimatedDocumentCount(),
          sessions: await ChatSession.estimatedDocumentCount(),
          messages: await ChatMessage.estimatedDocumentCount(),
          models: await AIModel.estimatedDocumentCount()
        }
      }
    };

    res.status(200).json({
      status: 'success',
      data: {
        metrics
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Manage AI models (admin actions)
// @route   PATCH /api/admin/models/:modelId(*)
// @access  Private (Admin only)
const updateModel = async (req, res, next) => {
  try {
    const modelId = decodeURIComponent(req.params.modelId || '');
    const { isAvailable, status, pricing } = req.body;

    const model = await AIModel.findOne({ modelId });
    if (!model) {
      return next(new AppError('Model not found', 404));
    }

    if (isAvailable !== undefined) model.isAvailable = isAvailable;
    if (status !== undefined) model.status = status;
    if (pricing) {
      if (pricing.input !== undefined) model.pricing.input = pricing.input;
      if (pricing.output !== undefined) model.pricing.output = pricing.output;
    }

    await model.save();

    res.status(200).json({
      status: 'success',
      message: 'Model updated successfully',
      data: {
        model
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Add tokens to user (admin action)
// @route   POST /api/admin/users/:userId/tokens
// @access  Private (Admin only)
const addTokensToUser = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { amount, reason = 'Admin token addition', tokenType = 'free' } = req.body;

    // Validate amount
    if (!amount || amount <= 0) {
      return next(new AppError('Amount must be a positive number', 400));
    }

    // Validate tokenType
    if (!['free', 'paid'].includes(tokenType)) {
      return next(new AppError('Token type must be either "free" or "paid"', 400));
    }

    const user = await User.findById(userId);
    if (!user) {
      return next(new AppError('User not found', 404));
    }

    // Initialize tokens object if it doesn't exist
    if (!user.tokens) {
      user.tokens = {
        balance: user.credits || 0,
        freeTokens: user.credits || 0,
        paidTokens: 0,
        totalUsed: 0,
        transactions: []
      };
    }

    // Store old values for response
    const oldBalance = user.tokens.balance || 0;
    const oldFreeTokens = user.tokens.freeTokens || 0;
    const oldPaidTokens = user.tokens.paidTokens || 0;

    // Add tokens based on type
    if (tokenType === 'free') {
      user.tokens.freeTokens = oldFreeTokens + amount;
    } else if (tokenType === 'paid') {
      user.tokens.paidTokens = oldPaidTokens + amount;
    }

    // Update total balance
    user.tokens.balance = user.tokens.freeTokens + user.tokens.paidTokens;
    
    // Update totalEarned if it exists
    if (user.tokens.totalEarned !== undefined) {
      user.tokens.totalEarned = (user.tokens.totalEarned || 0) + amount;
    }

    // Add transaction record
    user.tokens.transactions = user.tokens.transactions || [];
    user.tokens.transactions.unshift({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      type: `admin_credit_${tokenType}`,
      amount: amount,
      modelType: tokenType,
      description: `${reason} (${tokenType} tokens)`,
      timestamp: new Date(),
      metadata: {
        tokenType: tokenType,
        adminId: req.user._id,
        balanceAfter: user.tokens.balance,
        freeTokensAfter: user.tokens.freeTokens,
        paidTokensAfter: user.tokens.paidTokens
      }
    });
    user.tokens.transactions = user.tokens.transactions.slice(0, 200);

    // Update legacy credits field for backward compatibility
    user.credits = user.tokens.balance;

    await user.save();

    res.status(200).json({
      status: 'success',
      message: `Successfully added ${amount} ${tokenType} tokens to ${user.name}`,
      data: {
        user: {
          _id: user._id,
          name: user.name,
          email: user.email,
          previousBalance: oldBalance,
          newBalance: user.tokens.balance,
          credits: user.credits,
          tokensAdded: amount,
          tokenType: tokenType,
          tokens: {
            balance: user.tokens.balance,
            freeTokens: user.tokens.freeTokens,
            paidTokens: user.tokens.paidTokens
          }
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all plans (admin action)
// @route   GET /api/admin/plans
// @access  Private (Admin only)
const getPlans = async (req, res, next) => {
  try {
    const plans = await Plan.find({ isActive: true }).sort({ sortOrder: 1, priceINR: 1 });

    res.status(200).json({
      status: 'success',
      message: 'Plans retrieved successfully',
      data: {
        plans: plans,
        count: plans.length
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Change user's plan (admin action)
// @route   POST /api/admin/users/:userId/plan
// @access  Private (Admin only)
const changeUserPlan = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { planId } = req.body;

    const user = await User.findById(userId);
    if (!user) {
      return next(new AppError('User not found', 404));
    }

    let plan = null;
    if (planId) {
      plan = await Plan.findById(planId);
      if (!plan) {
        return next(new AppError('Plan not found', 404));
      }
    }

    user.currentPlan = planId || null;

    if (planId && plan) {
      user.planHistory.push({
        planId: planId,
        purchasedAt: new Date(),
        tokensReceived: plan.tokens,
        amountPaid: 0,
        paymentId: `admin_change_${Date.now()}`,
        status: 'completed'
      });

      if (plan.tokens > 0) {
        if (!user.tokens) {
          user.tokens = {
            balance: 0,
            freeTokens: 0,
            paidTokens: 0,
            totalUsed: 0,
            transactions: []
          };
        }

        const isPaidTier = plan.modelType !== 'free';
        if (isPaidTier) {
          user.tokens.paidTokens = (user.tokens.paidTokens || 0) + plan.tokens;
        } else {
          user.tokens.freeTokens = (user.tokens.freeTokens || 0) + plan.tokens;
        }

        user.tokens.balance = (user.tokens.freeTokens || 0) + (user.tokens.paidTokens || 0);
        user.credits = user.tokens.balance;

        user.tokens.transactions = user.tokens.transactions || [];
        user.tokens.transactions.unshift({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
          type: 'admin_plan_change',
          amount: plan.tokens,
          modelType: isPaidTier ? 'paid' : 'free',
          description: `Plan changed to ${plan.displayName} by admin`,
          timestamp: new Date(),
          metadata: {
            adminId: req.user._id,
            planId: planId,
            planName: plan.displayName,
            balanceAfter: user.tokens.balance
          }
        });
        user.tokens.transactions = user.tokens.transactions.slice(0, 200);
      }
    } else {
      user.credits = user.tokens?.balance ?? user.credits;
    }

    await user.save();

    const planName = plan ? plan.displayName : 'Free';

    res.status(200).json({
      status: 'success',
      message: `Successfully changed ${user.name}'s plan to ${planName}`,
      data: {
        user: {
          _id: user._id,
          name: user.name,
          email: user.email,
          currentPlan: user.currentPlan,
          planName: planName,
          credits: user.credits,
          tokens: {
            balance: user.tokens?.balance ?? 0,
            freeTokens: user.tokens?.freeTokens ?? 0,
            paidTokens: user.tokens?.paidTokens ?? 0
          }
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

// Routes
router.get('/stats', getAdminStats);
router.get('/users', validatePagination, getAllUsers);
router.get('/users/:userId', getUserDetails);
router.patch('/users/:userId', validateUserUpdate, updateUser);
router.post('/users/:userId/tokens', addTokensToUser);
router.post('/users/:userId/plan', changeUserPlan);
router.delete('/users/:userId', deleteUser);
router.get('/system', getSystemMetrics);
router.patch('/models/:modelId(*)', updateModel);
router.get('/plans', getPlans);

router.helpers = {
  escapeRegExp,
  ALLOWED_USER_SORT_FIELDS
};

module.exports = router;