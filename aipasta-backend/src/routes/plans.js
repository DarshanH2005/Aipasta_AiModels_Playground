const express = require('express');
const crypto = require('crypto');
const Razorpay = require('razorpay');
const Plan = require('../models/Plan');
const User = require('../models/User');
const WebhookEvent = require('../models/WebhookEvent');
const { AppError } = require('../middleware/errorHandler');
const { authenticateToken, requireAdmin } = require('../middleware/auth');

const router = express.Router();

const PLAN_TIER_RANK = {
  free: 0,
  hybrid: 1,
  paid: 2,
  premium: 3,
  enterprise: 4
};

const VALID_MODEL_TYPES = ['free', 'paid', 'premium', 'enterprise', 'hybrid'];

function getRazorpayInstance() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return null;
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
  });
}

function verifyHmacTimingSafe(payloadBufferOrString, signature, secret) {
  if (!payloadBufferOrString || !signature || !secret || typeof signature !== 'string') {
    return false;
  }
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(payloadBufferOrString)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const providedBuf = Buffer.from(signature.trim(), 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function shouldUpgradeCurrentPlan(currentPlanDoc, nextPlanDoc) {
  if (!nextPlanDoc) return false;
  if (!currentPlanDoc) return true;
  const currentRank = PLAN_TIER_RANK[currentPlanDoc.modelType] ?? 0;
  const nextRank = PLAN_TIER_RANK[nextPlanDoc.modelType] ?? 0;
  return nextRank >= currentRank;
}

function extractAllowedPlanFields(body = {}, isCreate = false) {
  const allowed = {};

  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      throw new AppError('Plan name must be a non-empty string', 400);
    }
    allowed.name = body.name.trim();
  } else if (isCreate) {
    throw new AppError('Plan name is required', 400);
  }

  if (body.displayName !== undefined) {
    if (typeof body.displayName !== 'string' || !body.displayName.trim()) {
      throw new AppError('Display name must be a non-empty string', 400);
    }
    allowed.displayName = body.displayName.trim();
  } else if (isCreate) {
    throw new AppError('Display name is required', 400);
  }

  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || !body.description.trim()) {
      throw new AppError('Description must be a non-empty string', 400);
    }
    allowed.description = body.description.trim();
  } else if (isCreate) {
    throw new AppError('Description is required', 400);
  }

  if (body.priceINR !== undefined) {
    const price = Number(body.priceINR);
    if (!Number.isFinite(price) || price < 0) {
      throw new AppError('priceINR must be a non-negative number', 400);
    }
    allowed.priceINR = price;
  } else if (isCreate) {
    throw new AppError('priceINR is required', 400);
  }

  if (body.tokens !== undefined) {
    const tokens = Number(body.tokens);
    if (!Number.isInteger(tokens) || tokens < 0) {
      throw new AppError('tokens must be a non-negative integer', 400);
    }
    allowed.tokens = tokens;
  } else if (isCreate) {
    throw new AppError('tokens is required', 400);
  }

  if (body.modelType !== undefined) {
    if (!VALID_MODEL_TYPES.includes(body.modelType)) {
      throw new AppError(`modelType must be one of: ${VALID_MODEL_TYPES.join(', ')}`, 400);
    }
    allowed.modelType = body.modelType;
  } else if (isCreate) {
    allowed.modelType = 'free';
  }

  if (body.features !== undefined) {
    if (!Array.isArray(body.features) || body.features.some((f) => typeof f !== 'string')) {
      throw new AppError('features must be an array of strings', 400);
    }
    allowed.features = body.features.map((f) => f.trim()).filter(Boolean);
  }

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') {
      throw new AppError('isActive must be a boolean', 400);
    }
    allowed.isActive = body.isActive;
  }

  if (body.sortOrder !== undefined) {
    const sortOrder = Number(body.sortOrder);
    if (!Number.isFinite(sortOrder)) {
      throw new AppError('sortOrder must be a number', 400);
    }
    allowed.sortOrder = sortOrder;
  }

  if (body.razorpayPlanId !== undefined) {
    allowed.razorpayPlanId = body.razorpayPlanId ? String(body.razorpayPlanId).trim() : undefined;
  }

  if (body.limitations !== undefined) {
    if (typeof body.limitations !== 'object' || body.limitations === null || Array.isArray(body.limitations)) {
      throw new AppError('limitations must be an object', 400);
    }
    const lim = {};
    if (body.limitations.maxRequestsPerHour !== undefined) {
      lim.maxRequestsPerHour = Number(body.limitations.maxRequestsPerHour);
    }
    if (body.limitations.maxModelsPerRequest !== undefined) {
      lim.maxModelsPerRequest = Number(body.limitations.maxModelsPerRequest);
    }
    if (body.limitations.allowedModelTypes !== undefined) {
      if (
        !Array.isArray(body.limitations.allowedModelTypes) ||
        body.limitations.allowedModelTypes.some((t) => !VALID_MODEL_TYPES.includes(t))
      ) {
        throw new AppError('limitations.allowedModelTypes contains invalid model type', 400);
      }
      lim.allowedModelTypes = body.limitations.allowedModelTypes;
    }
    if (body.limitations.maxTokensPerMonth !== undefined) {
      lim.maxTokensPerMonth = Number(body.limitations.maxTokensPerMonth);
    }
    if (body.limitations.maxPremiumRequests !== undefined) {
      lim.maxPremiumRequests = body.limitations.maxPremiumRequests === null
        ? null
        : Number(body.limitations.maxPremiumRequests);
    }
    allowed.limitations = lim;
  }

  return allowed;
}

// @desc    Get all available plans
// @route   GET /api/plans
// @access  Public
const getPlans = async (req, res, next) => {
  try {
    const { modelType } = req.query;

    const query = { isActive: true };
    if (modelType) {
      query.modelType = modelType;
    }

    const plans = await Plan.find(query).sort({ sortOrder: 1 });

    res.status(200).json({
      status: 'success',
      results: plans.length,
      data: { plans }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get plan by ID
// @route   GET /api/plans/:id
// @access  Public
const getPlan = async (req, res, next) => {
  try {
    const plan = await Plan.findById(req.params.id);

    if (!plan) {
      return next(new AppError('Plan not found', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { plan }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Activate a free plan (paid plans must use Razorpay checkout)
// @route   POST /api/plans/:id/purchase
// @access  Private
const purchasePlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;

    const plan = await Plan.findById(id);
    if (!plan || !plan.isActive) {
      return next(new AppError('Plan not found or inactive', 404));
    }

    if (plan.priceINR > 0) {
      return next(
        new AppError(
          'Paid plans cannot be purchased directly without payment. Please use Razorpay checkout (/create-order and /verify-payment).',
          400
        )
      );
    }

    const user = await User.findById(userId).populate('currentPlan');
    if (!user) {
      return next(new AppError('User not found', 404));
    }

    let newBalance = user.tokens?.balance || 0;
    if (plan.tokens > 0) {
      newBalance = await user.addTokens(plan.tokens, plan._id, null, {
        description: `Activated free plan: ${plan.displayName}`,
        modelType: 'free'
      });
    }

    await Plan.findByIdAndUpdate(id, {
      $inc: {
        totalPurchases: 1
      }
    });

    if (shouldUpgradeCurrentPlan(user.currentPlan, plan)) {
      user.currentPlan = plan._id;
      await user.save();
    }

    res.status(200).json({
      status: 'success',
      message: 'Free plan activated successfully',
      data: {
        plan: {
          id: plan._id,
          name: plan.displayName,
          tokens: plan.tokens,
          price: plan.priceINR
        },
        user: {
          tokenBalance: newBalance,
          currentPlan: user.currentPlan
        },
        payment: null
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create a Razorpay order for a plan (server-side)
// @route   POST /api/plans/:id/create-order
// @access  Private
const createOrder = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;

    const plan = await Plan.findById(id);
    if (!plan || !plan.isActive) {
      return next(new AppError('Plan not found or inactive', 404));
    }

    if (plan.priceINR === 0) {
      return res.status(200).json({
        status: 'success',
        message: 'Free plan - no payment required',
        data: { plan: { id: plan._id, priceINR: 0 } }
      });
    }

    const razorpay = getRazorpayInstance();
    if (!razorpay) {
      return next(new AppError('Razorpay keys are not configured on the server', 500));
    }

    const amountPaise = Math.round(plan.priceINR * 100);
    const receiptBase = `o_${String(plan._id).slice(-8)}_${Date.now().toString().slice(-6)}`;
    const receipt = receiptBase.length > 40 ? receiptBase.slice(0, 40) : receiptBase;
    const options = {
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        planId: String(plan._id),
        userId: String(userId)
      }
    };

    const order = await razorpay.orders.create(options);

    res.status(200).json({
      status: 'success',
      data: {
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        razorpayKey: process.env.RAZORPAY_KEY_ID
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Razorpay webhook receiver (verifies signature and credits tokens)
// @route   POST /api/plans/webhook
// @access  Public (Razorpay will POST here)
const plansWebhook = async (req, res) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET ||
      (process.env.NODE_ENV !== 'production' ? process.env.RAZORPAY_KEY_SECRET : null);

    if (!secret) {
      console.error('Webhook: RAZORPAY_WEBHOOK_SECRET is not configured');
      return res.status(500).send('Webhook secret not configured');
    }

    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.rawBody || (Buffer.isBuffer(req.body) || typeof req.body === 'string' ? req.body : null);

    if (!rawBody) {
      console.error('Webhook: missing raw body');
      return res.status(400).send('Missing raw body');
    }

    const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');

    if (!verifyHmacTimingSafe(bodyBuffer, signature, secret)) {
      console.warn('Webhook: invalid signature');
      return res.status(400).send('Invalid signature');
    }

    let payload;
    try {
      payload = JSON.parse(bodyBuffer.toString('utf8'));
    } catch (e) {
      console.error('Webhook: failed to parse JSON body');
      return res.status(400).send('Invalid JSON');
    }

    const event = payload.event;
    const paymentEntity = payload?.payload?.payment?.entity;
    const orderEntity = payload?.payload?.order?.entity;
    const refundEntity = payload?.payload?.refund?.entity;
    const entityId = paymentEntity?.id || orderEntity?.id || refundEntity?.id;
    const eventId =
      req.headers['x-razorpay-event-id'] ||
      payload.id ||
      (entityId ? `${event}_${entityId}` : crypto.createHash('sha256').update(bodyBuffer).digest('hex'));

    try {
      const upsertData = {
        provider: 'razorpay',
        eventType: event,
        eventId,
        signatureVerified: true,
        payload
      };
      if (paymentEntity?.id) upsertData.paymentId = paymentEntity.id;
      if (orderEntity?.id) upsertData.orderId = orderEntity.id;

      await WebhookEvent.findOneAndUpdate(
        { provider: 'razorpay', eventId },
        { $setOnInsert: upsertData },
        { upsert: true, new: true }
      );
    } catch (e) {
      console.warn('Webhook: failed to persist initial event:', e.message);
    }

    if (event === 'payment.failed') {
      if (paymentEntity?.id) {
        await WebhookEvent.findOneAndUpdate(
          { provider: 'razorpay', eventId },
          {
            $set: {
              paymentId: paymentEntity.id,
              signatureVerified: true,
              processed: true,
              processedAt: new Date(),
              result: { status: 'failed', reason: paymentEntity.error_description || 'Payment failed' }
            }
          }
        );
      }
      return res.status(200).json({ status: 'acknowledged' });
    }

    if (event === 'payment.captured' || event === 'payment.authorized') {
      const payment = paymentEntity;
      if (!payment || !payment.id) {
        return res.status(400).send('Payment entity missing');
      }

      const existing = await WebhookEvent.findOne({
        $or: [{ paymentId: payment.id, processed: true }, { provider: 'razorpay', eventId, processed: true }]
      });
      if (existing) {
        return res.status(200).send('Already processed');
      }

      const orderId = payment.order_id;
      if (!orderId) {
        await WebhookEvent.findOneAndUpdate(
          { provider: 'razorpay', eventId },
          { $inc: { attempts: 1 }, $set: { paymentId: payment.id, errorMessage: 'Order id missing on payment' } }
        );
        return res.status(400).send('Order id missing on payment');
      }

      const razorpay = getRazorpayInstance();
      if (!razorpay) {
        return res.status(500).send('Razorpay not configured');
      }

      let order;
      try {
        order = await razorpay.orders.fetch(orderId);
      } catch (e) {
        await WebhookEvent.findOneAndUpdate(
          { provider: 'razorpay', eventId },
          { $inc: { attempts: 1 }, $set: { paymentId: payment.id, errorMessage: e.message } }
        );
        return res.status(500).send('Failed to fetch order');
      }

      const planId = order?.notes?.planId;
      const userId = order?.notes?.userId;

      if (!planId || !userId) {
        await WebhookEvent.findOneAndUpdate(
          { provider: 'razorpay', eventId },
          { $inc: { attempts: 1 }, $set: { paymentId: payment.id, errorMessage: 'Order missing metadata' } }
        );
        return res.status(400).send('Order missing metadata');
      }

      const [plan, user] = await Promise.all([
        Plan.findById(planId),
        User.findById(userId).populate('currentPlan')
      ]);

      if (!plan || !user) {
        await WebhookEvent.findOneAndUpdate(
          { provider: 'razorpay', eventId },
          { $inc: { attempts: 1 }, $set: { paymentId: payment.id, errorMessage: 'Plan or user not found' } }
        );
        return res.status(404).send('Plan or user not found');
      }

      const already = user.planHistory && user.planHistory.some((p) => p.paymentId === payment.id);
      if (already) {
        await WebhookEvent.findOneAndUpdate(
          { provider: 'razorpay', eventId },
          {
            $set: {
              paymentId: payment.id,
              orderId,
              signatureVerified: true,
              processed: true,
              processedAt: new Date()
            }
          }
        );
        return res.status(200).send('Already processed');
      }

      const paymentInfo = { amount: payment.amount / 100, paymentId: payment.id, status: payment.status };
      try {
        await user.addTokens(plan.tokens, plan._id, paymentInfo);
      } catch (e) {
        await WebhookEvent.findOneAndUpdate(
          { provider: 'razorpay', eventId },
          { $inc: { attempts: 1 }, $set: { paymentId: payment.id, errorMessage: e.message } }
        );
        return res.status(500).send('Failed to credit user');
      }

      await Plan.findByIdAndUpdate(plan._id, {
        $inc: { totalPurchases: 1, totalRevenue: plan.priceINR }
      });

      if (shouldUpgradeCurrentPlan(user.currentPlan, plan)) {
        user.currentPlan = plan._id;
        await user.save();
      }

      await WebhookEvent.findOneAndUpdate(
        { provider: 'razorpay', eventId },
        {
          $set: {
            paymentId: payment.id,
            orderId,
            signatureVerified: true,
            processed: true,
            processedAt: new Date(),
            result: { status: 'success', tokensAdded: plan.tokens }
          }
        },
        { upsert: true }
      );

      return res.status(200).json({ status: 'ok' });
    }

    return res.status(200).json({ status: 'ignored' });
  } catch (error) {
    console.error('Webhook error:', error.message);
    return res.status(500).send('Webhook handling error');
  }
};

// @desc    Verify Razorpay payment after client checkout and credit tokens
// @route   POST /api/plans/:id/verify-payment
// @access  Private
const verifyPayment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature } = req.body;

    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
      return next(new AppError('Missing payment verification parameters', 400));
    }

    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) return next(new AppError('Razorpay not configured', 500));

    if (!verifyHmacTimingSafe(`${razorpay_order_id}|${razorpay_payment_id}`, razorpay_signature, secret)) {
      return next(new AppError('Invalid payment signature', 400));
    }

    const razorpay = getRazorpayInstance();
    if (!razorpay) return next(new AppError('Razorpay not configured', 500));

    let payment;
    try {
      payment = await razorpay.payments.fetch(razorpay_payment_id);
    } catch (error) {
      return next(new AppError(`Failed to verify payment with Razorpay: ${error.message}`, 500));
    }

    if (!payment || (payment.status !== 'captured' && payment.status !== 'authorized')) {
      return next(new AppError(`Payment not captured (Status: ${payment?.status})`, 400));
    }

    if (payment.order_id && payment.order_id !== razorpay_order_id) {
      return next(new AppError('Payment does not belong to the specified order', 400));
    }

    let order;
    try {
      order = await razorpay.orders.fetch(razorpay_order_id);
    } catch (error) {
      return next(new AppError(`Failed to verify order with Razorpay: ${error.message}`, 500));
    }

    const planId = order.notes && order.notes.planId;
    const orderUserId = order.notes && order.notes.userId;

    if (!planId || !orderUserId || String(orderUserId) !== String(userId) || String(planId) !== String(id)) {
      return next(new AppError('Order metadata mismatch', 400));
    }

    const [plan, user] = await Promise.all([
      Plan.findById(planId),
      User.findById(userId).populate('currentPlan')
    ]);

    if (!plan || !user) return next(new AppError('Plan or user not found', 404));

    const expectedPaise = Math.round(plan.priceINR * 100);
    if (typeof payment.amount === 'number' && payment.amount < expectedPaise) {
      return next(new AppError('Payment amount is less than the plan price', 400));
    }

    const existingEvent = await WebhookEvent.findOne({ paymentId: payment.id, processed: true });
    if (existingEvent) {
      const snapshot = {
        tokens: {
          balance: user.tokens.balance,
          freeTokens: user.tokens.freeTokens,
          paidTokens: user.tokens.paidTokens,
          totalUsed: user.tokens.totalUsed
        },
        currentPlan: user.currentPlan
      };
      return res.status(200).json({
        status: 'success',
        message: 'Already processed',
        data: {
          plan: { id: plan._id, name: plan.displayName, tokens: plan.tokens, price: plan.priceINR },
          user: snapshot
        }
      });
    }

    let webhookEvent = null;
    try {
      webhookEvent = await WebhookEvent.findOneAndUpdate(
        { provider: 'razorpay', eventId: `verify_${payment.id}` },
        {
          $setOnInsert: {
            provider: 'razorpay',
            eventType: 'payment.verify',
            eventId: `verify_${payment.id}`,
            paymentId: payment.id,
            orderId: razorpay_order_id,
            payload: payment,
            signatureVerified: true
          }
        },
        { upsert: true, new: true }
      );
    } catch (webhookError) {
      if (webhookError.code === 11000) {
        webhookEvent = await WebhookEvent.findOne({ paymentId: payment.id });
      }
    }

    const paymentInfo = { amount: payment.amount / 100, paymentId: payment.id, status: payment.status };

    try {
      await user.addTokens(plan.tokens, plan._id, paymentInfo);
    } catch (tokenError) {
      return next(new AppError(`Failed to credit tokens: ${tokenError.message}`, 500));
    }

    try {
      await Plan.findByIdAndUpdate(plan._id, {
        $inc: { totalPurchases: 1, totalRevenue: plan.priceINR }
      });
    } catch (planError) {
      console.warn('Failed to update plan statistics:', planError.message);
    }

    if (shouldUpgradeCurrentPlan(user.currentPlan, plan)) {
      user.currentPlan = plan._id;
      await user.save();
    }

    try {
      if (webhookEvent) {
        await WebhookEvent.findByIdAndUpdate(webhookEvent._id, {
          $set: { processed: true, processedAt: new Date(), result: { status: 'success', tokensAdded: plan.tokens } }
        });
      }
    } catch (webhookError) {
      console.warn('Failed to mark WebhookEvent as processed:', webhookError.message);
    }

    const snapshot = {
      tokens: {
        balance: user.tokens.balance,
        freeTokens: user.tokens.freeTokens,
        paidTokens: user.tokens.paidTokens,
        totalUsed: user.tokens.totalUsed
      },
      currentPlan: user.currentPlan
    };

    res.status(200).json({
      status: 'success',
      message: 'Payment verified and tokens credited',
      data: {
        plan: {
          id: plan._id,
          name: plan.displayName,
          tokens: plan.tokens,
          price: plan.priceINR
        },
        user: snapshot,
        payment: {
          paymentId: razorpay_payment_id,
          orderId: razorpay_order_id,
          amount: payment.amount / 100,
          status: payment.status
        }
      }
    });
  } catch (error) {
    if (error instanceof AppError) {
      return next(error);
    }
    return next(new AppError(`Payment verification failed: ${error.message}`, 500));
  }
};

// @desc    Get user's plan history and current balance
// @route   GET /api/plans/my-account
// @access  Private
const getMyAccount = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id)
      .populate('currentPlan')
      .populate('planHistory.planId');

    if (!user) {
      return next(new AppError('User not found', 404));
    }

    res.status(200).json({
      status: 'success',
      data: {
        tokens: {
          balance: user.tokens.balance,
          freeTokens: user.tokens.freeTokens,
          paidTokens: user.tokens.paidTokens,
          totalUsed: user.tokens.totalUsed
        },
        currentPlan: user.currentPlan,
        planHistory: user.planHistory.slice(-10),
        usage: {
          totalRequests: user.usage.totalRequests,
          tokensUsed: user.stats.tokensUsed
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create new plan (admin only)
// @route   POST /api/plans
// @access  Private (Admin)
const createPlan = async (req, res, next) => {
  try {
    const planPayload = extractAllowedPlanFields(req.body, true);
    const plan = await Plan.create(planPayload);

    res.status(201).json({
      status: 'success',
      data: { plan }
    });
  } catch (error) {
    if (error.code === 11000) {
      return next(new AppError('Plan with this name already exists', 400));
    }
    next(error);
  }
};

// @desc    Update plan (admin only)
// @route   PUT /api/plans/:id
// @access  Private (Admin)
const updatePlan = async (req, res, next) => {
  try {
    const updatePayload = extractAllowedPlanFields(req.body, false);
    if (Object.keys(updatePayload).length === 0) {
      return next(new AppError('No valid fields provided for update', 400));
    }

    const plan = await Plan.findByIdAndUpdate(
      req.params.id,
      { $set: updatePayload },
      { new: true, runValidators: true }
    );

    if (!plan) {
      return next(new AppError('Plan not found', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { plan }
    });
  } catch (error) {
    next(error);
  }
};

// Routes
router.get('/', getPlans);
router.get('/my-account', authenticateToken, getMyAccount);
router.post('/webhook', express.raw({ type: 'application/json' }), plansWebhook);
router.post('/dev-seed', async (req, res, next) => {
  try {
    if (process.env.NODE_ENV === 'production') return next(new AppError('Not allowed', 403));
    const existing = await Plan.findOne({});
    if (existing) return res.status(200).json({ status: 'success', message: 'Plans already exist', data: { plan: existing } });

    const plan = await Plan.create({
      name: 'dev-paid-pack-' + Date.now(),
      displayName: 'Dev Paid Pack',
      description: 'Temporary dev-paid pack',
      priceINR: 19,
      tokens: 1000000,
      modelType: 'paid',
      features: ['Dev test tokens'],
      isActive: true,
      sortOrder: 99,
      limitations: { maxRequestsPerHour: 100, maxModelsPerRequest: 2, allowedModelTypes: ['free', 'paid'] }
    });

    res.status(201).json({ status: 'success', data: { plan } });
  } catch (err) {
    next(err);
  }
});
router.get('/:id', getPlan);
router.post('/:id/purchase', authenticateToken, purchasePlan);
router.post('/:id/create-order', authenticateToken, createOrder);
router.post('/:id/verify-payment', authenticateToken, verifyPayment);
router.post('/', authenticateToken, requireAdmin, createPlan);
router.put('/:id', authenticateToken, requireAdmin, updatePlan);

router.helpers = {
  verifyHmacTimingSafe,
  shouldUpgradeCurrentPlan,
  extractAllowedPlanFields
};

module.exports = router;
