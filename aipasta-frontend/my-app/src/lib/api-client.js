// Frontend API utilities for communicating with the backend
import { logAPIError, startTimer, endTimer } from './error-logger.js';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== 'undefined' && window.location.hostname === 'localhost'
    ? 'http://localhost:5000'
    : '');

// Helper to build API URLs safely using API_BASE or fallback to window.location.origin
export function buildApiUrl(path) {
  const safePath = path.startsWith('/') ? path : `/${path}`;
  if (API_BASE) {
    try {
      return new URL(safePath, API_BASE).toString();
    } catch (err) {
      console.warn('buildApiUrl: API_BASE invalid, falling back to origin', API_BASE, err?.message);
    }
  }

  const origin =
    typeof window !== 'undefined' && window.location && window.location.origin
      ? window.location.origin
      : 'http://localhost:3000';
  return new URL(safePath, origin).toString();
}

function isLocalSessionId(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') return true;
  const trimmed = sessionId.trim();
  return (
    trimmed.length === 0 ||
    trimmed === 'local_fallback' ||
    trimmed.startsWith('local_session_')
  );
}

function resolveSessionId(sessionOrId) {
  if (!sessionOrId) return null;
  if (typeof sessionOrId === 'string') return sessionOrId.trim() || null;
  if (typeof sessionOrId === 'object') {
    return sessionOrId._id || sessionOrId.id || sessionOrId.sessionId || null;
  }
  return null;
}

function dispatchUserUpdated(payload) {
  if (typeof window === 'undefined' || !payload || typeof payload !== 'object') return;
  try {
    const returnedUser = payload?.data?.user || payload?.user || payload?.userSummary || null;
    if (returnedUser && typeof returnedUser === 'object') {
      window.dispatchEvent(new CustomEvent('aiPasta:userUpdated', { detail: returnedUser }));
    }
  } catch {
    // Non-fatal if CustomEvent cannot be dispatched
  }
}

function normalizeSession(session) {
  if (!session || typeof session !== 'object') return session;
  const resolvedId = session.id || session._id || session.sessionId;
  return {
    ...session,
    ...(resolvedId ? { id: resolvedId } : {}),
  };
}

function normalizeModel(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id || raw.modelId || '';
  if (!id || typeof id !== 'string') return null;

  const modelId = raw.modelId || id;
  const pricingInput = Number(raw.pricing?.input ?? raw.pricing?.prompt ?? 0) || 0;
  const pricingOutput = Number(raw.pricing?.output ?? raw.pricing?.completion ?? 0) || 0;
  const pricingImage = Number(raw.pricing?.image ?? 0) || 0;
  const pricingAudio = Number(raw.pricing?.audio ?? 0) || 0;

  const isFree =
    typeof raw.isFree === 'boolean'
      ? raw.isFree
      : (pricingInput === 0 && pricingOutput === 0 && pricingImage === 0) ||
        id.toLowerCase().includes(':free');

  const maxTokens =
    Number(raw.limits?.maxTokens ?? raw.maxTokens ?? 4096) || 4096;
  const contextLength =
    Number(raw.limits?.contextLength ?? raw.contextLength ?? raw.context_length ?? 4096) || 4096;

  return {
    ...raw,
    id,
    modelId,
    name: raw.name || id.split('/').pop() || id,
    provider: raw.provider || 'OpenRouter',
    description: raw.description || `${raw.name || id} via ${raw.provider || 'OpenRouter'}`,
    category: raw.category || (raw.capabilities?.image ? 'multimodal' : 'text-only'),
    capabilities: {
      text: raw.capabilities?.text !== false,
      image: Boolean(raw.capabilities?.image),
      audio: Boolean(raw.capabilities?.audio),
      video: Boolean(raw.capabilities?.video),
      code: Boolean(raw.capabilities?.code),
      function_calling: Boolean(raw.capabilities?.function_calling),
    },
    pricing: {
      input: pricingInput,
      output: pricingOutput,
      image: pricingImage,
      audio: pricingAudio,
    },
    limits: {
      ...(raw.limits && typeof raw.limits === 'object' ? raw.limits : {}),
      maxTokens,
      contextLength,
    },
    maxTokens,
    contextLength,
    isFree,
    canUse: typeof raw.canUse === 'boolean' ? raw.canUse : true,
    isFavorite: Boolean(raw.isFavorite),
  };
}

function normalizeApiError({
  status = null,
  code = null,
  message = '',
  requiredPlan = null,
  provider = null,
  raw = null,
  isNetworkError = false,
  isAbortError = false,
} = {}) {
  const msgStr = typeof message === 'string' && message.trim() ? message.trim() : '';
  const lower = msgStr.toLowerCase();

  if (isAbortError || code === 'ABORTED') {
    return {
      code: 'ABORTED',
      message: msgStr || 'Request was cancelled.',
      requiredPlan: null,
      provider: null,
      status,
      raw,
    };
  }

  if (isNetworkError || code === 'BACKEND_OFFLINE') {
    return {
      code: 'BACKEND_OFFLINE',
      message:
        msgStr ||
        'Backend is currently offline. Please check if the backend server is running and try again.',
      requiredPlan: null,
      provider: null,
      status,
      raw,
    };
  }

  if (
    code === 'PAYWALL' ||
    (status === 403 &&
      (Boolean(requiredPlan) ||
        lower.includes('requires subscription') ||
        lower.includes('requires a suitable plan') ||
        lower.includes('access denied') ||
        lower.includes('upgrade')))
  ) {
    return {
      code: 'PAYWALL',
      message: msgStr || 'Access denied - this model requires an upgraded plan.',
      requiredPlan: requiredPlan || 'pro',
      provider: null,
      status,
      raw,
    };
  }

  if (
    code === 'INSUFFICIENT_TOKENS' ||
    code === 'INSUFFICIENT_CREDITS' ||
    status === 402 ||
    lower.includes('insufficient tokens') ||
    lower.includes('insufficient credits')
  ) {
    return {
      code: 'INSUFFICIENT_TOKENS',
      message: msgStr || 'Insufficient tokens for this request.',
      requiredPlan: null,
      provider: null,
      status,
      raw,
    };
  }

  if (
    code === 'RATE_LIMIT' ||
    code === 'RATE_LIMITED' ||
    code === 'RATE_LIMIT_EXCEEDED' ||
    status === 429 ||
    lower.includes('rate limit') ||
    lower.includes('rate-limit') ||
    lower.includes('too many requests')
  ) {
    return {
      code: 'RATE_LIMIT',
      message: msgStr || 'Rate limit exceeded. Please wait a moment and try again.',
      requiredPlan: null,
      provider: provider || null,
      status,
      raw,
    };
  }

  if (code === 'PROVIDER_ERROR' || status === 502 || status === 503) {
    return {
      code: 'PROVIDER_ERROR',
      message: msgStr || 'AI provider temporarily unavailable. Please try again.',
      requiredPlan: null,
      provider: provider || null,
      status,
      raw,
    };
  }

  if (code === 'VALIDATION_ERROR' || status === 400) {
    return {
      code: 'VALIDATION_ERROR',
      message: msgStr || 'Invalid request. Please check your input.',
      requiredPlan: null,
      provider: null,
      status,
      raw,
    };
  }

  if (code === 'AUTHENTICATION_REQUIRED' || status === 401) {
    return {
      code: 'AUTHENTICATION_REQUIRED',
      message: msgStr || 'Please log in to continue.',
      requiredPlan: null,
      provider: null,
      status,
      raw,
    };
  }

  return {
    code: code || (status && status >= 500 ? 'SERVER_ERROR' : 'UNKNOWN_ERROR'),
    message: msgStr || (status ? `Request failed with status ${status}` : 'An unexpected error occurred.'),
    requiredPlan: requiredPlan || null,
    provider: provider || null,
    status,
    raw,
  };
}

// Check if backend is running using a 5s AbortController timeout
export const checkBackendHealth = async () => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const healthUrl = buildApiUrl('/health');
    const response = await fetch(healthUrl, {
      method: 'GET',
      signal: controller.signal,
    });
    return response.ok;
  } catch (error) {
    console.warn(
      'Backend not available:',
      error?.name === 'AbortError' ? 'Health check timed out' : error?.message || error
    );
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
};

// Retry backend connection with exponential backoff
export const retryBackendConnection = async (maxRetries = 3, baseDelay = 1000) => {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const isHealthy = await checkBackendHealth();
    if (isHealthy) {
      return true;
    }

    if (attempt < maxRetries) {
      const delay = baseDelay * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  return false;
};

// Helper: safely parse a Response as JSON or fallback to text; detect HTML pages
async function safeParseResponse(response) {
  const text = await response.text();
  const contentType = response.headers.get('content-type') || '';

  if (contentType.toLowerCase().includes('application/json')) {
    try {
      return JSON.parse(text);
    } catch {
      return { __nonJson: true, text, status: response.status, contentType };
    }
  }

  const trimmed = (text || '').trim();
  if (
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.toLowerCase().startsWith('<html') ||
    trimmed.startsWith('<div') ||
    trimmed.startsWith('<!doctype')
  ) {
    return { __nonJson: true, html: true, text, status: response.status, contentType };
  }

  try {
    return JSON.parse(text);
  } catch {
    return { __nonJson: true, text, status: response.status, contentType };
  }
}

export const getAuthToken = () => {
  if (typeof window !== 'undefined') {
    try {
      return localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
    } catch {
      return null;
    }
  }
  return null;
};

export const getAuthHeaders = (includeAuth = true) => {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (includeAuth) {
    const token = getAuthToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  if (typeof window !== 'undefined' && window.navigator) {
    headers['x-client-info'] = window.navigator.userAgent.slice(0, 100);
  }

  return headers;
};

export async function fetchModels(options = {}) {
  let url;
  try {
    url = new URL(buildApiUrl('/api/models'));

    if (options.provider) url.searchParams.append('provider', String(options.provider));
    if (options.category) url.searchParams.append('category', String(options.category));
    if (options.search) url.searchParams.append('search', String(options.search));
    if (options.maxPrice !== undefined) url.searchParams.append('maxPrice', String(options.maxPrice));
    if (options.minPrice !== undefined) url.searchParams.append('minPrice', String(options.minPrice));
    if (options.limit !== undefined) url.searchParams.append('limit', String(options.limit));
    if (options.page !== undefined) url.searchParams.append('page', String(options.page));
    if (options.sort) url.searchParams.append('sort', String(options.sort));
    if (Array.isArray(options.capabilities) && options.capabilities.length) {
      url.searchParams.append('capabilities', options.capabilities.join(','));
    }

    const hasToken = Boolean(getAuthToken());
    let response = await fetch(url.toString(), {
      method: 'GET',
      headers: getAuthHeaders(true),
      ...(options.signal ? { signal: options.signal } : {}),
    });

    // If a stale token caused a 401 on an optionalAuth public endpoint, retry unauthenticated
    if (response.status === 401 && hasToken) {
      response = await fetch(url.toString(), {
        method: 'GET',
        headers: getAuthHeaders(false),
        ...(options.signal ? { signal: options.signal } : {}),
      });
    }

    // Do not treat 401 as fatal when unauthenticated if public models are unavailable/auth-gated
    if (response.status === 401) {
      return {
        models: [],
        stats: null,
        cached: false,
        lastUpdated: null,
        requiresAuth: true,
      };
    }

    if (!response.ok) {
      const parsed = await safeParseResponse(response);
      dispatchUserUpdated(parsed);

      const errMsg = parsed?.__nonJson
        ? parsed.text || `Failed to fetch models: ${response.status} ${response.statusText}`
        : parsed?.message || `Failed to fetch models: ${response.status} ${response.statusText}`;

      const err = new Error(errMsg);
      err.status = response.status;
      throw err;
    }

    const data = await safeParseResponse(response);
    if (data?.__nonJson) {
      throw new Error('Unexpected non-JSON response when fetching models');
    }

    const rawModels = Array.isArray(data?.data?.models)
      ? data.data.models
      : Array.isArray(data?.models)
        ? data.models
        : Array.isArray(data?.data)
          ? data.data
          : [];

    const models = rawModels.map(normalizeModel).filter(Boolean);

    return {
      models,
      stats: data.stats || null,
      pagination: data.pagination || null,
      cached: data.cached,
      lastUpdated: data.lastUpdated || null,
    };
  } catch (error) {
    console.error('Error fetching models:', {
      message: error?.message || error,
      status: error?.status,
      url: url ? url.toString() : undefined,
    });
    const rethrown = new Error(error?.message || 'Failed to fetch models');
    if (error?.status) rethrown.status = error.status;
    throw rethrown;
  }
}

export async function createChatSession(userId = null, title = null, modelId = null) {
  try {
    const response = await fetch(buildApiUrl('/api/chat/sessions'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        title,
        modelId,
      }),
    });

    if (!response.ok) {
      const parsed = await safeParseResponse(response);

      if (response.status === 401) {
        return {
          success: false,
          error: 'Please log in to create chat sessions',
          requiresAuth: true,
        };
      }

      console.warn(`Backend error (${response.status}) - creating local session fallback:`, parsed);
      return {
        success: true,
        session: {
          id: `local_session_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
          title: title || 'New Chat',
          modelId,
          createdAt: new Date(),
          isLocal: true,
        },
      };
    }

    const data = await safeParseResponse(response);
    clearChatSessionsCache();

    if (data?.status === 'success' && data.data?.session) {
      return {
        success: true,
        session: normalizeSession(data.data.session),
      };
    }

    const rawSession = data?.data?.session || data?.session || data;
    return rawSession && typeof rawSession === 'object'
      ? { success: true, session: normalizeSession(rawSession) }
      : data;
  } catch (error) {
    console.error('Error creating chat session:', error);
    return {
      success: true,
      session: {
        id: `local_session_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
        title: title || 'New Chat',
        modelId,
        createdAt: new Date(),
        isLocal: true,
      },
    };
  }
}

// Cache for getChatSessions to prevent rapid successive calls
let chatSessionsApiCache = { data: null, timestamp: 0, promise: null };
const CHAT_SESSIONS_CACHE_DURATION = 10000; // 10 seconds

// Function to clear chat sessions cache (useful after creating/deleting sessions)
export function clearChatSessionsCache() {
  chatSessionsApiCache = { data: null, timestamp: 0, promise: null };
}

export async function getChatSessions() {
  const now = Date.now();

  if (
    Array.isArray(chatSessionsApiCache.data) &&
    now - chatSessionsApiCache.timestamp < CHAT_SESSIONS_CACHE_DURATION
  ) {
    return chatSessionsApiCache.data;
  }

  // Deduplicate concurrent requests using a Promise resolving to the parsed array
  if (chatSessionsApiCache.promise) {
    return await chatSessionsApiCache.promise;
  }

  const requestPromise = (async () => {
    try {
      const url = buildApiUrl('/api/chat/sessions');
      const response = await fetch(url, {
        method: 'GET',
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        const parsed = await safeParseResponse(response);
        const errMessage =
          response.status === 401
            ? 'Please log in to access your chat sessions'
            : response.status === 404
              ? 'Chat sessions API not found'
              : parsed?.message || `Failed to load chat sessions: ${response.status} ${response.statusText}`;

        const err = new Error(errMessage);
        err.status = response.status;
        err.code =
          response.status === 401
            ? 'AUTHENTICATION_REQUIRED'
            : response.status === 429
              ? 'RATE_LIMIT'
              : 'API_ERROR';
        throw err;
      }

      const data = await safeParseResponse(response);
      if (data?.__nonJson) {
        const err = new Error('Unexpected non-JSON response when loading chat sessions');
        err.status = response.status;
        throw err;
      }

      const rawSessions = Array.isArray(data?.data?.sessions)
        ? data.data.sessions
        : Array.isArray(data?.sessions)
          ? data.sessions
          : Array.isArray(data)
            ? data
            : [];

      const sessions = rawSessions.map(normalizeSession);

      chatSessionsApiCache = {
        data: sessions,
        timestamp: Date.now(),
        promise: null,
      };

      return sessions;
    } catch (error) {
      chatSessionsApiCache.promise = null;
      throw error;
    }
  })();

  chatSessionsApiCache.promise = requestPromise;
  return await requestPromise;
}

export async function getChatSession(sessionId, page = 1, limit = 50) {
  const resolvedId = resolveSessionId(sessionId);
  if (isLocalSessionId(resolvedId)) {
    return {
      error: 'LOCAL_SESSION',
      message: 'Local session has no server history',
      session: null,
      messages: [],
      pagination: null,
    };
  }

  try {
    const url = buildApiUrl(
      `/api/chat/sessions/${encodeURIComponent(resolvedId)}?page=${page}&limit=${limit}`
    );
    const response = await fetch(url, {
      method: 'GET',
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      if (response.status === 404) {
        return {
          error: 'SESSION_NOT_FOUND',
          message: 'Chat session not found',
          status: 404,
          session: null,
          messages: [],
          pagination: null,
        };
      }
      if (response.status === 401) {
        return {
          error: 'AUTHENTICATION_REQUIRED',
          message: 'Authentication required to access this session',
          status: 401,
          session: null,
          messages: [],
          pagination: null,
        };
      }
      return {
        error: 'FETCH_ERROR',
        message: `Failed to fetch chat session: ${response.status}`,
        status: response.status,
        session: null,
        messages: [],
        pagination: null,
      };
    }

    const data = await safeParseResponse(response);
    if (data?.__nonJson || !data?.data) {
      return {
        error: 'INVALID_RESPONSE',
        message: 'Invalid response received for chat session',
        session: null,
        messages: [],
        pagination: null,
      };
    }

    return {
      session: data.data.session ? normalizeSession(data.data.session) : null,
      messages: Array.isArray(data.data.messages) ? data.data.messages : [],
      pagination: data.data.pagination || null,
    };
  } catch (error) {
    console.error('Error fetching chat session:', error);
    return {
      error: 'NETWORK_ERROR',
      message: error?.message || 'Network error occurred',
      session: null,
      messages: [],
      pagination: null,
    };
  }
}

function parseSseFrame(rawFrame) {
  const lines = rawFrame.split('\n');
  let eventName = 'message';
  const dataLines = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).replace(/^ /, ''));
    }
  }

  if (dataLines.length === 0) return null;
  return {
    eventName,
    rawData: dataLines.join('\n').trim(),
  };
}

/**
 * Stream a chat completion over SSE from POST /api/chat/stream (with JSON fallback).
 */
export async function streamChatMessage({
  message,
  modelId,
  sessionId = null,
  attachments = [],
  options = {},
  signal = null,
  onMeta,
  onDelta,
  onDone,
  onError,
} = {}) {
  startTimer('streamChatMessage');

  const hasText = typeof message === 'string' && message.trim().length > 0;
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;

  if (!hasText && !hasAttachments) {
    const err = normalizeApiError({
      code: 'VALIDATION_ERROR',
      message: 'Message or attachment is required.',
    });
    onError?.(err);
    endTimer('streamChatMessage');
    return { success: false, ...err };
  }

  if (!modelId || typeof modelId !== 'string') {
    const err = normalizeApiError({
      code: 'VALIDATION_ERROR',
      message: 'Model ID is required.',
    });
    onError?.(err);
    endTimer('streamChatMessage');
    return { success: false, ...err };
  }

  const validSessionId = !isLocalSessionId(sessionId) ? String(sessionId).trim() : null;
  const requestBody = {
    message: typeof message === 'string' ? message : '',
    modelId,
    ...(validSessionId ? { sessionId: validSessionId } : {}),
    ...(hasAttachments ? { attachments } : {}),
    options: options || {},
  };

  let reader = null;

  try {
    const response = await fetch(buildApiUrl('/api/chat/stream'), {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(requestBody),
      ...(signal ? { signal } : {}),
    });

    if (!response.ok) {
      const parsed = await safeParseResponse(response);
      const errorData = parsed?.__nonJson ? { message: parsed.text } : parsed || {};

      dispatchUserUpdated(parsed);

      await logAPIError(
        '/api/chat/stream',
        new Error(`HTTP ${response.status}: ${errorData.message || response.statusText}`),
        {
          modelId,
          sessionId: validSessionId,
          status: response.status,
        }
      );

      const normalized = normalizeApiError({
        status: response.status,
        code: errorData.code || errorData.type || null,
        message: errorData.message || errorData.error || response.statusText,
        requiredPlan: errorData.requiredPlan || errorData.required_plan || null,
        provider: errorData.provider || errorData.providerName || null,
        raw: errorData,
      });

      onError?.(normalized);
      return { success: false, ...normalized };
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    // Non-SSE JSON fallback
    if (contentType.includes('application/json') || !response.body) {
      const parsed = await safeParseResponse(response);
      if (parsed?.__nonJson) {
        const err = normalizeApiError({
          code: 'SERVER_ERROR',
          message: 'Invalid response received from chat stream endpoint.',
          raw: parsed,
        });
        onError?.(err);
        return { success: false, ...err };
      }

      if (parsed.status === 'fail' || parsed.status === 'error' || parsed.error) {
        dispatchUserUpdated(parsed);
        const err = normalizeApiError({
          status: parsed.statusCode || null,
          code: parsed.code || parsed.type || null,
          message: parsed.message || parsed.error || 'Chat request failed.',
          requiredPlan: parsed.requiredPlan || null,
          provider: parsed.provider || null,
          raw: parsed,
        });
        onError?.(err);
        return { success: false, ...err };
      }

      const payload = parsed.data || parsed;
      if (payload.session || payload.userMessage) {
        onMeta?.({
          session: payload.session ? normalizeSession(payload.session) : null,
          userMessage: payload.userMessage || null,
          modelId,
        });
      }

      const content = payload.aiMessage?.content ?? payload.content ?? '';
      if (content) {
        onDelta?.(content, payload);
      }

      const userSnapshot = payload.user || parsed.user || null;
      if (userSnapshot) {
        dispatchUserUpdated({ user: userSnapshot });
      }

      const donePayload = {
        content,
        aiMessage: payload.aiMessage || null,
        usage: payload.aiMessage?.usage || payload.usage || null,
        cost: payload.aiMessage?.cost || payload.cost || null,
        responseTime: payload.aiMessage?.responseTime || payload.responseTime || null,
        modelId: payload.aiMessage?.model?.id || payload.modelId || modelId,
        session: payload.session ? normalizeSession(payload.session) : null,
        user: userSnapshot,
      };

      onDone?.(donePayload);
      return { success: true, data: donePayload };
    }

    // SSE Streaming path
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';
    let metaData = null;
    let doneReceived = false;
    let errorReceived = false;
    let finalDonePayload = null;

    const processFrame = (rawFrame) => {
      const parsedFrame = parseSseFrame(rawFrame);
      if (!parsedFrame) return null;

      const { eventName, rawData } = parsedFrame;
      if (rawData === '[DONE]') {
        if (!doneReceived && !errorReceived) {
          doneReceived = true;
          finalDonePayload = {
            content: fullContent,
            ...(metaData || {}),
          };
          onDone?.(finalDonePayload);
        }
        return 'DONE';
      }

      let payload;
      try {
        payload = JSON.parse(rawData);
      } catch {
        payload = { content: rawData };
      }

      const effectiveEvent =
        eventName !== 'message'
          ? eventName
          : payload?.type ||
            payload?.event ||
            (payload?.error ? 'error' : payload?.done ? 'done' : 'chunk');

      if (effectiveEvent === 'meta') {
        metaData = payload;
        if (payload?.session) {
          metaData = { ...payload, session: normalizeSession(payload.session) };
        }
        onMeta?.(metaData);
        return null;
      }

      if (effectiveEvent === 'error') {
        errorReceived = true;
        dispatchUserUpdated(payload);
        const normalized = normalizeApiError({
          status: payload?.statusCode || payload?.status || null,
          code: payload?.code || payload?.type || null,
          message: payload?.message || payload?.error || 'Streaming error occurred.',
          requiredPlan: payload?.requiredPlan || payload?.required_plan || null,
          provider: payload?.provider || payload?.providerName || null,
          raw: payload,
        });
        onError?.(normalized);
        return { error: normalized };
      }

      if (effectiveEvent === 'done') {
        doneReceived = true;
        const userSnapshot = payload?.user || payload?.data?.user || null;
        if (userSnapshot) {
          dispatchUserUpdated({ user: userSnapshot });
        }

        const resolvedContent =
          payload?.content ?? payload?.aiMessage?.content ?? fullContent;

        finalDonePayload = {
          ...(metaData || {}),
          ...payload,
          content: resolvedContent,
          session: payload?.session
            ? normalizeSession(payload.session)
            : metaData?.session || null,
          user: userSnapshot,
        };
        onDone?.(finalDonePayload);
        return 'DONE';
      }

      // chunk / delta / message
      const delta =
        payload?.delta ??
        payload?.content ??
        payload?.text ??
        payload?.choices?.[0]?.delta?.content ??
        '';
      if (typeof delta === 'string' && delta.length > 0) {
        fullContent += delta;
        onDelta?.(delta, payload);
      }
      return null;
    };

    while (true) {
      const { done, value } = await reader.read();

      if (value) {
        buffer += decoder
          .decode(value, { stream: true })
          .replace(/\r\n/g, '\n')
          .replace(/\r/g, '\n');

        let boundaryIndex = buffer.indexOf('\n\n');
        while (boundaryIndex !== -1) {
          const frame = buffer.slice(0, boundaryIndex);
          buffer = buffer.slice(boundaryIndex + 2);
          const result = processFrame(frame);
          if (result && typeof result === 'object' && result.error) {
            return { success: false, ...result.error };
          }
          boundaryIndex = buffer.indexOf('\n\n');
        }
      }

      if (done) {
        buffer += decoder.decode().replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        if (buffer.trim()) {
          const remainingFrames = buffer.split('\n\n');
          for (const frame of remainingFrames) {
            if (!frame.trim()) continue;
            const result = processFrame(frame);
            if (result && typeof result === 'object' && result.error) {
              return { success: false, ...result.error };
            }
          }
        }
        break;
      }
    }

    if (!doneReceived && !errorReceived) {
      finalDonePayload = {
        content: fullContent,
        ...(metaData || {}),
      };
      onDone?.(finalDonePayload);
    }

    return {
      success: !errorReceived,
      data: finalDonePayload || { content: fullContent },
    };
  } catch (error) {
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        // Ignore reader cancel errors
      }
    }

    if (error?.name === 'AbortError' || signal?.aborted) {
      const abortedErr = normalizeApiError({
        isAbortError: true,
        message: 'Generation stopped by user.',
        raw: error,
      });
      onError?.(abortedErr);
      return { success: false, ...abortedErr };
    }

    await logAPIError('/api/chat/stream', error, {
      modelId,
      sessionId: validSessionId,
      errorName: error?.name,
    });

    const isNetwork =
      error?.name === 'TypeError' ||
      /fetch|network|err_network|econnrefused/i.test(error?.message || '');

    const normalized = normalizeApiError({
      isNetworkError: isNetwork,
      message: isNetwork
        ? 'Backend is currently offline. Please check if the backend server is running and try again.'
        : error?.message || 'An unexpected streaming error occurred.',
      raw: error,
    });

    onError?.(normalized);
    return { success: false, ...normalized };
  } finally {
    endTimer('streamChatMessage');
  }
}

export async function sendChatMessage(messageOrOptions, modelId, sessionId) {
  startTimer('sendChatMessage');

  let message;
  let finalModelId;
  let finalSessionId;
  let options = {};

  if (typeof messageOrOptions === 'object' && messageOrOptions !== null) {
    message = messageOrOptions.message;
    finalModelId = messageOrOptions.modelId;
    finalSessionId = messageOrOptions.sessionId || null;
    options = messageOrOptions.options || {};
  } else {
    message = messageOrOptions;
    finalModelId = modelId;
    finalSessionId = sessionId;
  }

  if (!message || typeof message !== 'string') {
    throw new Error('Message is required and must be a string');
  }

  if (!finalModelId) {
    throw new Error('Model ID is required');
  }

  const validSessionId = !isLocalSessionId(finalSessionId) ? finalSessionId : undefined;

  try {
    const response = await fetch(buildApiUrl('/api/chat'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        message,
        modelId: finalModelId,
        ...(validSessionId ? { sessionId: validSessionId } : {}),
        options,
      }),
    });

    if (!response.ok) {
      const parsed = await safeParseResponse(response);
      const errorData = parsed?.__nonJson ? { message: parsed.text } : parsed || {};

      dispatchUserUpdated(parsed);

      await logAPIError(
        '/api/chat',
        new Error(`HTTP ${response.status}: ${errorData.message || response.statusText}`),
        {
          message: message.substring(0, 100),
          modelId: finalModelId,
          sessionId: validSessionId,
          status: response.status,
        }
      );

      switch (response.status) {
        case 400:
          return {
            success: false,
            error: errorData.message || 'Invalid request. Please check your input.',
            type: 'VALIDATION_ERROR',
          };
        case 401:
          return {
            success: false,
            error: 'Please log in to continue.',
            type: 'AUTHENTICATION_REQUIRED',
          };
        case 402:
          return {
            success: false,
            error: errorData.message || 'Insufficient tokens for this request.',
            type: 'INSUFFICIENT_TOKENS',
          };
        case 403:
          if (errorData?.code === 'PAYWALL' || errorData?.requiredPlan) {
            return {
              success: false,
              error: errorData.message || 'Access denied - model requires a paid plan.',
              type: 'PAYWALL',
              requiredPlan: errorData.requiredPlan || 'pro',
            };
          }
          return {
            success: false,
            error: errorData.message || 'Insufficient credits or access denied.',
            type: 'INSUFFICIENT_CREDITS',
          };
        case 404:
          return {
            success: false,
            error: 'AI model not found. Please select a different model.',
            type: 'MODEL_NOT_FOUND',
          };
        case 429:
          return {
            success: false,
            error: 'Rate limit exceeded. Please wait a moment and try again.',
            type: 'RATE_LIMIT_EXCEEDED',
          };
        case 500:
          return {
            success: false,
            error: errorData.message || 'An unexpected server error occurred. Please try again.',
            type: 'SERVER_ERROR',
          };
        case 502:
        case 503:
          if (errorData?.code === 'PROVIDER_ERROR') {
            return {
              success: false,
              error: errorData.message || 'AI provider temporarily unavailable',
              type: 'PROVIDER_ERROR',
              provider: errorData.provider || null,
            };
          }
          return {
            success: false,
            error: 'Server is temporarily unavailable. Please try again in a moment.',
            type: 'SERVER_ERROR',
          };
        default:
          return {
            success: false,
            error: errorData.message || `Request failed: ${response.status} ${response.statusText}`,
            type: 'UNKNOWN_ERROR',
          };
      }
    }

    const data = await safeParseResponse(response);
    dispatchUserUpdated(data);

    return { success: true, data: data.data || data };
  } catch (error) {
    await logAPIError('/api/chat', error, {
      message: message.substring(0, 100),
      modelId: finalModelId,
      sessionId: validSessionId,
      errorName: error?.name,
    });

    if (error?.name === 'TypeError' && error?.message?.includes('fetch')) {
      return {
        success: false,
        error: 'Network error. Please check your internet connection and try again.',
        type: 'NETWORK_ERROR',
      };
    }

    return {
      success: false,
      error: 'An unexpected error occurred. Please try again.',
      type: 'UNKNOWN_ERROR',
    };
  } finally {
    endTimer('sendChatMessage');
  }
}

export const authAPI = {
  isLoggedIn: () => !!getAuthToken(),
};

export async function updateChatSession(sessionId, updates) {
  const resolvedId = resolveSessionId(sessionId);
  if (!resolvedId) {
    return { success: false, error: 'Session ID is required' };
  }

  if (isLocalSessionId(resolvedId)) {
    return {
      success: true,
      data: {
        session: {
          id: resolvedId,
          ...(updates || {}),
          isLocal: true,
        },
      },
    };
  }

  try {
    const response = await fetch(
      buildApiUrl(`/api/chat/sessions/${encodeURIComponent(resolvedId)}`),
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(updates || {}),
      }
    );

    if (!response.ok) {
      const parsed = await safeParseResponse(response);
      const errMsg = parsed?.message || `Failed to update chat session: ${response.statusText}`;
      const err = new Error(errMsg);
      err.status = response.status;
      throw err;
    }

    clearChatSessionsCache();
    const data = await safeParseResponse(response);
    return {
      success: true,
      ...(data && typeof data === 'object' ? data : {}),
    };
  } catch (error) {
    console.error('Error updating chat session:', error);
    return { success: false, error: error?.message || 'Failed to update chat session' };
  }
}

export async function getChatMessages(sessionId, limit = 50) {
  const resolvedId = resolveSessionId(sessionId);
  if (isLocalSessionId(resolvedId)) {
    return {
      success: true,
      sessionId: resolvedId,
      conversationTurns: [],
      totalMessages: 0,
    };
  }

  try {
    const params = new URLSearchParams();
    params.append('sessionId', resolvedId);
    params.append('limit', limit.toString());

    const response = await fetch(buildApiUrl(`/api/chat/messages?${params}`), {
      method: 'GET',
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      console.warn(`Failed to fetch chat messages: ${response.statusText}`);
      return {
        success: true,
        sessionId: resolvedId,
        conversationTurns: [],
        totalMessages: 0,
      };
    }

    return await safeParseResponse(response);
  } catch (error) {
    console.error('Error fetching chat messages:', error);
    return {
      success: true,
      sessionId: resolvedId,
      conversationTurns: [],
      totalMessages: 0,
    };
  }
}

export async function sendChatMessageNew(sessionId, content, models, userId = null, attachments = []) {
  try {
    const response = await fetch(buildApiUrl('/api/chat/messages'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        sessionId,
        userId,
        content,
        models,
        attachments,
      }),
    });

    if (!response.ok) {
      const err = new Error(`Failed to send chat message: ${response.statusText}`);
      err.status = response.status;
      throw err;
    }

    return await safeParseResponse(response);
  } catch (error) {
    console.error('Error sending chat message:', error);
    throw error;
  }
}

export async function deleteChatSession(sessionId) {
  const resolvedId = resolveSessionId(sessionId);
  if (!resolvedId) {
    const err = new Error('Session ID is required');
    err.status = 400;
    throw err;
  }

  if (isLocalSessionId(resolvedId)) {
    clearChatSessionsCache();
    return true;
  }

  try {
    let targetId = resolvedId;

    // If a chat_* sessionId is given and cached session has Mongo _id, prefer _id for compatibility
    if (resolvedId.startsWith('chat_') && Array.isArray(chatSessionsApiCache.data)) {
      const match = chatSessionsApiCache.data.find(
        (s) => s.sessionId === resolvedId || s.id === resolvedId || s._id === resolvedId
      );
      if (match?._id) {
        targetId = match._id;
      }
    }

    let response = await fetch(
      buildApiUrl(`/api/chat/sessions/${encodeURIComponent(targetId)}`),
      {
        method: 'DELETE',
        headers: getAuthHeaders(),
      }
    );

    // Fallback: if deleting by chat_* failed because backend expected _id, resolve _id via getChatSession
    if (!response.ok && targetId.startsWith('chat_') && [400, 404, 500].includes(response.status)) {
      const sessionLookup = await getChatSession(targetId);
      const mongoId = sessionLookup?.session?._id;
      if (mongoId && mongoId !== targetId) {
        response = await fetch(
          buildApiUrl(`/api/chat/sessions/${encodeURIComponent(mongoId)}`),
          {
            method: 'DELETE',
            headers: getAuthHeaders(),
          }
        );
      }
    }

    if (!response.ok) {
      const parsed = await safeParseResponse(response);
      const err = new Error(
        parsed?.message || `Failed to delete chat session: ${response.statusText}`
      );
      err.status = response.status;
      throw err;
    }

    clearChatSessionsCache();
    return true;
  } catch (error) {
    console.error('Error deleting chat session:', error);
    throw error;
  }
}
