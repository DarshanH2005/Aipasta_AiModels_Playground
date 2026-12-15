/**
 * Token Management Utility
 * Handles token calculations, pricing formatting, and selection validations.
 */

/**
 * Determine whether a model is free to use based on pricing or identifier.
 * @param {Object} model - The model object
 * @returns {boolean}
 */
export const isFreeModel = (model) => {
  if (!model || typeof model !== 'object') return false;
  if (typeof model.isFree === 'boolean') return model.isFree;
  if (model.free === true) return true;

  const pricing = model.pricing;
  if (pricing && typeof pricing === 'object') {
    const hasNumericPricing =
      pricing.input !== undefined ||
      pricing.output !== undefined ||
      pricing.prompt !== undefined ||
      pricing.completion !== undefined ||
      pricing.image !== undefined;

    if (hasNumericPricing) {
      const input = Number(pricing.input ?? pricing.prompt ?? 0) || 0;
      const output = Number(pricing.output ?? pricing.completion ?? 0) || 0;
      const image = Number(pricing.image ?? 0) || 0;
      return input === 0 && output === 0 && image === 0;
    }
  }

  const id = String(model.id || model.modelId || '').toLowerCase();
  return id.includes(':free') || id.endsWith('-free');
};

/**
 * Get coarse token cost per model.
 * @param {Object} model - The model object
 * @returns {number} - Token cost
 */
export const getModelTokenCost = (model) => {
  if (!model || typeof model !== 'object') return 10;

  const pricing = model.pricing;
  const hasPricing = Boolean(
    pricing &&
      typeof pricing === 'object' &&
      (pricing.input !== undefined ||
        pricing.output !== undefined ||
        pricing.prompt !== undefined ||
        pricing.completion !== undefined ||
        pricing.image !== undefined)
  );

  if (hasPricing) {
    const input = Number(pricing.input ?? pricing.prompt ?? 0) || 0;
    const output = Number(pricing.output ?? pricing.completion ?? 0) || 0;
    const image = Number(pricing.image ?? 0) || 0;
    if (input === 0 && output === 0 && image === 0) return 1;
    return 10;
  }

  if (model.isFree === true || model.free === true) return 1;
  if (model.isPaid === true || model.paid === true) return 10;
  return isFreeModel(model) ? 1 : 10;
};

/**
 * Format per-token USD price into a human-readable "/ 1M tokens" string.
 * Accepts either a per-token USD number or a model object.
 * @param {number|string|Object} pricePerTokenOrModel
 * @returns {string}
 */
export const formatModelPrice = (pricePerTokenOrModel) => {
  let rawPrice = pricePerTokenOrModel;

  if (pricePerTokenOrModel && typeof pricePerTokenOrModel === 'object') {
    if (isFreeModel(pricePerTokenOrModel)) return 'Free';
    rawPrice =
      pricePerTokenOrModel.pricing?.input ??
      pricePerTokenOrModel.pricing?.prompt ??
      pricePerTokenOrModel.input;
  }

  if (rawPrice === null || rawPrice === undefined || rawPrice === '') {
    return 'N/A';
  }

  const perToken = Number(rawPrice);
  if (!Number.isFinite(perToken) || perToken < 0) return 'N/A';
  if (perToken === 0) return 'Free';

  const perMillion = perToken * 1_000_000;
  if (perMillion >= 100) {
    return `$${perMillion.toFixed(0)} / 1M tokens`;
  }
  if (perMillion >= 0.01) {
    return `$${perMillion.toFixed(2)} / 1M tokens`;
  }
  return `$${perMillion.toFixed(4)} / 1M tokens`;
};

/**
 * Format model context window length into a compact label (e.g. 128K, 1M).
 * Accepts either a token count or a model object.
 * @param {number|Object} contextLengthOrModel
 * @returns {string}
 */
export const formatContextLength = (contextLengthOrModel) => {
  const rawLength =
    contextLengthOrModel && typeof contextLengthOrModel === 'object'
      ? contextLengthOrModel.limits?.contextLength ??
        contextLengthOrModel.contextLength ??
        contextLengthOrModel.context_length
      : contextLengthOrModel;

  const length = Number(rawLength);
  if (!Number.isFinite(length) || length <= 0) return 'N/A';

  if (length >= 1_000_000) {
    const millions = length / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
  }
  if (length >= 1_000) {
    return `${Math.round(length / 1_000)}K`;
  }
  return `${length}`;
};

/**
 * Calculate tokens needed for a set of models.
 * @param {Array} models - Array of selected models
 * @returns {number} - Total tokens needed
 */
export const calculateTokensNeeded = (models) => {
  if (!Array.isArray(models)) return 0;
  return models.reduce((total, model) => total + getModelTokenCost(model), 0);
};

/**
 * Check if user has sufficient tokens for the request.
 * @param {number} userCredits - User's current token balance
 * @param {Array} models - Array of selected models
 * @returns {boolean} - Whether user has enough tokens
 */
export const hasSufficientTokens = (userCredits, models) => {
  const available = Number(userCredits) || 0;
  const tokensNeeded = calculateTokensNeeded(models);
  return available >= tokensNeeded;
};

/**
 * Get token requirement details for UI display.
 * @param {number} userCredits - User's current token balance
 * @param {Array} models - Array of selected models
 * @returns {Object} - Token requirement details
 */
export const getTokenRequirements = (userCredits, models) => {
  const available = Number(userCredits) || 0;
  const tokensNeeded = calculateTokensNeeded(models);
  const hasEnough = available >= tokensNeeded;

  return {
    needed: tokensNeeded,
    available,
    sufficient: hasEnough,
    deficit: hasEnough ? 0 : tokensNeeded - available,
  };
};

/**
 * Calculate cost estimation in USD for models using per-token USD pricing.
 * @param {Array} models - Array of selected models
 * @param {number} estimatedTokens - Estimated tokens per side for the request
 * @returns {Object} - Cost breakdown
 */
export const calculateCostEstimation = (models, estimatedTokens = 1000) => {
  if (!Array.isArray(models)) {
    return { totalCost: 0, breakdown: [], tokensUsed: estimatedTokens };
  }

  const safeTokens = Number(estimatedTokens) || 0;
  let totalCost = 0;
  const breakdown = [];

  models.forEach((model) => {
    if (!model || typeof model !== 'object') return;
    const pricing = model.pricing;
    if (pricing && typeof pricing === 'object') {
      const inputRate = Number(pricing.input ?? pricing.prompt ?? 0) || 0;
      const outputRate = Number(pricing.output ?? pricing.completion ?? 0) || 0;
      const inputCost = inputRate * safeTokens;
      const outputCost = outputRate * safeTokens;
      const modelTotal = inputCost + outputCost;

      totalCost += modelTotal;
      breakdown.push({
        model: model.name || model.id || 'Unknown',
        inputCost,
        outputCost,
        total: modelTotal,
      });
    }
  });

  return {
    totalCost,
    breakdown,
    tokensUsed: safeTokens,
  };
};

/**
 * Format token count for display.
 * @param {number} tokens - Token count
 * @returns {string} - Formatted token display
 */
export const formatTokenDisplay = (tokens) => {
  const safeTokens = Number(tokens);
  if (!Number.isFinite(safeTokens)) return '0';
  if (safeTokens >= 1_000_000) {
    return `${(safeTokens / 1_000_000).toFixed(1)}M`;
  }
  if (safeTokens >= 1_000) {
    return `${(safeTokens / 1_000).toFixed(1)}K`;
  }
  return String(safeTokens);
};

/**
 * Validate model selection for token requirements.
 * @param {Array} models - Array of selected models
 * @param {number} userCredits - User's current token balance
 * @returns {Object} - Validation result
 */
export const validateModelSelection = (models, userCredits) => {
  if (!Array.isArray(models) || models.length === 0) {
    return {
      valid: false,
      error: 'No models selected',
    };
  }

  const available = Number(userCredits) || 0;
  if (available <= 0) {
    return {
      valid: false,
      error: 'No tokens remaining',
    };
  }

  const requirements = getTokenRequirements(available, models);

  if (!requirements.sufficient) {
    return {
      valid: false,
      error: `Insufficient tokens: need ${requirements.needed}, have ${requirements.available}`,
    };
  }

  return {
    valid: true,
    requirements,
  };
};
