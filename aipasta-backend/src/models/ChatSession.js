const mongoose = require('mongoose');

const chatSessionSchema = new mongoose.Schema({
  sessionId: {
    type: String,
    required: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true // Require userId for all authenticated chat sessions
  },
  title: {
    type: String,
    trim: true,
    maxlength: 200
  },
  isActive: {
    type: Boolean,
    default: true
  },
  messageCount: {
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
  },
  models: [{
    id: String,
    name: String,
    provider: String,
    usageCount: {
      type: Number,
      default: 0
    }
  }],
  metadata: {
    userAgent: String,
    ipAddress: String,
    language: String
  },
  settings: {
    temperature: Number,
    maxTokens: Number,
    topP: Number
  },
  lastMessageAt: {
    type: Date,
    default: Date.now
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days
  }
}, {
  timestamps: true
});

// Indexes
chatSessionSchema.index({ userId: 1, createdAt: -1 });
chatSessionSchema.index({ sessionId: 1 });
chatSessionSchema.index({ lastMessageAt: -1 });
chatSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Helper to look up a session owned by user via either sessionId or Mongo _id
chatSessionSchema.statics.findUserSession = async function(identifier, userId) {
  if (!identifier || !userId) return null;
  let session = await this.findOne({ sessionId: identifier, userId });
  if (!session && mongoose.Types.ObjectId.isValid(identifier)) {
    session = await this.findOne({ _id: new mongoose.Types.ObjectId(identifier), userId });
  }
  return session;
};

module.exports = mongoose.model('ChatSession', chatSessionSchema);