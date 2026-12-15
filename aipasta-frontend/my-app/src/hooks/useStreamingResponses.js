import { useState, useCallback, useMemo, useRef } from 'react';
import { streamChatMessage } from '../lib/api-client';

/**
 * Hook to manage streaming responses from multiple AI models.
 * Uses a single immutable Map state so active/completed/error transitions are atomic.
 */
export const useStreamingResponses = () => {
  const [responsesMap, setResponsesMap] = useState(() => new Map());
  const abortControllersRef = useRef(new Map());

  const registerAbortController = useCallback((responseId, controller) => {
    if (!responseId || !controller) return;
    abortControllersRef.current.set(responseId, controller);
  }, []);

  const initializeResponse = useCallback((responseId, modelInfo = {}) => {
    if (!responseId) return;
    setResponsesMap((prev) => {
      const next = new Map(prev);
      next.set(responseId, {
        id: responseId,
        model: modelInfo.model || modelInfo.modelId || 'AI Model',
        modelId: modelInfo.modelId || null,
        provider: modelInfo.provider || 'OpenRouter',
        content: '',
        cost: modelInfo.cost ?? null,
        tokens: modelInfo.tokens ?? null,
        usage: null,
        responseTime: null,
        turnId: modelInfo.turnId || null,
        error: null,
        errorCode: null,
        aborted: false,
        isComplete: false,
        timestamp: modelInfo.timestamp || new Date().toISOString(),
        chunks: [],
      });
      return next;
    });
  }, []);

  const updateResponse = useCallback((responseId, chunk = '', isComplete = false, meta = null) => {
    if (!responseId) return;

    if (isComplete) {
      abortControllersRef.current.delete(responseId);
    }

    setResponsesMap((prev) => {
      const current = prev.get(responseId);
      if (!current) return prev;

      const safeChunk = typeof chunk === 'string' ? chunk : '';
      const updated = {
        ...current,
        content: current.content + safeChunk,
        chunks:
          safeChunk.length > 0
            ? [...current.chunks, { text: safeChunk, timestamp: Date.now() }]
            : current.chunks,
        isComplete: Boolean(isComplete),
      };

      if (meta && typeof meta === 'object') {
        if (meta.usage !== undefined) updated.usage = meta.usage;
        if (meta.cost !== undefined) updated.cost = meta.cost;
        if (meta.responseTime !== undefined) updated.responseTime = meta.responseTime;
        if (meta.modelId !== undefined) updated.modelId = meta.modelId;
        if (meta.aborted !== undefined) updated.aborted = Boolean(meta.aborted);
      }

      const next = new Map(prev);
      next.set(responseId, updated);
      return next;
    });
  }, []);

  const setResponseError = useCallback((responseId, error) => {
    if (!responseId) return;
    abortControllersRef.current.delete(responseId);

    const errorMessage =
      error?.message ||
      error?.messageText ||
      error?.msg ||
      (typeof error === 'string' ? error : 'An error occurred');
    const errorCode = error?.code || error?.type || null;

    setResponsesMap((prev) => {
      const current = prev.get(responseId);
      if (!current) return prev;

      const next = new Map(prev);
      next.set(responseId, {
        ...current,
        error: errorMessage,
        errorCode,
        isComplete: true,
      });
      return next;
    });
  }, []);

  const abortResponse = useCallback((responseId) => {
    const controller = abortControllersRef.current.get(responseId);
    if (controller) {
      try {
        controller.abort();
      } catch {
        // Ignore abort errors
      }
      abortControllersRef.current.delete(responseId);
    }

    setResponsesMap((prev) => {
      const current = prev.get(responseId);
      if (!current || current.isComplete) return prev;

      const next = new Map(prev);
      next.set(responseId, {
        ...current,
        isComplete: true,
        aborted: true,
      });
      return next;
    });
  }, []);

  const abortAll = useCallback(() => {
    const entries = Array.from(abortControllersRef.current.entries());
    entries.forEach(([, controller]) => {
      try {
        controller.abort();
      } catch {
        // Ignore abort errors
      }
    });
    abortControllersRef.current.clear();

    setResponsesMap((prev) => {
      let changed = false;
      const next = new Map(prev);
      next.forEach((item, key) => {
        if (!item.isComplete) {
          changed = true;
          next.set(key, {
            ...item,
            isComplete: true,
            aborted: true,
          });
        }
      });
      return changed ? next : prev;
    });
  }, []);

  const clearResponses = useCallback(() => {
    abortControllersRef.current.clear();
    setResponsesMap(new Map());
  }, []);

  const allResponses = useMemo(() => {
    return Array.from(responsesMap.values()).sort(
      (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
    );
  }, [responsesMap]);

  const activeResponses = useMemo(
    () => allResponses.filter((r) => !r.isComplete && !r.error),
    [allResponses]
  );

  const completedResponses = useMemo(
    () => allResponses.filter((r) => r.isComplete || Boolean(r.error)),
    [allResponses]
  );

  const loadingStates = useMemo(
    () => activeResponses.map((r) => r.id),
    [activeResponses]
  );

  return {
    activeResponses,
    completedResponses,
    allResponses,
    loadingStates,
    initializeResponse,
    updateResponse,
    setResponseError,
    clearResponses,
    registerAbortController,
    abortResponse,
    abortAll,
    hasActiveResponses: activeResponses.length > 0,
    totalResponses: allResponses.length,
  };
};

function formatAttachments(files) {
  if (!Array.isArray(files) || files.length === 0) return [];
  return files
    .map((file) => {
      if (!file || typeof file !== 'object') return null;
      const url = file.url || file.preview || file.dataUrl || null;
      if (!url) return null;
      return {
        type: 'image',
        url,
        mimeType: file.type || file.mimeType || 'image/png',
        name: file.name || 'image',
        size: file.size || 0,
      };
    })
    .filter(Boolean);
}

/**
 * Streams a model response over SSE from POST /api/chat/stream (with clean fallback handling).
 */
export const streamModelResponse = async (
  model,
  userInput,
  files = [],
  onChunk,
  onComplete,
  onError,
  sessionId = null,
  _isLocalSession = false,
  abortSignal = null,
  options = {}
) => {
  try {
    const modelId = model?.modelId || model?.id;
    if (!modelId || typeof modelId !== 'string' || modelId.length < 3) {
      const error = new Error(`Invalid model ID: "${modelId}". Model must have a valid ID.`);
      onError?.(error);
      return;
    }

    const cleanSessionId =
      typeof sessionId === 'string' &&
      sessionId.trim() &&
      sessionId !== 'local_fallback' &&
      !sessionId.startsWith('local_session_')
        ? sessionId.trim()
        : null;

    const attachments = formatAttachments(files);
    let completed = false;
    let errored = false;

    const result = await streamChatMessage({
      message: userInput,
      modelId,
      sessionId: cleanSessionId,
      attachments,
      options: {
        temperature: 0.7,
        max_tokens: 2048,
        ...(options || {}),
      },
      signal: abortSignal,
      onDelta: (delta) => {
        if (typeof delta === 'string' && delta.length > 0) {
          onChunk?.(delta, false);
        }
      },
      onDone: (donePayload) => {
        completed = true;
        onComplete?.(donePayload || {});
      },
      onError: (normalizedErr) => {
        errored = true;
        const code = normalizedErr?.code || 'GENERIC_ERROR';
        const errMsg = normalizedErr?.message || 'An error occurred';

        if (code === 'ABORTED') {
          onError?.({ code: 'ABORTED', name: 'AbortError', message: errMsg, raw: normalizedErr });
          return;
        }

        if (code === 'INSUFFICIENT_TOKENS') {
          onError?.({
            code: 'INSUFFICIENT_TOKENS',
            message: `${errMsg} Open Plans to add tokens.`,
            raw: normalizedErr,
          });
          return;
        }

        if (code === 'PAYWALL') {
          onError?.({
            code: 'PAYWALL',
            message: `${errMsg} Try selecting a free model or upgrading your plan.`,
            requiredPlan: normalizedErr?.requiredPlan || 'pro',
            raw: normalizedErr,
          });
          return;
        }

        if (code === 'PROVIDER_ERROR') {
          onError?.({
            code: 'PROVIDER_ERROR',
            message: errMsg,
            provider: normalizedErr?.provider || null,
            raw: normalizedErr,
          });
          return;
        }

        onError?.({
          code,
          message: errMsg,
          raw: normalizedErr,
        });
      },
    });

    if (!completed && !errored && result?.success) {
      onComplete?.(result.data || {});
    }
  } catch (error) {
    console.error('Stream response error:', error);
    onError?.(error);
  }
};
