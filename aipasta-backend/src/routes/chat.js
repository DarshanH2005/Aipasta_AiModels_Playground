const express = require('express');
const mongoose = require('mongoose');
const ChatSession = require('../models/ChatSession');
const ChatMessage = require('../models/ChatMessage');
const AIModel = require('../models/AIModel');
const User = require('../models/User');
const { AppError, buildSafeUserSnapshot } = require('../middleware/errorHandler');
const { validateChatMessage, validateChatThread, validatePagination } = require('../middleware/validation');
const { rateLimitByUser } = require('../middleware/auth');
const OpenRouterService = require('../services/openRouterService');
const HuggingFaceService = require('../services/huggingFaceService');

const router = express.Router();

const openRouterService = new OpenRouterService(process.env.OPENROUTER_API_KEY);
const huggingFaceService = new HuggingFaceService(process.env.HUGGINGFACE_API_KEY);

const FREE_MODEL_FALLBACKS = [
  'openrouter/free',
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-lightning:free',
  'z-ai/glm-5.3:free'
];

const chatRateLimit = rateLimitByUser(50, 15 * 60 * 1000);

// Per-(userId, sessionId, modelId) in-flight lock so multi-model requests run in parallel
const chatLocks = new Map();
const LOCK_TTL_MS = 15000;

// Short-lived turn deduplication for parallel multi-model requests sharing one user prompt
const turnDedupMap = new Map();

const buildLockKey = (userId, sessionId, modelId) =>
  `${userId}:${sessionId || 'new'}:${modelId}`;

const acquireChatLock = (userId, sessionId, modelId) => {
  const key = buildLockKey(userId, sessionId, modelId);
  const now = Date.now();

  if (chatLocks.size > 500) {
    for (const [entryKey, entry] of chatLocks.entries()) {
      if (!entry || now - entry.timestamp > LOCK_TTL_MS) {
        chatLocks.delete(entryKey);
      }
    }
  }

  const existing = chatLocks.get(key);
  if (existing && now - existing.timestamp < LOCK_TTL_MS) {
    return false;
  }

  chatLocks.set(key, { timestamp: now });
  return true;
};

const releaseChatLock = (userId, sessionId, modelId) => {
  const key = buildLockKey(userId, sessionId, modelId);
  chatLocks.delete(key);
};

const formatSseEvent = (eventName, data) =>
  `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;

const writeSseEvent = (res, eventName, data) => {
  if (!res || res.writableEnded || res.destroyed) return;
  res.write(formatSseEvent(eventName, data));
  if (typeof res.flush === 'function') {
    res.flush();
  }
};

const normalizeAttachments = (attachments) => {
  if (!Array.isArray(attachments)) return [];
  return attachments
    .filter((att) => att && typeof att === 'object')
    .map((att) => {
      const url = att.url || (att.data && att.mimeType ? `data:${att.mimeType};base64,${att.data}` : att.data) || '';
      const inferredType = att.type || (att.mimeType && att.mimeType.startsWith('image/') ? 'image' : 'document');
      return {
        type: ['image', 'audio', 'document', 'video'].includes(inferredType) ? inferredType : 'document',
        filename: att.filename || att.name || undefined,
        originalName: att.originalName || att.name || undefined,
        size: typeof att.size === 'number' ? att.size : undefined,
        mimeType: att.mimeType || att.contentType || undefined,
        url: typeof url === 'string' ? url : undefined,
        metadata: att.metadata
      };
    });
};

const buildMessageContent = (textContent, attachments = [], provider = 'OpenRouter') => {
  const safeText = typeof textContent === 'string' ? textContent : String(textContent || '');
  const imageAttachments = (Array.isArray(attachments) ? attachments : []).filter(
    (att) =>
      att &&
      (att.type === 'image' || (att.mimeType && att.mimeType.startsWith('image/'))) &&
      att.url
  );

  if (imageAttachments.length === 0 || provider !== 'OpenRouter') {
    return safeText;
  }

  const parts = [{ type: 'text', text: safeText }];
  for (const att of imageAttachments) {
    parts.push({
      type: 'image_url',
      image_url: { url: att.url }
    });
  }
  return parts;
};

const calculateMessageCost = (promptTokens = 0, completionTokens = 0, model = null) => {
  const USD_TO_INR = 83;
  let inputRate = Number(model?.pricing?.input);
  let outputRate = Number(model?.pricing?.output);

  if (!model || !model.pricing || !Number.isFinite(inputRate) || !Number.isFinite(outputRate)) {
    // Default estimate: $0.001 per 1k input tokens, $0.002 per 1k output tokens
    inputRate = 0.000001;
    outputRate = 0.000002;
  } else {
    // Safety guard if a legacy model stored pricing per 1K tokens (> 0.01/tok)
    if (inputRate > 0.01) inputRate = inputRate / 1000;
    if (outputRate > 0.01) outputRate = outputRate / 1000;
  }

  const safePrompt = Math.max(0, Number(promptTokens) || 0);
  const safeCompletion = Math.max(0, Number(completionTokens) || 0);
  const inputCost = safePrompt * inputRate;
  const outputCost = safeCompletion * outputRate;
  const totalCost = inputCost + outputCost;

  return {
    inputCost,
    outputCost,
    imageCost: 0,
    totalCost,
    currency: 'USD',
    usd: totalCost,
    inr: totalCost * USD_TO_INR
  };
};

const resolveModelAndType = async (modelId) => {
  let model = null;
  try {
    model = await AIModel.findOne({ modelId });
  } catch (error) {
    console.warn(`Model DB lookup failed for ${modelId}:`, error.message);
  }

  if (model && !model.isAvailable) {
    const unavailErr = new AppError('Model is currently unavailable', 503);
    unavailErr.code = 'PROVIDER_ERROR';
    unavailErr.provider = model.provider || 'OpenRouter';
    throw unavailErr;
  }

  const resolvedOpenRouterModel = !model
    ? (openRouterService.getCachedModel(modelId) || await openRouterService.resolveModel(modelId))
    : null;
  const effectiveModel = model || resolvedOpenRouterModel;

  let modelType = 'free';
  if (effectiveModel && effectiveModel.pricing) {
    const inputP = Number(effectiveModel.pricing.input);
    const outputP = Number(effectiveModel.pricing.output);
    const imageP = Number(effectiveModel.pricing.image) || 0;
    if (Number.isFinite(inputP) && Number.isFinite(outputP)) {
      modelType = (inputP === 0 && outputP === 0 && imageP === 0) ? 'free' : 'paid';
    } else {
      modelType = 'paid';
    }
  } else {
    const lowerId = String(modelId || '').toLowerCase();
    const isKnownFree =
      lowerId === 'openrouter/free' ||
      lowerId.endsWith(':free') ||
      lowerId.endsWith('/free');
    modelType = isKnownFree ? 'free' : 'paid';
  }

  const provider = effectiveModel?.provider || 'OpenRouter';

  return { dbModel: model, effectiveModel, modelType, provider };
};

const resolveOrCreateSessionAndUserMessage = async ({
  userId,
  sessionId,
  message,
  modelId,
  effectiveModel,
  normalizedAttachments,
  req
}) => {
  const normalizedMsg = message.trim();
  const isLocalSession = typeof sessionId === 'string' && sessionId.startsWith('local_session_');
  const dedupKey = `${userId}:${sessionId || 'new'}:${normalizedMsg}`;

  const existingTurn = turnDedupMap.get(dedupKey);
  if (existingTurn && Date.now() - existingTurn.timestamp < 5000) {
    const shared = await existingTurn.promise;
    return {
      session: shared.session,
      userMessage: shared.userMessage,
      isTurnCreator: false
    };
  }

  const turnPromise = (async () => {
    let session = null;
    if (sessionId && !isLocalSession) {
      session = await ChatSession.findUserSession(sessionId, userId);
      if (!session) {
        throw new AppError('Chat session not found', 404);
      }
    } else {
      const newSessionId = `chat_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
      session = await ChatSession.create({
        sessionId: newSessionId,
        userId,
        title: normalizedMsg.substring(0, 50) + (normalizedMsg.length > 50 ? '...' : ''),
        models: [
          {
            id: modelId,
            name: effectiveModel?.name || modelId.split('/').pop() || modelId,
            provider: effectiveModel?.provider || 'OpenRouter',
            usageCount: 0
          }
        ]
      });
    }

    const userMessageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
    const userMessage = await ChatMessage.create({
      sessionId: session.sessionId,
      userId,
      messageId: userMessageId,
      role: 'user',
      content: message,
      attachments: normalizedAttachments,
      model: {
        id: modelId,
        name: effectiveModel?.name || modelId.split('/').pop() || modelId,
        provider: effectiveModel?.provider || 'OpenRouter'
      },
      metadata: {
        userAgent: req.headers['user-agent'],
        ipAddress: req.ip
      }
    });

    return { session, userMessage };
  })();

  turnDedupMap.set(dedupKey, { promise: turnPromise, timestamp: Date.now() });

  try {
    const created = await turnPromise;
    const cleanupTimer = setTimeout(() => {
      const current = turnDedupMap.get(dedupKey);
      if (current && current.promise === turnPromise) {
        turnDedupMap.delete(dedupKey);
      }
    }, 2000);
    cleanupTimer.unref?.();

    return {
      session: created.session,
      userMessage: created.userMessage,
      isTurnCreator: true
    };
  } catch (err) {
    turnDedupMap.delete(dedupKey);
    throw err;
  }
};

const prepareConversationMessages = async ({ session, userMessage, message, normalizedAttachments, provider }) => {
  const conversationHistory = await ChatMessage.find({
    sessionId: session.sessionId,
    _id: { $ne: userMessage._id }
  })
    .sort({ createdAt: 1 })
    .limit(19);

  const messages = conversationHistory.map((msg) => ({
    role: msg.role,
    content: buildMessageContent(msg.content, msg.attachments, provider)
  }));

  messages.push({
    role: 'user',
    content: buildMessageContent(message, normalizedAttachments, provider)
  });

  return messages;
};

const isRetryableProviderError = (modelError) => {
  const msg = String(modelError?.message || '');
  const status = modelError?.statusCode;
  return (
    status === 429 ||
    status === 502 ||
    status === 503 ||
    msg.includes('rate-limited') ||
    msg.includes('Too Many Requests') ||
    msg.includes('429') ||
    msg.includes('Provider returned error') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('upstream') ||
    msg.includes('not a valid model ID')
  );
};

const classifyProviderError = (error, provider) => {
  const providerName = provider || 'AI provider';
  const msg = error?.message || String(error);

  if (
    error?.statusCode === 429 ||
    msg.includes('rate-limited') ||
    msg.includes('Too Many Requests') ||
    msg.includes('429')
  ) {
    const providerErr = new AppError(
      'The selected AI model is experiencing high demand. Please try again shortly or select a different model.',
      429
    );
    providerErr.code = 'RATE_LIMIT';
    providerErr.provider = providerName;
    providerErr.retryAfter = 30;
    providerErr.suggestion = 'Try refreshing or selecting a different AI model';
    return providerErr;
  }

  const statusCode = error?.statusCode && error.statusCode >= 400 && error.statusCode < 600
    ? error.statusCode
    : 503;
  const providerErr = new AppError(`AI provider (${providerName}) error: ${msg}`, statusCode);
  providerErr.code = 'PROVIDER_ERROR';
  providerErr.provider = providerName;
  return providerErr;
};

const finalizeTokenUsageAndPersist = async ({
  userId,
  req,
  session,
  isTurnCreator,
  dbModel,
  effectiveModel,
  finalModelId,
  provider,
  modelType,
  message,
  aiResponse,
  reportedUsage,
  cost,
  options,
  startTime
}) => {
  const promptLen = message ? message.length : 0;
  const completionLen = aiResponse ? aiResponse.length : 0;
  const estimatedTokens = Math.ceil((promptLen + completionLen) / 4);
  const reportedTotal = reportedUsage?.totalTokens || 0;
  const finalTokens = Math.max(reportedTotal, estimatedTokens, 1);

  const usage = {
    promptTokens: reportedUsage?.promptTokens || Math.ceil(promptLen / 4),
    completionTokens: reportedUsage?.completionTokens || Math.ceil(completionLen / 4),
    totalTokens: finalTokens
  };

  let currentUser = await User.findById(userId).populate('currentPlan');
  let deductedAmount = 0;

  if (currentUser && (currentUser.tokens?.balance || 0) > 0) {
    const toDeduct = Math.min(currentUser.tokens.balance, finalTokens);
    try {
      const deductRes = await currentUser.deductTokens(toDeduct, modelType, {
        description: `Chat with ${finalModelId}`,
        metadata: { modelId: finalModelId, sessionId: session.sessionId }
      });
      deductedAmount = deductRes.deducted || toDeduct;
    } catch (deductErr) {
      console.error('Token deduction error:', deductErr.message);
    }
  }

  const aiMessageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  const resolvedUsedModel = effectiveModel?.modelId === finalModelId
    ? effectiveModel
    : (openRouterService.getCachedModel(finalModelId) || effectiveModel);
  const modelName = resolvedUsedModel?.name || finalModelId.split('/').pop() || finalModelId;

  const aiMessage = await ChatMessage.create({
    sessionId: session.sessionId,
    userId,
    messageId: aiMessageId,
    role: 'assistant',
    content: aiResponse,
    model: {
      id: finalModelId,
      name: modelName,
      provider
    },
    usage: {
      inputTokens: usage.promptTokens,
      outputTokens: usage.completionTokens,
      totalTokens: usage.totalTokens
    },
    cost: {
      inputCost: cost.inputCost,
      outputCost: cost.outputCost,
      imageCost: cost.imageCost || 0,
      totalCost: cost.totalCost,
      currency: 'USD'
    },
    tokensDeducted: deductedAmount,
    modelType,
    responseTime: Date.now() - startTime,
    status: 'completed',
    metadata: {
      temperature: options.temperature ?? 0.7,
      maxTokens: options.max_tokens ?? 1000,
      topP: options.top_p ?? 0.9,
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip
    }
  });

  const messageIncrement = isTurnCreator ? 2 : 1;
  const nextExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  const modelUpdateResult = await ChatSession.updateOne(
    { _id: session._id, 'models.id': finalModelId },
    {
      $inc: {
        messageCount: messageIncrement,
        totalTokens: usage.totalTokens,
        totalCost: cost.usd,
        'models.$.usageCount': 1
      },
      $set: {
        lastMessageAt: new Date(),
        expiresAt: nextExpiry
      }
    }
  );

  let updatedSession;
  if (modelUpdateResult.matchedCount === 0) {
    updatedSession = await ChatSession.findByIdAndUpdate(
      session._id,
      {
        $inc: {
          messageCount: messageIncrement,
          totalTokens: usage.totalTokens,
          totalCost: cost.usd
        },
        $set: {
          lastMessageAt: new Date(),
          expiresAt: nextExpiry
        },
        $push: {
          models: {
            id: finalModelId,
            name: modelName,
            provider,
            usageCount: 1
          }
        }
      },
      { new: true }
    );
  } else {
    updatedSession = await ChatSession.findById(session._id);
  }

  try {
    await User.findByIdAndUpdate(userId, {
      $inc: {
        'stats.messagesGenerated': 1,
        'stats.totalCost.usd': cost.usd,
        'stats.totalCost.inr': cost.inr,
        'usage.totalTokens': usage.totalTokens,
        'usage.totalCost': cost.usd
      },
      $set: {
        'stats.lastActive': new Date()
      }
    });
  } catch (statsError) {
    console.error('Error updating user stats:', statsError.message);
  }

  if (dbModel) {
    try {
      await AIModel.findByIdAndUpdate(dbModel._id, {
        $inc: { 'metadata.popularity.usage': 1 }
      });
    } catch (metaErr) {
      console.error('Failed to update model usage metadata:', metaErr.message);
    }
  }

  const refreshedUser = await User.findById(userId).populate('currentPlan');
  if (refreshedUser && req.user) {
    req.user.tokens = refreshedUser.tokens;
    req.user.credits = refreshedUser.credits;
  }

  return {
    aiMessage,
    usage,
    actualTokensUsed: deductedAmount || finalTokens,
    updatedSession: updatedSession || session,
    refreshedUser: refreshedUser || currentUser
  };
};

// @desc    Create new chat thread/session
// @route   POST /api/chat/sessions
// @access  Private
const createChatThread = async (req, res, next) => {
  try {
    const { title, modelId } = req.body;
    const userId = req.user._id;
    const sessionId = `chat_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

    let model = null;
    if (modelId) {
      try {
        model = await AIModel.findOne({ modelId });
        if (model && !model.isAvailable) {
          return next(new AppError('Model is currently unavailable', 503));
        }
      } catch (error) {
        console.warn(`Model validation failed for ${modelId}:`, error.message);
      }
    }

    const session = await ChatSession.create({
      sessionId,
      userId,
      title: title || 'New Chat',
      isActive: true,
      messageCount: 0,
      totalTokens: 0,
      totalCost: 0,
      models: model ? [{
        id: model.modelId,
        name: model.name,
        provider: model.provider,
        usageCount: 0
      }] : [],
      metadata: {
        userAgent: req.headers['user-agent'],
        ipAddress: req.ip
      },
      lastMessageAt: new Date()
    });

    res.status(201).json({
      status: 'success',
      message: 'Chat thread created successfully',
      data: {
        session: {
          _id: session._id,
          id: session._id,
          sessionId: session.sessionId,
          title: session.title,
          isActive: session.isActive,
          messageCount: session.messageCount,
          totalTokens: session.totalTokens,
          totalCost: session.totalCost,
          models: session.models,
          lastMessageAt: session.lastMessageAt,
          createdAt: session.createdAt
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Send chat message
// @route   POST /api/chat
// @access  Private
const sendChatMessage = async (req, res, next) => {
  const userId = req.user?._id;
  const { message, modelId, sessionId, attachments = [], options = {} } = req.body;

  if (!userId) {
    return next(new AppError('User not authenticated', 401));
  }
  if (!message || !message.trim()) {
    return next(new AppError('Message is required', 400));
  }
  if (!modelId) {
    return next(new AppError('Model ID is required', 400));
  }

  const lockAcquired = acquireChatLock(userId, sessionId, modelId);
  if (!lockAcquired) {
    const lockErr = new AppError('Please wait for your previous request to this model to complete.', 429);
    lockErr.code = 'RATE_LIMIT';
    return next(lockErr);
  }

  let session = null;
  let userMessage = null;
  let dbModel = null;
  let effectiveModel = null;
  let provider = 'OpenRouter';

  try {
    const user = await User.findById(userId).populate('currentPlan');
    if (!user) {
      return next(new AppError('User not found', 404));
    }
    req.user = user;

    if ((user.tokens?.balance ?? 0) <= 0) {
      const tokenErr = new AppError(
        `Insufficient tokens. You have ${user.tokens?.balance || 0} tokens available. Please add more tokens to continue.`,
        402
      );
      tokenErr.code = 'INSUFFICIENT_TOKENS';
      return next(tokenErr);
    }

    const dailyLimit = user.subscription?.limits?.requestsPerDay || 50;
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dailyUsage = await ChatMessage.countDocuments({
      userId,
      createdAt: { $gte: startOfDay }
    });

    if (dailyUsage >= dailyLimit) {
      const limitErr = new AppError('Daily request limit exceeded', 429);
      limitErr.code = 'RATE_LIMIT';
      return next(limitErr);
    }

    const modelInfo = await resolveModelAndType(modelId);
    dbModel = modelInfo.dbModel;
    effectiveModel = modelInfo.effectiveModel;
    const modelType = modelInfo.modelType;
    provider = modelInfo.provider;

    if (!user.canUseModel(modelType)) {
      const payErr = new AppError(`Access denied. This ${modelType} model requires a suitable plan.`, 403);
      payErr.code = 'PAYWALL';
      payErr.requiredPlan = modelType === 'premium' ? 'enterprise' : (modelType === 'paid' ? 'pro' : 'free');
      return next(payErr);
    }

    const normalizedAttachments = normalizeAttachments(attachments);
    const turn = await resolveOrCreateSessionAndUserMessage({
      userId,
      sessionId,
      message,
      modelId,
      effectiveModel,
      normalizedAttachments,
      req
    });

    session = turn.session;
    userMessage = turn.userMessage;
    const isTurnCreator = turn.isTurnCreator;

    const messages = await prepareConversationMessages({
      session,
      userMessage,
      message,
      normalizedAttachments,
      provider
    });

    let aiResponse = '';
    let reportedUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    let finalModelId = modelId;
    const startTime = Date.now();

    try {
      if (provider === 'OpenRouter') {
        let response = null;
        const modelsToTry = modelType === 'free'
          ? [modelId, ...FREE_MODEL_FALLBACKS.filter((m) => m !== modelId)]
          : [modelId];
        const attemptedModels = [];

        for (const tryModelId of modelsToTry) {
          attemptedModels.push(tryModelId);
          try {
            response = await openRouterService.createChatCompletion(tryModelId, messages, {
              temperature: options.temperature ?? 0.7,
              max_tokens: options.max_tokens ?? 1000,
              top_p: options.top_p ?? 0.9,
              top_k: options.top_k,
              frequency_penalty: options.frequency_penalty ?? 0,
              presence_penalty: options.presence_penalty ?? 0
            });
            finalModelId = tryModelId;
            break;
          } catch (modelError) {
            if (!isRetryableProviderError(modelError) || tryModelId === modelsToTry[modelsToTry.length - 1]) {
              throw modelError;
            }
            await new Promise((resolve) => setTimeout(resolve, 300));
          }
        }

        if (!response) {
          throw new Error(`All attempted models failed (${attemptedModels.join(', ')})`);
        }

        aiResponse = response.choices?.[0]?.message?.content || 'No response generated';
        if (response.usage) {
          reportedUsage = {
            promptTokens: response.usage.prompt_tokens || 0,
            completionTokens: response.usage.completion_tokens || 0,
            totalTokens: response.usage.total_tokens || 0
          };
        }
      } else if (provider === 'Hugging Face') {
        const response = await huggingFaceService.createChatCompletion(modelId, messages, {
          temperature: options.temperature ?? 0.7,
          max_tokens: options.max_tokens ?? 1000,
          top_p: options.top_p ?? 0.9
        });

        aiResponse = response.choices?.[0]?.message?.content || 'No response generated';
        if (response.usage) {
          reportedUsage = {
            promptTokens: response.usage.prompt_tokens || 0,
            completionTokens: response.usage.completion_tokens || 0,
            totalTokens: response.usage.total_tokens || 0
          };
        }
      } else {
        throw new Error(`Unsupported AI provider: ${provider}`);
      }
    } catch (providerError) {
      console.error('AI Service Error:', {
        message: providerError?.message || String(providerError),
        provider
      });
      throw classifyProviderError(providerError, provider);
    }

    const cost = calculateMessageCost(reportedUsage.promptTokens, reportedUsage.completionTokens, effectiveModel);

    const finalized = await finalizeTokenUsageAndPersist({
      userId,
      req,
      session,
      isTurnCreator,
      dbModel,
      effectiveModel,
      finalModelId,
      provider,
      modelType,
      message,
      aiResponse,
      reportedUsage,
      cost,
      options,
      startTime
    });

    res.status(200).json({
      status: 'success',
      data: {
        session: {
          id: finalized.updatedSession._id,
          sessionId: finalized.updatedSession.sessionId,
          title: finalized.updatedSession.title
        },
        userMessage: {
          id: userMessage._id,
          messageId: userMessage.messageId,
          role: userMessage.role,
          content: userMessage.content,
          attachments: userMessage.attachments,
          createdAt: userMessage.createdAt
        },
        aiMessage: {
          id: finalized.aiMessage._id,
          messageId: finalized.aiMessage.messageId,
          role: finalized.aiMessage.role,
          content: finalized.aiMessage.content,
          model: finalized.aiMessage.model,
          usage: finalized.usage,
          cost: {
            inputCost: cost.inputCost,
            outputCost: cost.outputCost,
            totalCost: cost.totalCost,
            currency: 'USD',
            usd: cost.usd,
            inr: cost.inr
          },
          responseTime: finalized.aiMessage.responseTime,
          createdAt: finalized.aiMessage.createdAt
        },
        user: {
          credits: finalized.refreshedUser.credits,
          tokens: {
            balance: finalized.refreshedUser.tokens.balance,
            freeTokens: finalized.refreshedUser.tokens.freeTokens,
            paidTokens: finalized.refreshedUser.tokens.paidTokens,
            totalUsed: finalized.refreshedUser.tokens.totalUsed,
            used: finalized.actualTokensUsed
          }
        }
      }
    });
  } catch (error) {
    if (session && userMessage && userMessage._id) {
      try {
        await ChatMessage.create({
          sessionId: session.sessionId,
          userId,
          messageId: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_failed`,
          role: 'assistant',
          content: error.message || 'Failed to generate response',
          model: {
            id: modelId,
            name: effectiveModel?.name || modelId.split('/').pop() || modelId,
            provider
          },
          status: 'failed',
          error: {
            message: error.message,
            code: error.code || 'GENERATION_FAILED'
          }
        });
      } catch (persistError) {
        console.error('Failed to persist error state:', persistError.message);
      }
    }

    next(error);
  } finally {
    releaseChatLock(userId, sessionId, modelId);
  }
};

// @desc    Stream chat message via SSE
// @route   POST /api/chat/stream
// @access  Private
const streamChatMessage = async (req, res, next) => {
  const userId = req.user?._id;
  const { message, modelId, sessionId, attachments = [], options = {} } = req.body;

  if (!userId) {
    return next(new AppError('User not authenticated', 401));
  }
  if (!message || !message.trim()) {
    return next(new AppError('Message is required', 400));
  }
  if (!modelId) {
    return next(new AppError('Model ID is required', 400));
  }

  const lockAcquired = acquireChatLock(userId, sessionId, modelId);
  if (!lockAcquired) {
    const lockErr = new AppError('Please wait for your previous request to this model to complete.', 429);
    lockErr.code = 'RATE_LIMIT';
    return next(lockErr);
  }

  let session = null;
  let userMessage = null;
  let dbModel = null;
  let effectiveModel = null;
  let provider = 'OpenRouter';
  let user = null;
  let sseStarted = false;
  let clientAborted = false;
  let heartbeatTimer = null;

  const abortController = new AbortController();

  try {
    user = await User.findById(userId).populate('currentPlan');
    if (!user) {
      return next(new AppError('User not found', 404));
    }
    req.user = user;

    if ((user.tokens?.balance ?? 0) <= 0) {
      const tokenErr = new AppError(
        `Insufficient tokens. You have ${user.tokens?.balance || 0} tokens available. Please add more tokens to continue.`,
        402
      );
      tokenErr.code = 'INSUFFICIENT_TOKENS';
      return next(tokenErr);
    }

    const dailyLimit = user.subscription?.limits?.requestsPerDay || 50;
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dailyUsage = await ChatMessage.countDocuments({
      userId,
      createdAt: { $gte: startOfDay }
    });

    if (dailyUsage >= dailyLimit) {
      const limitErr = new AppError('Daily request limit exceeded', 429);
      limitErr.code = 'RATE_LIMIT';
      return next(limitErr);
    }

    const modelInfo = await resolveModelAndType(modelId);
    dbModel = modelInfo.dbModel;
    effectiveModel = modelInfo.effectiveModel;
    const modelType = modelInfo.modelType;
    provider = modelInfo.provider;

    if (!user.canUseModel(modelType)) {
      const payErr = new AppError(`Access denied. This ${modelType} model requires a suitable plan.`, 403);
      payErr.code = 'PAYWALL';
      payErr.requiredPlan = modelType === 'premium' ? 'enterprise' : (modelType === 'paid' ? 'pro' : 'free');
      return next(payErr);
    }

    const normalizedAttachments = normalizeAttachments(attachments);
    const turn = await resolveOrCreateSessionAndUserMessage({
      userId,
      sessionId,
      message,
      modelId,
      effectiveModel,
      normalizedAttachments,
      req
    });

    session = turn.session;
    userMessage = turn.userMessage;
    const isTurnCreator = turn.isTurnCreator;

    const messages = await prepareConversationMessages({
      session,
      userMessage,
      message,
      normalizedAttachments,
      provider
    });

    // Begin SSE stream
    sseStarted = true;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
        abortController.abort(new Error('Client disconnected'));
      }
    });

    heartbeatTimer = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) {
        res.write(': keepalive\n\n');
      }
    }, 15000);
    heartbeatTimer.unref?.();

    writeSseEvent(res, 'meta', {
      session: {
        id: session._id,
        sessionId: session.sessionId,
        title: session.title
      },
      userMessage: {
        id: userMessage._id,
        messageId: userMessage.messageId,
        role: userMessage.role,
        content: userMessage.content,
        attachments: userMessage.attachments,
        createdAt: userMessage.createdAt
      },
      modelId
    });

    const startTime = Date.now();
    let finalModelId = modelId;
    let streamResult = null;
    let emittedAnyChunk = false;

    const handleDelta = (delta) => {
      if (clientAborted || res.writableEnded) return;
      emittedAnyChunk = true;
      writeSseEvent(res, 'chunk', { delta });
    };

    try {
      if (provider === 'OpenRouter') {
        const modelsToTry = modelType === 'free'
          ? [modelId, ...FREE_MODEL_FALLBACKS.filter((m) => m !== modelId)]
          : [modelId];

        for (const tryModelId of modelsToTry) {
          try {
            streamResult = await openRouterService.createChatCompletionStream(
              tryModelId,
              messages,
              {
                temperature: options.temperature ?? 0.7,
                max_tokens: options.max_tokens ?? 1000,
                top_p: options.top_p ?? 0.9,
                top_k: options.top_k,
                frequency_penalty: options.frequency_penalty ?? 0,
                presence_penalty: options.presence_penalty ?? 0
              },
              handleDelta,
              abortController.signal
            );
            finalModelId = tryModelId;
            break;
          } catch (modelError) {
            if (
              clientAborted ||
              emittedAnyChunk ||
              !isRetryableProviderError(modelError) ||
              tryModelId === modelsToTry[modelsToTry.length - 1]
            ) {
              throw modelError;
            }
            await new Promise((resolve) => setTimeout(resolve, 300));
          }
        }
      } else if (provider === 'Hugging Face') {
        streamResult = await huggingFaceService.createChatCompletionStream(
          modelId,
          messages,
          {
            temperature: options.temperature ?? 0.7,
            max_tokens: options.max_tokens ?? 1000,
            top_p: options.top_p ?? 0.9
          },
          handleDelta,
          abortController.signal
        );
      } else {
        throw new Error(`Unsupported AI provider: ${provider}`);
      }
    } catch (providerError) {
      if (clientAborted) {
        return;
      }
      throw classifyProviderError(providerError, provider);
    }

    if (clientAborted) {
      return;
    }

    const aiResponse = streamResult?.content || 'No response generated';
    const reportedUsage = streamResult?.usage
      ? {
          promptTokens: streamResult.usage.prompt_tokens || 0,
          completionTokens: streamResult.usage.completion_tokens || 0,
          totalTokens: streamResult.usage.total_tokens || 0
        }
      : { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

    const cost = calculateMessageCost(reportedUsage.promptTokens, reportedUsage.completionTokens, effectiveModel);

    const finalized = await finalizeTokenUsageAndPersist({
      userId,
      req,
      session,
      isTurnCreator,
      dbModel,
      effectiveModel,
      finalModelId,
      provider,
      modelType,
      message,
      aiResponse,
      reportedUsage,
      cost,
      options,
      startTime
    });

    if (!clientAborted && !res.writableEnded) {
      writeSseEvent(res, 'done', {
        session: {
          id: finalized.updatedSession._id,
          sessionId: finalized.updatedSession.sessionId,
          title: finalized.updatedSession.title
        },
        aiMessage: {
          id: finalized.aiMessage._id,
          messageId: finalized.aiMessage.messageId,
          role: finalized.aiMessage.role,
          content: finalized.aiMessage.content,
          model: finalized.aiMessage.model,
          usage: finalized.usage,
          cost: {
            inputCost: cost.inputCost,
            outputCost: cost.outputCost,
            totalCost: cost.totalCost,
            currency: 'USD',
            usd: cost.usd,
            inr: cost.inr
          },
          responseTime: finalized.aiMessage.responseTime,
          createdAt: finalized.aiMessage.createdAt
        },
        user: {
          credits: finalized.refreshedUser.credits,
          tokens: {
            balance: finalized.refreshedUser.tokens.balance,
            freeTokens: finalized.refreshedUser.tokens.freeTokens,
            paidTokens: finalized.refreshedUser.tokens.paidTokens,
            totalUsed: finalized.refreshedUser.tokens.totalUsed,
            used: finalized.actualTokensUsed
          }
        }
      });
      res.end();
    }
  } catch (error) {
    if (session && userMessage && userMessage._id && !clientAborted) {
      try {
        await ChatMessage.create({
          sessionId: session.sessionId,
          userId,
          messageId: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_failed`,
          role: 'assistant',
          content: error.message || 'Failed to generate response',
          model: {
            id: modelId,
            name: effectiveModel?.name || modelId.split('/').pop() || modelId,
            provider
          },
          status: 'failed',
          error: {
            message: error.message,
            code: error.code || 'GENERATION_FAILED'
          }
        });
      } catch (persistError) {
        console.error('Failed to persist stream error state:', persistError.message);
      }
    }

    if (sseStarted) {
      if (!clientAborted && !res.writableEnded) {
        writeSseEvent(res, 'error', {
          code: error.code || 'PROVIDER_ERROR',
          message: error.message || 'Streaming failed',
          requiredPlan: error.requiredPlan,
          provider: error.provider || provider,
          user: buildSafeUserSnapshot(user || req.user)
        });
        res.end();
      }
      return;
    }

    next(error);
  } finally {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
    }
    releaseChatLock(userId, sessionId, modelId);
  }
};

// @desc    Get chat sessions
// @route   GET /api/chat/sessions
// @access  Private
const getChatSessions = async (req, res, next) => {
  try {
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 20));
    const userId = req.user._id;
    const skip = (pageNum - 1) * limitNum;

    const [sessions, total] = await Promise.all([
      ChatSession.find({ userId })
        .sort({ lastMessageAt: -1 })
        .skip(skip)
        .limit(limitNum),
      ChatSession.countDocuments({ userId })
    ]);

    const totalPages = Math.ceil(total / limitNum);

    res.status(200).json({
      status: 'success',
      results: sessions.length,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages
      },
      data: {
        sessions
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get specific chat session with messages
// @route   GET /api/chat/sessions/:sessionId
// @access  Private
const getChatSession = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.max(1, Math.min(200, parseInt(req.query.limit, 10) || 50));
    const userId = req.user._id;

    const session = await ChatSession.findUserSession(sessionId, userId);
    if (!session) {
      return next(new AppError('Chat session not found', 404));
    }

    const skip = (pageNum - 1) * limitNum;
    const sessionIdentifier = session.sessionId || session._id.toString();

    const [messages, totalMessages] = await Promise.all([
      ChatMessage.find({ sessionId: sessionIdentifier })
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limitNum),
      ChatMessage.countDocuments({ sessionId: sessionIdentifier })
    ]);

    const totalPages = Math.ceil(totalMessages / limitNum);

    res.status(200).json({
      status: 'success',
      data: {
        session,
        messages,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: totalMessages,
          totalPages
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update chat session (title, settings)
// @route   PATCH /api/chat/sessions/:sessionId
// @access  Private
const updateChatSession = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const { title, settings } = req.body;
    const userId = req.user._id;

    const session = await ChatSession.findUserSession(sessionId, userId);
    if (!session) {
      return next(new AppError('Chat session not found', 404));
    }

    if (title !== undefined) session.title = title;
    if (settings && typeof settings === 'object') {
      session.settings = session.settings || {};
      if (settings.temperature !== undefined) session.settings.temperature = settings.temperature;
      if (settings.maxTokens !== undefined) session.settings.maxTokens = settings.maxTokens;
      if (settings.topP !== undefined) session.settings.topP = settings.topP;
    }

    await session.save();

    res.status(200).json({
      status: 'success',
      data: {
        session
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete chat session
// @route   DELETE /api/chat/sessions/:sessionId
// @access  Private
const deleteChatSession = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const userId = req.user._id;

    const session = await ChatSession.findUserSession(sessionId, userId);
    if (!session) {
      return next(new AppError('Chat session not found', 404));
    }

    await ChatMessage.deleteMany({ sessionId: session.sessionId, userId });
    await ChatSession.findByIdAndDelete(session._id);

    res.status(204).json({
      status: 'success',
      data: null
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete specific message
// @route   DELETE /api/chat/messages/:messageId
// @access  Private
const deleteMessage = async (req, res, next) => {
  try {
    const { messageId } = req.params;
    const userId = req.user._id;

    let message = await ChatMessage.findOne({ messageId, userId });
    if (!message && mongoose.Types.ObjectId.isValid(messageId)) {
      message = await ChatMessage.findOne({ _id: messageId, userId });
    }

    if (!message) {
      return next(new AppError('Message not found', 404));
    }

    await ChatMessage.findByIdAndDelete(message._id);

    await ChatSession.findOneAndUpdate(
      { sessionId: message.sessionId, userId },
      { $inc: { messageCount: -1 } }
    );

    res.status(204).json({
      status: 'success',
      data: null
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get chat statistics
// @route   GET /api/chat/stats
// @access  Private
const getChatStats = async (req, res, next) => {
  try {
    const userId = req.user._id;

    const [stats, modelUsage] = await Promise.all([
      ChatSession.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: null,
            totalSessions: { $sum: 1 },
            totalMessages: { $sum: '$messageCount' },
            totalTokens: { $sum: '$totalTokens' },
            totalCostUSD: { $sum: '$totalCost' },
            totalCostINR: { $sum: { $multiply: ['$totalCost', 83] } }
          }
        }
      ]),
      ChatMessage.aggregate([
        { $match: { userId, role: 'assistant' } },
        {
          $group: {
            _id: '$model.id',
            count: { $sum: 1 },
            totalTokens: { $sum: '$usage.totalTokens' },
            totalCost: { $sum: '$cost.totalCost' }
          }
        },
        {
          $lookup: {
            from: 'aimodels',
            localField: '_id',
            foreignField: 'modelId',
            as: 'model'
          }
        },
        {
          $project: {
            modelId: '$_id',
            modelName: { $arrayElemAt: ['$model.name', 0] },
            provider: { $arrayElemAt: ['$model.provider', 0] },
            count: 1,
            totalTokens: 1,
            totalCost: 1
          }
        },
        { $sort: { count: -1 } },
        { $limit: 10 }
      ])
    ]);

    const result = stats[0] || {
      totalSessions: 0,
      totalMessages: 0,
      totalTokens: 0,
      totalCostUSD: 0,
      totalCostINR: 0
    };

    res.status(200).json({
      status: 'success',
      data: {
        overview: result,
        modelUsage
      }
    });
  } catch (error) {
    next(error);
  }
};

const groupMessagesIntoTurns = (messages = []) => {
  const conversationTurns = [];
  let currentTurn = null;

  for (const message of messages) {
    if (message.role === 'user') {
      if (currentTurn) {
        conversationTurns.push(currentTurn);
      }
      currentTurn = {
        user: {
          id: message._id,
          messageId: message.messageId,
          content: message.content,
          attachments: message.attachments,
          timestamp: message.createdAt
        },
        assistant: null,
        modelResponses: []
      };
    } else if (message.role === 'assistant') {
      if (!currentTurn) {
        currentTurn = {
          user: null,
          assistant: null,
          modelResponses: []
        };
      }
      const formattedAssistant = {
        id: message._id,
        messageId: message.messageId,
        content: message.content,
        model: message.model?.id || message.modelId,
        modelInfo: message.model,
        usage: message.usage,
        cost: message.cost,
        responseTime: message.responseTime,
        status: message.status,
        error: message.error,
        timestamp: message.createdAt
      };
      currentTurn.modelResponses.push(formattedAssistant);
      if (!currentTurn.assistant) {
        currentTurn.assistant = formattedAssistant;
      }
    }
  }

  if (currentTurn) {
    conversationTurns.push(currentTurn);
  }

  return conversationTurns;
};

// @desc    Get chat messages for a session (query param approach)
// @route   GET /api/chat/messages?sessionId=...
// @access  Private
const getChatMessages = async (req, res, next) => {
  try {
    const { sessionId } = req.query;
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.max(1, Math.min(200, parseInt(req.query.limit, 10) || 50));
    const userId = req.user._id;

    if (!sessionId) {
      return res.status(400).json({
        success: false,
        error: 'sessionId is required'
      });
    }

    const session = await ChatSession.findUserSession(sessionId, userId);

    if (!session) {
      return res.status(200).json({
        success: true,
        sessionId,
        conversationTurns: [],
        totalMessages: 0
      });
    }

    const actualSessionId = session.sessionId;
    const skip = (pageNum - 1) * limitNum;

    const [messages, totalMessages] = await Promise.all([
      ChatMessage.find({ sessionId: actualSessionId })
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limitNum),
      ChatMessage.countDocuments({ sessionId: actualSessionId })
    ]);

    if (messages.length === 0) {
      return res.status(200).json({
        success: true,
        sessionId,
        conversationTurns: [],
        totalMessages: 0
      });
    }

    const conversationTurns = groupMessagesIntoTurns(messages);

    res.status(200).json({
      success: true,
      sessionId,
      conversationTurns,
      totalMessages
    });
  } catch (error) {
    console.error('getChatMessages error:', error.message);
    next(error);
  }
};

// Routes
router.post('/', chatRateLimit, validateChatMessage, sendChatMessage);
router.post('/stream', chatRateLimit, validateChatMessage, streamChatMessage);
router.post('/sessions', validateChatThread, createChatThread);
router.get('/sessions', validatePagination, getChatSessions);
router.get('/sessions/:sessionId', getChatSession);
router.get('/messages', getChatMessages);
router.patch('/sessions/:sessionId', updateChatSession);
router.delete('/sessions/:sessionId', deleteChatSession);
router.delete('/messages/:messageId', deleteMessage);
router.get('/stats', getChatStats);

router.helpers = {
  formatSseEvent,
  calculateMessageCost,
  groupMessagesIntoTurns,
  buildLockKey,
  acquireChatLock,
  releaseChatLock,
  buildMessageContent
};

module.exports = router;
