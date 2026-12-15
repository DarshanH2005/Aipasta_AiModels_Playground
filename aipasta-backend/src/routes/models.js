const express = require('express');
const AIModel = require('../models/AIModel');
const Plan = require('../models/Plan');
const { AppError } = require('../middleware/errorHandler');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const { validateModelsPagination } = require('../middleware/validation');
const OpenRouterService = require('../services/openRouterService');
const HuggingFaceService = require('../services/huggingFaceService');

const router = express.Router();

const openRouterService = new OpenRouterService(process.env.OPENROUTER_API_KEY);
const huggingFaceService = new HuggingFaceService(process.env.HUGGINGFACE_API_KEY);

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getCacheTtlMs = () => {
  const minutes = parseInt(process.env.CACHE_DURATION_MINUTES, 10) || 30;
  return minutes * 60 * 1000;
};

const modelsCache = {
  data: null,
  timestamp: null
};

const getModelsWithCache = async () => {
  const now = Date.now();
  const ttl = getCacheTtlMs();

  if (modelsCache.data && modelsCache.timestamp && (now - modelsCache.timestamp) < ttl) {
    return { models: modelsCache.data, cached: true };
  }

  try {
    const openRouterModels = await openRouterService.getModels();
    modelsCache.data = openRouterModels;
    modelsCache.timestamp = now;
    return { models: openRouterModels, cached: false };
  } catch (error) {
    console.warn('OpenRouter getModels fallback to database:', error.message);
    const dbModels = await AIModel.find({ isAvailable: true }).lean();
    return { models: dbModels, cached: false };
  }
};

const resolvePlanForUser = async (user) => {
  if (!user || !user.currentPlan) return null;
  if (typeof user.currentPlan === 'object' && user.currentPlan.modelType) {
    return user.currentPlan;
  }
  return Plan.findById(user.currentPlan).lean();
};

const determineModelType = (model) => {
  const inputP = Number(model.pricing?.input);
  const outputP = Number(model.pricing?.output);
  const imageP = Number(model.pricing?.image) || 0;
  const lowerId = String(model.modelId || '').toLowerCase();
  const isFree = Boolean(
    model.isFree ||
    (Number.isFinite(inputP) && Number.isFinite(outputP) && inputP === 0 && outputP === 0 && imageP === 0) ||
    lowerId === 'openrouter/free' ||
    lowerId.endsWith(':free') ||
    lowerId.endsWith('/free')
  );
  return isFree ? 'free' : 'paid';
};

const getSortableInputPrice = (model) => {
  const p = Number(model.pricing?.input);
  if (!Number.isFinite(p) || p < 0) return Number.MAX_SAFE_INTEGER;
  return p;
};

// @desc    Get all available models
// @route   GET /api/models
// @access  Public (with optional auth for user-specific features)
const getAllModels = async (req, res, next) => {
  try {
    const {
      page = 1,
      limit = 500,
      provider,
      category,
      search,
      sort = 'popularity',
      minPrice,
      maxPrice,
      capabilities
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(1000, parseInt(limit, 10) || 500));

    const { models: availableModels } = await getModelsWithCache();

    if (!availableModels || availableModels.length === 0) {
      return res.status(200).json({
        status: 'success',
        results: 0,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: 0,
          totalPages: 0,
          hasNext: false,
          hasPrev: false
        },
        data: {
          models: []
        }
      });
    }

    let filteredModels = [...availableModels];

    if (provider) {
      const providerRegex = new RegExp(escapeRegExp(provider), 'i');
      filteredModels = filteredModels.filter((model) =>
        providerRegex.test(model.provider || '')
      );
    }

    if (category && category !== 'all') {
      const normalizedCategory = String(category).trim().toLowerCase();
      filteredModels = filteredModels.filter((model) =>
        String(model.category || '').toLowerCase() === normalizedCategory
      );
    }

    if (search) {
      const searchRegex = new RegExp(escapeRegExp(search), 'i');
      filteredModels = filteredModels.filter((model) =>
        searchRegex.test(model.name || '') ||
        searchRegex.test(model.modelId || '') ||
        searchRegex.test(model.description || '')
      );
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      const minVal = minPrice !== undefined ? parseFloat(minPrice) : null;
      const maxVal = maxPrice !== undefined ? parseFloat(maxPrice) : null;
      filteredModels = filteredModels.filter((model) => {
        const price = model.pricing?.input || 0;
        if (minVal !== null && !Number.isNaN(minVal) && price < minVal) return false;
        if (maxVal !== null && !Number.isNaN(maxVal) && price > maxVal) return false;
        return true;
      });
    }

    if (capabilities) {
      const capabilityArray = String(capabilities).split(',').map((c) => c.trim()).filter(Boolean);
      filteredModels = filteredModels.filter((model) =>
        capabilityArray.every((capability) => model.capabilities && model.capabilities[capability] === true)
      );
    }

    switch (sort) {
      case 'popularity':
        filteredModels.sort((a, b) => getSortableInputPrice(a) - getSortableInputPrice(b));
        break;
      case 'price_low':
        filteredModels.sort((a, b) => getSortableInputPrice(a) - getSortableInputPrice(b));
        break;
      case 'price_high':
        filteredModels.sort((a, b) => (b.pricing?.input || 0) - (a.pricing?.input || 0));
        break;
      case 'name':
        filteredModels.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        break;
      case 'newest':
        break;
      default: {
        const preferredFreeModels = [
          'openrouter/free',
          'google/gemma-4-31b-it:free',
          'google/gemma-4-26b-a4b-it:free',
          'nvidia/nemotron-3.5-lightning:free',
          'z-ai/glm-5.3:free',
          'liquid/lfm-3-1.7b:free'
        ];

        filteredModels.sort((a, b) => {
          const aFree = determineModelType(a) === 'free';
          const bFree = determineModelType(b) === 'free';

          if (aFree && !bFree) return -1;
          if (!aFree && bFree) return 1;

          const aPreferred = preferredFreeModels.indexOf(a.modelId);
          const bPreferred = preferredFreeModels.indexOf(b.modelId);

          if (aPreferred !== -1 && bPreferred === -1) return -1;
          if (aPreferred === -1 && bPreferred !== -1) return 1;
          if (aPreferred !== -1 && bPreferred !== -1) return aPreferred - bPreferred;

          return getSortableInputPrice(a) - getSortableInputPrice(b);
        });
      }
    }

    const total = filteredModels.length;
    const skip = (pageNum - 1) * limitNum;
    const paginatedModels = filteredModels.slice(skip, skip + limitNum);
    const totalPages = Math.ceil(total / limitNum);

    const resolvedPlan = req.user ? await resolvePlanForUser(req.user) : null;

    const formattedModels = paginatedModels.map((model) => {
      const modelObj = { ...model };
      modelObj.id = model.modelId;

      if (req.user) {
        const modelType = determineModelType(model);
        modelObj.isFavorite = req.user.preferences?.favoriteModels?.includes(model.modelId) || false;
        modelObj.canUse = typeof req.user.canUseModel === 'function'
          ? req.user.canUseModel(modelType, resolvedPlan)
          : modelType === 'free';
      } else {
        modelObj.isFavorite = false;
        modelObj.canUse = true;
      }

      return modelObj;
    });

    res.status(200).json({
      status: 'success',
      results: formattedModels.length,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages,
        hasNext: pageNum < totalPages,
        hasPrev: pageNum > 1
      },
      data: {
        models: formattedModels
      }
    });
  } catch (error) {
    console.error('❌ Error fetching models:', error.message);
    next(error);
  }
};

// @desc    Get models count only (fast endpoint)
// @route   GET /api/models/count
// @access  Public
const getModelsCount = async (req, res, next) => {
  try {
    const { models, cached } = await getModelsWithCache();

    res.status(200).json({
      status: 'success',
      data: {
        total: models?.length || 0,
        cached
      }
    });
  } catch (error) {
    console.error('❌ Error getting models count:', error.message);
    next(error);
  }
};

// @desc    Get model by ID
// @route   GET /api/models/:modelId(*)
// @access  Public
const getModelById = async (req, res, next) => {
  try {
    const rawModelId = req.params.modelId || '';
    const modelId = decodeURIComponent(rawModelId);

    if (!modelId) {
      return next(new AppError('Model ID is required', 400));
    }

    let model = await AIModel.findOne({ modelId });

    if (!model) {
      let providerModel = null;
      const { models } = await getModelsWithCache();
      providerModel = (models || []).find((m) => m.modelId === modelId) || null;

      if (!providerModel) {
        try {
          providerModel = await huggingFaceService.getModelInfo(modelId);
        } catch {
          providerModel = null;
        }
      }

      if (!providerModel) {
        return next(new AppError('Model not found', 404));
      }

      model = providerModel;
    }

    const modelData = model.toObject ? model.toObject() : { ...model };
    modelData.id = modelData.modelId;

    if (req.user) {
      const resolvedPlan = await resolvePlanForUser(req.user);
      const modelType = determineModelType(modelData);
      modelData.isFavorite = req.user.preferences?.favoriteModels?.includes(modelId) || false;
      modelData.canUse = typeof req.user.canUseModel === 'function'
        ? req.user.canUseModel(modelType, resolvedPlan)
        : modelType === 'free';
    } else {
      modelData.isFavorite = false;
      modelData.canUse = true;
    }

    res.status(200).json({
      status: 'success',
      data: {
        model: modelData
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get models by category
// @route   GET /api/models/category/:category
// @access  Public
const getModelsByCategory = async (req, res, next) => {
  try {
    const { category } = req.params;
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 20));

    const validCategories = ['text-only', 'multimodal', 'code', 'image', 'audio', 'specialized'];
    if (!validCategories.includes(category)) {
      return next(new AppError('Invalid category', 400));
    }

    const skip = (pageNum - 1) * limitNum;
    const [models, total] = await Promise.all([
      AIModel.find({ category })
        .sort({ 'metadata.popularity.usage': -1 })
        .skip(skip)
        .limit(limitNum),
      AIModel.countDocuments({ category })
    ]);

    const totalPages = Math.ceil(total / limitNum);

    res.status(200).json({
      status: 'success',
      results: models.length,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages
      },
      data: {
        models
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get available providers
// @route   GET /api/models/providers
// @access  Public
const getProviders = async (req, res, next) => {
  try {
    const providers = await AIModel.aggregate([
      {
        $group: {
          _id: '$provider',
          count: { $sum: 1 },
          categories: { $addToSet: '$category' },
          avgPrice: { $avg: '$pricing.input' },
          minPrice: { $min: '$pricing.input' },
          maxPrice: { $max: '$pricing.input' }
        }
      },
      {
        $sort: { count: -1 }
      }
    ]);

    res.status(200).json({
      status: 'success',
      data: {
        providers: providers.map((provider) => ({
          name: provider._id,
          modelCount: provider.count,
          categories: provider.categories,
          pricing: {
            average: provider.avgPrice,
            min: provider.minPrice,
            max: provider.maxPrice
          }
        }))
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get model categories with stats
// @route   GET /api/models/categories
// @access  Public
const getCategories = async (req, res, next) => {
  try {
    const categories = await AIModel.aggregate([
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
          providers: { $addToSet: '$provider' },
          avgPrice: { $avg: '$pricing.input' },
          popularModels: {
            $push: {
              modelId: '$modelId',
              name: '$name',
              usage: '$metadata.popularity.usage'
            }
          }
        }
      },
      {
        $addFields: {
          popularModels: {
            $slice: [
              { $sortArray: { input: '$popularModels', sortBy: { usage: -1 } } },
              3
            ]
          }
        }
      },
      {
        $sort: { count: -1 }
      }
    ]);

    res.status(200).json({
      status: 'success',
      data: {
        categories: categories.map((category) => ({
          name: category._id,
          modelCount: category.count,
          providers: category.providers,
          avgPrice: category.avgPrice,
          popularModels: category.popularModels.map((model) => ({
            modelId: model.modelId,
            name: model.name
          }))
        }))
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Sync models from providers
// @route   POST /api/models/sync
// @access  Private (Admin only)
const syncModels = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return next(new AppError('Admin access required', 403));
    }

    const results = {
      openRouter: { added: 0, updated: 0, errors: 0 },
      huggingFace: { added: 0, updated: 0, errors: 0 }
    };

    const nextCacheExpiry = new Date(Date.now() + getCacheTtlMs());
    const now = new Date();

    try {
      const openRouterModels = await openRouterService.getModels();

      for (const modelData of openRouterModels) {
        try {
          const payload = {
            ...modelData,
            lastUpdated: now,
            cacheExpiry: nextCacheExpiry
          };
          const existingModel = await AIModel.findOne({ modelId: modelData.modelId });

          if (existingModel) {
            await AIModel.findOneAndUpdate(
              { modelId: modelData.modelId },
              { $set: payload },
              { new: true }
            );
            results.openRouter.updated++;
          } else {
            await AIModel.create(payload);
            results.openRouter.added++;
          }
        } catch (error) {
          console.error(`Error syncing OpenRouter model ${modelData.modelId}:`, error.message);
          results.openRouter.errors++;
        }
      }
    } catch (error) {
      console.error('Error fetching OpenRouter models during sync:', error.message);
    }

    try {
      const huggingFaceModels = await huggingFaceService.getModels();

      for (const modelData of huggingFaceModels) {
        try {
          const payload = {
            ...modelData,
            lastUpdated: now,
            cacheExpiry: nextCacheExpiry
          };
          const existingModel = await AIModel.findOne({ modelId: modelData.modelId });

          if (existingModel) {
            await AIModel.findOneAndUpdate(
              { modelId: modelData.modelId },
              { $set: payload },
              { new: true }
            );
            results.huggingFace.updated++;
          } else {
            await AIModel.create(payload);
            results.huggingFace.added++;
          }
        } catch (error) {
          console.error(`Error syncing HuggingFace model ${modelData.modelId}:`, error.message);
          results.huggingFace.errors++;
        }
      }
    } catch (error) {
      console.error('Error fetching HuggingFace models during sync:', error.message);
    }

    modelsCache.data = null;
    modelsCache.timestamp = null;

    res.status(200).json({
      status: 'success',
      message: 'Model sync completed',
      data: {
        results
      }
    });
  } catch (error) {
    next(error);
  }
};

// Routes (fixed routes BEFORE wildcard :modelId(*))
router.get('/', validateModelsPagination, getAllModels);
router.get('/count', getModelsCount);
router.get('/providers', getProviders);
router.get('/categories', getCategories);
router.get('/category/:category', validateModelsPagination, getModelsByCategory);
router.post('/sync', authenticateToken, requireAdmin, syncModels);
router.get('/:modelId(*)', getModelById);

router.escapeRegExp = escapeRegExp;

module.exports = router;
