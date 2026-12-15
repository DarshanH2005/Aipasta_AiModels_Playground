const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    match: [/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, 'Please enter a valid email']
  },
  password: {
    type: String,
    required: function() { return (this.authProvider || 'local') === 'local'; },
    minlength: 6
  },
  passwordChangedAt: {
    type: Date,
    default: Date.now
  },
  resetPasswordToken: String,
  resetPasswordExpire: Date,
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  avatar: {
    type: String,
    default: null
  },
  bio: {
    type: String,
    trim: true,
    maxlength: 500
  },
  authProvider: {
    type: String,
    enum: ['local', 'google'],
    default: 'local'
  },
  role: {
    type: String,
    enum: ['user', 'premium', 'admin'],
    default: 'user'
  },
  isActive: {
    type: Boolean,
    default: true
  },
  preferences: {
    theme: {
      type: String,
      enum: ['light', 'dark', 'auto'],
      default: 'auto'
    },
    defaultModels: [{
      type: String
    }],
    favoriteModels: [{
      type: String
    }],
    language: {
      type: String,
      default: 'en'
    }
  },
  apiKeys: [{
    key: String,
    name: String,
    permissions: [{ type: String }],
    isActive: { type: Boolean, default: true },
    expiresAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
    lastUsedAt: Date
  }],
  usageLimits: {
    dailyRequests: { type: Number, default: 50 },
    monthlyRequests: { type: Number, default: 1000 },
    monthlyTokens: { type: Number, default: 100000 }
  },
  usage: {
    totalRequests: {
      type: Number,
      default: 0
    },
    totalTokens: {
      type: Number,
      default: 0
    },
    totalCost: {
      type: Number,
      default: 0
    }
  },
  // Token System - Real tokenization instead of "per request"
  tokens: {
    balance: {
      type: Number,
      default: 10000, // 10k free tokens for new users
      min: 0
    },
    freeTokens: {
      type: Number,
      default: 10000, // 10k free tokens for new users
      min: 0
    },
    paidTokens: {
      type: Number,
      default: 0, // Tokens purchased through plans
      min: 0
    },
    totalUsed: {
      type: Number,
      default: 0
    },
    // Transaction log for token activity
    transactions: [{
      id: String,
      type: { type: String }, // deduct|topup|refund
      amount: Number, // tokens
      modelType: String, // free|paid|premium
      description: String,
      metadata: Object,
      timestamp: Date
    }]
  },
  // Current active plan
  currentPlan: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Plan',
    default: null // null = starter free plan
  },
  // Plan history and purchases
  planHistory: [{
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Plan'
    },
    purchasedAt: {
      type: Date,
      default: Date.now
    },
    tokensReceived: Number,
    amountPaid: Number,
    paymentId: String, // Razorpay payment ID
    status: {
      type: String,
      enum: ['pending', 'completed', 'failed', 'refunded', 'captured', 'authorized'],
      default: 'pending'
    }
  }],
  // Legacy fields - keep for migration compatibility
  credits: {
    type: Number,
    default: 5000, // Map to tokens.balance for backwards compatibility
    min: 0
  },
  subscription: {
    plan: {
      type: String,
      enum: ['free', 'pro', 'hybrid', 'paid', 'premium', 'enterprise'],
      default: 'free'
    },
    expiresAt: Date,
    limits: {
      requestsPerDay: {
        type: Number,
        default: 50
      },
      tokensPerMonth: {
        type: Number,
        default: 10000
      }
    }
  },
  stats: {
    messagesGenerated: {
      type: Number,
      default: 0
    },
    tokensUsed: {
      type: Number,
      default: 0
    },
    totalCost: {
      usd: {
        type: Number,
        default: 0
      },
      inr: {
        type: Number,
        default: 0
      }
    },
    lastActive: Date,
    loginCount: {
      type: Number,
      default: 0
    }
  },
  lastLoginAt: Date,
  emailVerifiedAt: Date
}, {
  timestamps: true,
  optimisticConcurrency: true,
  toJSON: {
    transform: function(doc, ret) {
      delete ret.password;
      delete ret.resetPasswordToken;
      delete ret.resetPasswordExpire;
      return ret;
    }
  }
});

// Indexes
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ createdAt: 1 });
userSchema.index({ lastLoginAt: 1 });

// Virtual for full name
userSchema.virtual('isVerified').get(function() {
  return !!this.emailVerifiedAt;
});

// Virtual for total available tokens (for backwards compatibility)
userSchema.virtual('totalTokens').get(function() {
  return this.tokens.balance;
});

const computeTokenDeduction = ({
  freeTokens = 0,
  paidTokens = 0,
  amount = 0,
  modelType = 'free',
  description = null,
  metadata = {}
}) => {
  const amt = Math.max(0, parseInt(amount, 10) || 0);
  let remaining = amt;
  let nextFree = Math.max(0, Number(freeTokens) || 0);
  let nextPaid = Math.max(0, Number(paidTokens) || 0);
  const newTransactions = [];

  const makeTx = (txAmount, txModelType, txDesc) => ({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
    type: 'deduct',
    amount: txAmount,
    modelType: txModelType,
    description: txDesc,
    metadata,
    timestamp: new Date()
  });

  if (modelType === 'paid' || modelType === 'premium' || modelType === 'enterprise') {
    const fromPaid = Math.min(nextPaid, remaining);
    if (fromPaid > 0) {
      nextPaid -= fromPaid;
      remaining -= fromPaid;
      newTransactions.push(makeTx(fromPaid, 'paid', description || `Usage - ${modelType} model`));
    }
    if (remaining > 0) {
      const fromFree = Math.min(nextFree, remaining);
      if (fromFree > 0) {
        nextFree -= fromFree;
        remaining -= fromFree;
        newTransactions.push(makeTx(fromFree, 'free', description || `Usage - ${modelType} model (free cover)`));
      }
    }
  } else {
    const fromFree = Math.min(nextFree, remaining);
    if (fromFree > 0) {
      nextFree -= fromFree;
      remaining -= fromFree;
      newTransactions.push(makeTx(fromFree, 'free', description || 'Usage - free model'));
    }
    if (remaining > 0) {
      const fromPaid = Math.min(nextPaid, remaining);
      if (fromPaid > 0) {
        nextPaid -= fromPaid;
        remaining -= fromPaid;
        newTransactions.push(makeTx(fromPaid, 'paid', description || 'Usage - free model (paid cover)'));
      }
    }
  }

  const deducted = amt - remaining;
  const balance = Math.max(0, nextFree + nextPaid);

  return {
    freeTokens: nextFree,
    paidTokens: nextPaid,
    balance,
    deducted,
    remaining,
    newTransactions
  };
};

userSchema.statics.computeTokenDeduction = computeTokenDeduction;

// Token management methods
userSchema.methods.deductTokens = async function(amount, modelType = 'free', options = {}) {
  const amt = parseInt(amount, 10) || 0;
  if (amt <= 0) {
    return { remaining: 0, deducted: 0, balance: this.tokens?.balance || 0 };
  }

  const maxSaveAttempts = 5;
  const UserModel = typeof this.model === 'function' ? this.model('User') : this.constructor;

  for (let saveAttempt = 0; saveAttempt < maxSaveAttempts; saveAttempt++) {
    if (saveAttempt > 0) {
      const freshData = await UserModel.findById(this._id);
      if (!freshData) {
        throw new Error('User not found during token deduction retry');
      }
      this.tokens = {
        balance: freshData.tokens?.balance || 0,
        freeTokens: freshData.tokens?.freeTokens || 0,
        paidTokens: freshData.tokens?.paidTokens || 0,
        totalUsed: freshData.tokens?.totalUsed || 0,
        transactions: Array.isArray(freshData.tokens?.transactions) ? [...freshData.tokens.transactions] : []
      };
      this.credits = freshData.credits || 0;
      this.usage = freshData.usage ? { ...freshData.usage.toObject ? freshData.usage.toObject() : freshData.usage } : { totalRequests: 0, totalTokens: 0, totalCost: 0 };
      this.stats = freshData.stats ? { ...freshData.stats.toObject ? freshData.stats.toObject() : freshData.stats } : { messagesGenerated: 0, tokensUsed: 0, totalCost: { usd: 0, inr: 0 }, loginCount: 0 };
      this.__v = freshData.__v;
    }

    if (!this.tokens) {
      this.tokens = { balance: 0, freeTokens: 0, paidTokens: 0, totalUsed: 0, transactions: [] };
    }
    if (!this.usage) {
      this.usage = { totalRequests: 0, totalTokens: 0, totalCost: 0 };
    }
    if (!this.stats) {
      this.stats = { messagesGenerated: 0, tokensUsed: 0, totalCost: { usd: 0, inr: 0 }, loginCount: 0 };
    }

    const calc = computeTokenDeduction({
      freeTokens: this.tokens.freeTokens || 0,
      paidTokens: this.tokens.paidTokens || 0,
      amount: amt,
      modelType,
      description: options.description,
      metadata: options.metadata
    });

    const existingTxs = Array.isArray(this.tokens.transactions) ? this.tokens.transactions : [];
    this.tokens.freeTokens = calc.freeTokens;
    this.tokens.paidTokens = calc.paidTokens;
    this.tokens.balance = calc.balance;
    this.tokens.totalUsed = (this.tokens.totalUsed || 0) + calc.deducted;
    this.tokens.transactions = [...calc.newTransactions, ...existingTxs].slice(0, 200);

    // Keep legacy credits synced with tokens.balance
    this.credits = this.tokens.balance;

    // Update usage stats
    this.usage.totalRequests = (this.usage.totalRequests || 0) + 1;
    this.stats.tokensUsed = (this.stats.tokensUsed || 0) + calc.deducted;

    if (typeof this.markModified === 'function') {
      this.markModified('tokens');
    }

    try {
      await this.save();
      return {
        remaining: calc.remaining,
        deducted: calc.deducted,
        balance: this.tokens.balance
      };
    } catch (saveErr) {
      const isVersionConflict =
        saveErr.name === 'VersionError' ||
        saveErr.code === 11000 ||
        (typeof saveErr.message === 'string' && saveErr.message.toLowerCase().includes('version'));

      if (!isVersionConflict || saveAttempt >= maxSaveAttempts - 1) {
        if (isVersionConflict) {
          console.error(`❌ Failed to save user tokens after ${maxSaveAttempts} attempts due to version conflicts`);
          throw new Error(`Database version conflict after ${maxSaveAttempts} attempts`);
        }
        throw saveErr;
      }

      console.warn(`⚠️ Version conflict during token deduction (attempt ${saveAttempt + 1}/${maxSaveAttempts}), retrying with fresh balance...`);
      await new Promise(resolve => setTimeout(resolve, 50 * (saveAttempt + 1)));
    }
  }
};

userSchema.methods.addTokens = async function(amount, planId = null, paymentInfo = null, options = {}) {
  const amt = parseInt(amount, 10) || 0;
  if (amt <= 0) return this.tokens?.balance || 0;

  const isPaid = !!paymentInfo || options.target === 'paid' || ['paid', 'premium', 'enterprise', 'hybrid'].includes(options.modelType);
  const maxSaveAttempts = 5;
  const UserModel = typeof this.model === 'function' ? this.model('User') : this.constructor;

  for (let saveAttempt = 0; saveAttempt < maxSaveAttempts; saveAttempt++) {
    if (saveAttempt > 0) {
      const freshData = await UserModel.findById(this._id);
      if (!freshData) {
        throw new Error('User not found during addTokens retry');
      }
      this.tokens = {
        balance: freshData.tokens?.balance || 0,
        freeTokens: freshData.tokens?.freeTokens || 0,
        paidTokens: freshData.tokens?.paidTokens || 0,
        totalUsed: freshData.tokens?.totalUsed || 0,
        transactions: Array.isArray(freshData.tokens?.transactions) ? [...freshData.tokens.transactions] : []
      };
      this.planHistory = Array.isArray(freshData.planHistory) ? [...freshData.planHistory] : [];
      this.credits = freshData.credits || 0;
      this.__v = freshData.__v;
    }

    if (!this.tokens) {
      this.tokens = { balance: 0, freeTokens: 0, paidTokens: 0, totalUsed: 0, transactions: [] };
    }

    if (isPaid) {
      this.tokens.paidTokens = (this.tokens.paidTokens || 0) + amt;
    } else {
      this.tokens.freeTokens = (this.tokens.freeTokens || 0) + amt;
    }

    // Recompute balance & sync legacy credits
    this.tokens.balance = (this.tokens.freeTokens || 0) + (this.tokens.paidTokens || 0);
    this.credits = this.tokens.balance;

    // Add to plan history if payment info provided (check for duplicates)
    if (paymentInfo) {
      this.planHistory = this.planHistory || [];
      const existingPayment = this.planHistory.find(h => h.paymentId === paymentInfo.paymentId);
      if (!existingPayment) {
        this.planHistory.push({
          planId,
          tokensReceived: amt,
          amountPaid: paymentInfo.amount,
          paymentId: paymentInfo.paymentId,
          status: paymentInfo.status || 'completed'
        });
      }
    }

    // Log transaction
    this.tokens.transactions = this.tokens.transactions || [];
    this.tokens.transactions.unshift({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      type: 'topup',
      amount: amt,
      modelType: isPaid ? 'paid' : 'free',
      description: options.description || (isPaid ? 'Purchased tokens' : 'Free allocation'),
      metadata: paymentInfo || {},
      timestamp: new Date()
    });
    this.tokens.transactions = this.tokens.transactions.slice(0, 200);

    if (typeof this.markModified === 'function') {
      this.markModified('tokens');
    }

    try {
      await this.save();
      return this.tokens.balance;
    } catch (saveErr) {
      const isVersionConflict =
        saveErr.name === 'VersionError' ||
        (typeof saveErr.message === 'string' && saveErr.message.toLowerCase().includes('version'));

      if (!isVersionConflict || saveAttempt >= maxSaveAttempts - 1) {
        throw saveErr;
      }
      await new Promise(resolve => setTimeout(resolve, 50 * (saveAttempt + 1)));
    }
  }

  return this.tokens.balance;
};

userSchema.methods.canUseModel = function(modelType = 'free', resolvedPlan = null) {
  if (this.role === 'admin') {
    return true;
  }

  const normalizedType = String(modelType || 'free').toLowerCase();
  if (normalizedType === 'free') {
    return true;
  }

  if (this.subscription?.expiresAt && new Date(this.subscription.expiresAt) <= new Date()) {
    return false;
  }

  const plan = resolvedPlan || (
    this.currentPlan && typeof this.currentPlan === 'object' && this.currentPlan.modelType
      ? this.currentPlan
      : null
  );

  if (plan) {
    if (
      Array.isArray(plan.limitations?.allowedModelTypes) &&
      plan.limitations.allowedModelTypes.includes(normalizedType)
    ) {
      return true;
    }

    if (plan.modelType === 'enterprise') {
      return true;
    }
    if (plan.modelType === 'premium' && ['free', 'paid', 'premium'].includes(normalizedType)) {
      return true;
    }
    if ((plan.modelType === 'paid' || plan.modelType === 'hybrid') && ['free', 'paid'].includes(normalizedType)) {
      return true;
    }
  }

  if (this.role === 'premium' && ['free', 'paid', 'premium'].includes(normalizedType)) {
    return true;
  }

  if ((this.tokens?.paidTokens || 0) > 0 && ['paid', 'hybrid'].includes(normalizedType)) {
    return true;
  }

  return false;
};

userSchema.methods.canUseModelAsync = async function(modelType = 'free') {
  if (this.role === 'admin' || String(modelType || 'free').toLowerCase() === 'free') {
    return true;
  }

  let resolvedPlan = null;
  if (this.currentPlan) {
    if (typeof this.currentPlan === 'object' && this.currentPlan.modelType) {
      resolvedPlan = this.currentPlan;
    } else {
      const PlanModel = mongoose.model('Plan');
      resolvedPlan = await PlanModel.findById(this.currentPlan).lean();
    }
  }

  return this.canUseModel(modelType, resolvedPlan);
};

userSchema.methods.getTokenCostForModel = function(modelType) {
  // Token costs based on model type
  const costs = {
    'free': 1,     // 1 token per request
    'paid': 10,    // 10 tokens per request  
    'premium': 50  // 50 tokens per request
  };
  
  return costs[modelType] || 1;
};

// Hash password before saving
userSchema.pre('save', async function(next) {
  // Only run if password field is modified
  if (!this.isModified('password')) return next();
  
  // Hash password with cost of 12
  this.password = await bcrypt.hash(this.password, 12);
  
  // Set passwordChangedAt to now (only if this is not a new document)
  if (!this.isNew) {
    this.passwordChangedAt = Date.now() - 1000; // Subtract 1 second to ensure token is created after password change
  }
  
  next();
});

// Generate password reset token
userSchema.methods.createPasswordResetToken = function() {
  const crypto = require('crypto');
  const resetToken = crypto.randomBytes(32).toString('hex');

  this.resetPasswordToken = crypto
    .createHash('sha256')
    .update(resetToken)
    .digest('hex');

  this.resetPasswordExpire = Date.now() + 10 * 60 * 1000; // 10 minutes

  return resetToken;
};

// Method to verify password
userSchema.methods.correctPassword = async function(candidatePassword, userPassword) {
  return await bcrypt.compare(candidatePassword, userPassword);
};

// Instance method to check if password was changed after JWT was issued
userSchema.methods.changedPasswordAfter = function(JWTTimestamp) {
  if (this.passwordChangedAt) {
    const changedTimestamp = parseInt(this.passwordChangedAt.getTime() / 1000, 10);
    return JWTTimestamp < changedTimestamp;
  }
  // False means password was not changed after JWT was issued
  return false;
};

// Instance method to check if user has enough credits (updated to use tokens.balance)
userSchema.methods.hasCredits = function(amount = 1) {
  return this.tokens.balance >= amount;
};

// Instance method to deduct credits (delegates to deductTokens to keep tokens.balance and credits synced)
userSchema.methods.deductCredits = async function(amount = 1) {
  if ((this.tokens?.balance ?? this.credits) < amount) {
    throw new Error('Insufficient credits');
  }
  const result = await this.deductTokens(amount, 'free', { description: 'Credit deduction' });
  return result.balance;
};

module.exports = mongoose.model('User', userSchema);