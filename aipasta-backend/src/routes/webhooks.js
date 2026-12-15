const express = require('express');
const crypto = require('crypto');
const Razorpay = require('razorpay');
const WebhookEvent = require('../models/WebhookEvent');
const User = require('../models/User');
const Plan = require('../models/Plan');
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

function getRazorpayInstance() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return null;
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
  });
}

function shouldUpgradeCurrentPlan(currentPlanDoc, nextPlanDoc) {
  if (!nextPlanDoc) return false;
  if (!currentPlanDoc) return true;
  const currentRank = PLAN_TIER_RANK[currentPlanDoc.modelType] ?? 0;
  const nextRank = PLAN_TIER_RANK[nextPlanDoc.modelType] ?? 0;
  return nextRank >= currentRank;
}

function verifyWebhookSignature(rawBody, signature, secret) {
  try {
    if (!rawBody || !signature || !secret || typeof signature !== 'string') {
      return false;
    }

    const bodyBuffer = Buffer.isBuffer(rawBody)
      ? rawBody
      : typeof rawBody === 'string'
        ? Buffer.from(rawBody, 'utf8')
        : Buffer.from(JSON.stringify(rawBody), 'utf8');

    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(bodyBuffer)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    const providedBuf = Buffer.from(signature.trim(), 'utf8');

    if (expectedBuf.length !== providedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  } catch (error) {
    console.error('Signature verification error:', error.message);
    return false;
  }
}

async function logWebhookEvent(eventType, eventId, payload, extra = {}) {
  try {
    const logData = {
      provider: 'razorpay',
      eventType,
      eventId,
      payload,
      processed: false,
      ...extra
    };

    await WebhookEvent.findOneAndUpdate(
      { provider: 'razorpay', eventId },
      { $setOnInsert: logData },
      { upsert: true, new: true }
    );
  } catch (err) {
    console.warn('Failed to log webhook event:', err.message);
  }
}

async function processPaymentSuccess(payment, orderId) {
  const razorpay = getRazorpayInstance();
  if (!razorpay) {
    throw new Error('Razorpay instance not configured');
  }

  const order = await razorpay.orders.fetch(orderId);
  const planId = order?.notes?.planId;
  const userId = order?.notes?.userId;

  if (!planId || !userId) {
    throw new Error('Order missing planId/userId in notes');
  }

  const [plan, user] = await Promise.all([
    Plan.findById(planId),
    User.findById(userId).populate('currentPlan')
  ]);

  if (!plan || !user) {
    throw new Error('Plan or user not found');
  }

  const alreadyProcessed = user.planHistory &&
    user.planHistory.some((p) => p.paymentId === payment.id);

  if (alreadyProcessed) {
    return { status: 'already_processed' };
  }

  const paymentInfo = {
    amount: payment.amount / 100,
    paymentId: payment.id,
    status: payment.status,
    method: payment.method,
    processedAt: new Date()
  };

  await user.addTokens(plan.tokens, plan._id, paymentInfo);

  await Plan.findByIdAndUpdate(plan._id, {
    $inc: {
      totalPurchases: 1,
      totalRevenue: plan.priceINR
    }
  });

  if (shouldUpgradeCurrentPlan(user.currentPlan, plan)) {
    user.currentPlan = plan._id;
    await user.save();
  }

  return {
    status: 'success',
    tokensAdded: plan.tokens,
    newBalance: user.tokens.balance
  };
}

// @desc    Enhanced Razorpay webhook handler
// @route   POST /api/webhooks/razorpay
// @access  Public (Razorpay calls this)
const handleRazorpayWebhook = async (req, res) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET ||
      (process.env.NODE_ENV !== 'production' ? process.env.RAZORPAY_KEY_SECRET : null);

    if (!secret) {
      console.error('Webhook: RAZORPAY_WEBHOOK_SECRET not configured');
      return res.status(500).json({ error: 'Webhook secret not configured' });
    }

    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.rawBody || (Buffer.isBuffer(req.body) || typeof req.body === 'string' ? req.body : null);

    if (!rawBody) {
      console.error('Webhook: Missing raw request body');
      return res.status(400).json({ error: 'Missing raw request body' });
    }

    const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');

    if (!verifyWebhookSignature(bodyBuffer, signature, secret)) {
      console.warn('Webhook: Invalid signature');
      return res.status(400).json({ error: 'Invalid signature' });
    }

    let payload;
    try {
      payload = JSON.parse(bodyBuffer.toString('utf8'));
    } catch (e) {
      console.error('Webhook: Failed to parse JSON body');
      return res.status(400).json({ error: 'Invalid JSON payload' });
    }

    const event = payload.event;
    const paymentEntity = payload.payload?.payment?.entity;
    const orderEntity = payload.payload?.order?.entity;
    const refundEntity = payload.payload?.refund?.entity;
    const entityId = paymentEntity?.id || orderEntity?.id || refundEntity?.id;
    const eventId =
      req.headers['x-razorpay-event-id'] ||
      payload.id ||
      (entityId ? `${event}_${entityId}` : crypto.createHash('sha256').update(bodyBuffer).digest('hex'));

    await logWebhookEvent(event, eventId, payload, {
      signatureVerified: true,
      paymentId: paymentEntity?.id,
      orderId: orderEntity?.id || paymentEntity?.order_id
    });

    switch (event) {
      case 'payment.captured':
      case 'payment.authorized': {
        const payment = paymentEntity;
        if (!payment || !payment.id) {
          return res.status(400).json({ error: 'Payment entity missing' });
        }

        const orderId = payment.order_id;
        if (!orderId) {
          return res.status(400).json({ error: 'Order ID missing' });
        }

        const existingEvent = await WebhookEvent.findOne({
          paymentId: payment.id,
          processed: true
        });

        if (existingEvent) {
          return res.status(200).json({ status: 'already_processed' });
        }

        try {
          const result = await processPaymentSuccess(payment, orderId);

          await WebhookEvent.findOneAndUpdate(
            { provider: 'razorpay', eventId },
            {
              $set: {
                paymentId: payment.id,
                orderId,
                signatureVerified: true,
                processed: true,
                processedAt: new Date(),
                result
              }
            }
          );

          return res.status(200).json({ status: 'success', result });
        } catch (error) {
          console.error('Webhook: Payment processing failed:', error.message);

          await WebhookEvent.findOneAndUpdate(
            { provider: 'razorpay', eventId },
            {
              $set: {
                paymentId: payment.id,
                orderId,
                errorMessage: error.message
              },
              $inc: { attempts: 1 }
            }
          );

          return res.status(500).json({ error: 'Payment processing failed' });
        }
      }

      case 'payment.failed': {
        const payment = paymentEntity;
        if (payment) {
          await WebhookEvent.findOneAndUpdate(
            { provider: 'razorpay', eventId },
            {
              $set: {
                paymentId: payment.id,
                orderId: payment.order_id,
                signatureVerified: true,
                processed: true,
                processedAt: new Date(),
                errorMessage: payment.error_description || 'Payment failed',
                result: { status: 'failed', reason: payment.error_description }
              }
            }
          );
        }
        return res.status(200).json({ status: 'acknowledged' });
      }

      case 'order.paid': {
        return res.status(200).json({ status: 'acknowledged' });
      }

      case 'refund.created':
      case 'refund.processed': {
        const refund = refundEntity;
        if (refund) {
          await WebhookEvent.findOneAndUpdate(
            { provider: 'razorpay', eventId },
            {
              $set: {
                paymentId: refund.payment_id,
                signatureVerified: true,
                processed: true,
                processedAt: new Date(),
                result: { status: event, refundId: refund.id, amount: refund.amount }
              }
            }
          );
        }
        return res.status(200).json({ status: 'acknowledged' });
      }

      default: {
        return res.status(200).json({ status: 'ignored' });
      }
    }
  } catch (error) {
    console.error('Webhook: Unexpected error:', error.message);
    return res.status(500).json({ error: 'Webhook processing error' });
  }
};

// @desc    Get webhook events for debugging (admin only)
// @route   GET /api/webhooks/razorpay/events
// @access  Private (Admin)
const getWebhookEvents = async (req, res, next) => {
  try {
    const { processed, paymentId } = req.query;
    const limitNum = Math.max(1, Math.min(200, parseInt(req.query.limit, 10) || 50));

    const query = { provider: 'razorpay' };
    if (processed !== undefined) {
      query.processed = processed === 'true';
    }
    if (paymentId) {
      query.paymentId = String(paymentId);
    }

    const events = await WebhookEvent.find(query)
      .sort({ createdAt: -1 })
      .limit(limitNum);

    res.status(200).json({
      status: 'success',
      results: events.length,
      data: { events }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Manually retry a failed webhook event (admin only)
// @route   POST /api/webhooks/razorpay/retry/:eventId
// @access  Private (Admin)
const retryWebhookEvent = async (req, res, next) => {
  try {
    const { eventId } = req.params;

    const event = await WebhookEvent.findOne({
      provider: 'razorpay',
      eventId
    });

    if (!event) {
      return next(new AppError('Webhook event not found', 404));
    }

    if (event.processed) {
      return res.status(400).json({
        status: 'error',
        message: 'Event already processed successfully'
      });
    }

    const payload = event.payload;
    if (payload && (payload.event === 'payment.captured' || payload.event === 'payment.authorized')) {
      const payment = payload.payload?.payment?.entity;
      const orderId = payment?.order_id;

      if (payment && orderId) {
        try {
          const result = await processPaymentSuccess(payment, orderId);

          await WebhookEvent.findByIdAndUpdate(event._id, {
            $set: {
              processed: true,
              processedAt: new Date(),
              lastRetryAt: new Date(),
              errorMessage: null,
              result
            },
            $inc: { retryCount: 1 }
          });

          return res.status(200).json({
            status: 'success',
            message: 'Event processed successfully',
            data: { result }
          });
        } catch (error) {
          await WebhookEvent.findByIdAndUpdate(event._id, {
            $set: {
              errorMessage: error.message,
              lastRetryAt: new Date()
            },
            $inc: { retryCount: 1 }
          });

          return next(new AppError(`Retry failed: ${error.message}`, 500));
        }
      }
    }

    return next(new AppError('Event type not supported for retry', 400));
  } catch (error) {
    next(error);
  }
};

// Routes
router.post('/razorpay', express.raw({ type: 'application/json' }), handleRazorpayWebhook);
router.get('/razorpay/events', authenticateToken, requireAdmin, getWebhookEvents);
router.post('/razorpay/retry/:eventId', authenticateToken, requireAdmin, retryWebhookEvent);

router.helpers = {
  verifyWebhookSignature,
  shouldUpgradeCurrentPlan
};

module.exports = router;
