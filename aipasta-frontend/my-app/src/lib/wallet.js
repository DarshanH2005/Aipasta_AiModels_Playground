// Tokenized Wallet Management System
// Client-side wallet helper using integer model-tokens and per-token USD pricing

const WALLET_STORAGE_KEY = 'ai_pasta_wallet';
const INITIAL_TOKENS = 10000;

// Token value assumption (used to convert currency model pricing -> tokens)
// Assumption: 1 token == $0.001 USD => $1 == 1000 tokens
const TOKEN_VALUE_USD = 0.001;

const createDefaultWalletState = () => ({
  tokens: INITIAL_TOKENS,
  totalTokensSpent: 0,
  totalRequests: 0,
  transactions: [],
  lastUpdated: new Date().toISOString(),
});

// Transaction types
export const TRANSACTION_TYPES = {
  DEDUCT: 'deduct',
  REFUND: 'refund',
  TOPUP: 'topup',
};

const hasLocalStorage = () =>
  typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

// Get wallet state from localStorage
export const getWalletState = () => {
  if (!hasLocalStorage()) {
    return createDefaultWalletState();
  }

  try {
    const stored = window.localStorage.getItem(WALLET_STORAGE_KEY);
    if (!stored) {
      const initialState = createDefaultWalletState();
      window.localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(initialState));
      return initialState;
    }

    const parsed = JSON.parse(stored);
    if (!parsed || typeof parsed !== 'object') {
      return createDefaultWalletState();
    }

    return {
      ...createDefaultWalletState(),
      ...parsed,
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    };
  } catch (error) {
    console.error('Error reading wallet state:', error);
    return createDefaultWalletState();
  }
};

// Save wallet state to localStorage
export const saveWalletState = (walletState) => {
  if (!hasLocalStorage() || !walletState || typeof walletState !== 'object') return;
  try {
    const nextState = {
      ...walletState,
      lastUpdated: new Date().toISOString(),
    };
    window.localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(nextState));
  } catch (error) {
    console.error('Error saving wallet state:', error);
  }
};

// Add a transaction to the wallet (token amounts)
export const addTransaction = (type, tokenAmount, description, metadata = {}) => {
  const walletState = getWalletState();

  const amount = parseInt(tokenAmount, 10) || 0;
  const transaction = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
    type,
    amount,
    description,
    metadata,
    timestamp: new Date().toISOString(),
  };

  switch (type) {
    case TRANSACTION_TYPES.DEDUCT:
      walletState.tokens = Math.max(0, (walletState.tokens || 0) - amount);
      walletState.totalTokensSpent = (walletState.totalTokensSpent || 0) + amount;
      if (metadata?.isRequest) {
        walletState.totalRequests = (walletState.totalRequests || 0) + 1;
      }
      break;
    case TRANSACTION_TYPES.REFUND:
    case TRANSACTION_TYPES.TOPUP:
      walletState.tokens = (walletState.tokens || 0) + amount;
      break;
    default:
      break;
  }

  walletState.transactions = Array.isArray(walletState.transactions)
    ? walletState.transactions
    : [];
  walletState.transactions.unshift(transaction);
  if (walletState.transactions.length > 100) {
    walletState.transactions = walletState.transactions.slice(0, 100);
  }

  saveWalletState(walletState);
  return transaction;
};

// Check if sufficient token balance exists
export const hasSufficientBalance = (tokenAmount) => {
  const walletState = getWalletState();
  const amount =
    typeof tokenAmount === 'number'
      ? tokenAmount
      : parseInt(tokenAmount, 10) || 0;
  return (walletState.tokens || 0) >= amount;
};

// Token/Cost utilities
export const calculateTokenCount = (text) => {
  if (!text || typeof text !== 'string') return 0;
  return Math.ceil(text.length / 4);
};

// Convert USD amount to tokens using TOKEN_VALUE_USD
export const currencyToTokens = (usdAmount) => {
  const numeric = Number(usdAmount);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.ceil(numeric / TOKEN_VALUE_USD);
};

export const tokensToCurrency = (tokens) => {
  const numeric = Number(tokens);
  if (!Number.isFinite(numeric)) return 0;
  return numeric * TOKEN_VALUE_USD;
};

// Calculate text cost using per-token USD pricing
export const calculateTextCost = (model, inputText = '', estimatedOutputTokens = 100) => {
  const inputTokens = calculateTokenCount(inputText);
  const safeOutputTokens = Math.max(0, Number(estimatedOutputTokens) || 0);
  const inputRate = Number(model?.pricing?.input ?? model?.pricing?.prompt ?? 0) || 0;
  const outputRate = Number(model?.pricing?.output ?? model?.pricing?.completion ?? 0) || 0;

  const inputCostUsd = inputTokens * inputRate;
  const outputCostUsd = safeOutputTokens * outputRate;
  const totalCostUsd = inputCostUsd + outputCostUsd;
  const totalCostTokens = currencyToTokens(totalCostUsd);

  return {
    inputTokens,
    outputTokens: safeOutputTokens,
    inputCostUsd,
    outputCostUsd,
    totalCostUsd,
    totalCostTokens,
  };
};

// Calculate actual cost after response completion with real token counts (per-token USD pricing)
export const calculateActualTextCost = (model, inputTokens = 0, outputTokens = 0) => {
  const safeInputTokens = Math.max(0, Number(inputTokens) || 0);
  const safeOutputTokens = Math.max(0, Number(outputTokens) || 0);
  const inputRate = Number(model?.pricing?.input ?? model?.pricing?.prompt ?? 0) || 0;
  const outputRate = Number(model?.pricing?.output ?? model?.pricing?.completion ?? 0) || 0;

  const inputCostUsd = safeInputTokens * inputRate;
  const outputCostUsd = safeOutputTokens * outputRate;
  const totalCostUsd = inputCostUsd + outputCostUsd;
  const totalCostTokens = currencyToTokens(totalCostUsd);

  return {
    inputTokens: safeInputTokens,
    outputTokens: safeOutputTokens,
    inputCostUsd,
    outputCostUsd,
    totalCostUsd,
    totalCostTokens,
  };
};

export const calculateImageCost = (model, imageCount = 1) => {
  const imageRate = Number(model?.pricing?.image ?? 0) || 0;
  if (!model?.capabilities?.image || imageRate <= 0) {
    return { imageCostUsd: 0, imageCount: 0, imageCostTokens: 0 };
  }

  const safeCount = Math.max(0, Number(imageCount) || 0);
  const imageCostUsd = safeCount * imageRate;
  return {
    imageCostUsd,
    imageCount: safeCount,
    imageCostTokens: currencyToTokens(imageCostUsd),
  };
};

export const calculateAudioCost = (model, audioDurationMinutes = 1) => {
  const audioRate = Number(model?.pricing?.audio ?? 0) || 0;
  if (!model?.capabilities?.audio || audioRate <= 0) {
    return { audioCostUsd: 0, audioDuration: 0, audioCostTokens: 0 };
  }

  const safeMinutes = Math.max(0, Number(audioDurationMinutes) || 0);
  const audioCostUsd = safeMinutes * audioRate;
  return {
    audioCostUsd,
    audioDuration: safeMinutes,
    audioCostTokens: currencyToTokens(audioCostUsd),
  };
};

// calculateTotalRequestCost: supports two signatures for backward-compatibility
// 1) (model, inputText, files)
// 2) (inputText, selectedModelsArray) -> sums costs across selected models
export const calculateTotalRequestCost = (a, b, c = []) => {
  // Signature (inputText, selectedModelsArray)
  if (typeof a === 'string' && Array.isArray(b)) {
    const inputText = a;
    const models = b;
    let totalUsd = 0;
    let totalTokens = 0;
    models.forEach((model) => {
      if (!model) return;
      const cost = calculateTextCost(model, inputText, 150);
      totalUsd += cost.totalCostUsd || 0;
      totalTokens += cost.totalCostTokens || 0;
    });
    return { totalCostUsd: totalUsd, totalCostTokens: totalTokens };
  }

  // Signature (model, inputText, files)
  const model = a || null;
  const inputText = typeof b === 'string' ? b : '';
  const files = Array.isArray(c) ? c : [];

  const textCost = calculateTextCost(model, inputText);
  let imageCostUsd = 0;
  let imageCount = 0;
  let audioCostUsd = 0;
  let audioDuration = 0;

  files.forEach((file) => {
    const fileType = file?.type || file?.file?.type || '';
    const fileSize = Number(file?.size ?? file?.file?.size ?? 0) || 0;

    if (fileType.startsWith('image/')) {
      const imgCost = calculateImageCost(model, 1);
      imageCostUsd += imgCost.imageCostUsd;
      imageCount += 1;
    } else if (fileType.startsWith('audio/')) {
      const estimatedMinutes = Math.max(1, Math.ceil(fileSize / (1024 * 1024 * 2)));
      const audCost = calculateAudioCost(model, estimatedMinutes);
      audioCostUsd += audCost.audioCostUsd;
      audioDuration += estimatedMinutes;
    }
  });

  const totalUsd = (textCost.totalCostUsd || 0) + imageCostUsd + audioCostUsd;
  const totalTokens = currencyToTokens(totalUsd);

  return {
    ...textCost,
    imageCostUsd,
    imageCount,
    audioCostUsd,
    audioDuration,
    totalCostUsd: totalUsd,
    totalCostTokens: totalTokens,
  };
};

// Wallet actions (token amounts)
export const deductCost = (tokenAmount, description = 'Request deduction', metadata = {}) => {
  return addTransaction(TRANSACTION_TYPES.DEDUCT, tokenAmount, description, {
    ...metadata,
    isRequest: true,
  });
};

export const refundCost = (tokenAmount, description = 'Refund', metadata = {}) => {
  return addTransaction(TRANSACTION_TYPES.REFUND, tokenAmount, description, metadata);
};

export const topUpWallet = (tokenAmount, description = 'Wallet top-up') => {
  return addTransaction(TRANSACTION_TYPES.TOPUP, tokenAmount, description);
};

// Reset wallet (for testing/demo purposes)
export const resetWallet = () => {
  if (hasLocalStorage()) {
    try {
      window.localStorage.removeItem(WALLET_STORAGE_KEY);
    } catch (error) {
      console.error('Error resetting wallet:', error);
    }
  }
  return getWalletState();
};

// Formatting helpers
export const formatTokens = (tokens) => {
  const t = parseInt(tokens, 10) || 0;
  return `${t.toLocaleString()} TOK`;
};

// Keep legacy export for formatCurrency (handles numeric USD or { usd } objects safely)
export const formatCurrency = (amountUsd) => {
  const raw = amountUsd && typeof amountUsd === 'object' ? amountUsd.usd : amountUsd;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return '$0.00';
  if (num < 0.0001) return `$${num.toFixed(6)}`;
  return `$${num.toFixed(4)}`;
};
