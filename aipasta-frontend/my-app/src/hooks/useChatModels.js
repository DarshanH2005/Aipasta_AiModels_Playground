import { useState, useCallback, useRef, useEffect } from 'react';
import { fetchModels } from '../lib/api-client';

const SELECTED_MODELS_STORAGE_KEY = 'aipasta-selected-models';

const PREFERRED_FREE_MODELS = [
  'openrouter/free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3.5-lightning:free',
  'z-ai/glm-5.3:free',
  'liquid/lfm-3-1.7b:free',
];

function pickDefaultModels(loadedModels) {
  if (!Array.isArray(loadedModels) || loadedModels.length === 0) return [];

  for (const preferredId of PREFERRED_FREE_MODELS) {
    const match = loadedModels.find((model) => model.id === preferredId);
    if (match) return [match];
  }

  const firstFree = loadedModels.find(
    (model) =>
      (model.isFree ||
        (model.pricing &&
          (model.pricing.input === 0 || model.pricing.input === null) &&
          (model.pricing.output === 0 || model.pricing.output === null))) &&
      typeof model.id === 'string' &&
      model.id.length >= 3
  );
  if (firstFree) return [firstFree];

  const firstValid = loadedModels.find(
    (model) => typeof model.id === 'string' && model.id.length >= 3
  );
  return firstValid ? [firstValid] : [];
}

export const useChatModels = (user, isClient, authLoading, toast, setError) => {
  const [models, setModels] = useState([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [hasLoadedModels, setHasLoadedModels] = useState(false);
  const [selectedModels, setSelectedModelsState] = useState([]);

  const loadingRef = useRef(false);
  const selectedModelsRef = useRef([]);
  const lastLoadedUserKeyRef = useRef(undefined);
  const toastRef = useRef(toast);
  const setErrorRef = useRef(setError);

  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    setErrorRef.current = setError;
  }, [setError]);

  const setSelectedModels = useCallback((nextModelsOrUpdater) => {
    setSelectedModelsState((prev) => {
      const resolved =
        typeof nextModelsOrUpdater === 'function'
          ? nextModelsOrUpdater(prev)
          : nextModelsOrUpdater;
      const safeArray = Array.isArray(resolved) ? resolved : [];
      selectedModelsRef.current = safeArray;

      if (typeof window !== 'undefined') {
        try {
          const ids = safeArray.map((m) => m.id || m.modelId).filter(Boolean);
          localStorage.setItem(SELECTED_MODELS_STORAGE_KEY, JSON.stringify(ids));
        } catch {
          // Ignore localStorage quota/privacy errors
        }
      }
      return safeArray;
    });
  }, []);

  const loadModels = useCallback(async () => {
    if (loadingRef.current) return;

    try {
      loadingRef.current = true;
      setModelsLoading(true);

      const response = await fetchModels();
      const loadedModels = Array.isArray(response?.models) ? response.models : [];
      setModels(loadedModels);

      if (loadedModels.length > 0) {
        let restored = [];

        // Keep existing selection synced against refreshed model metadata
        if (selectedModelsRef.current.length > 0) {
          const currentIds = new Set(
            selectedModelsRef.current.map((m) => m.id || m.modelId).filter(Boolean)
          );
          restored = loadedModels.filter((m) => currentIds.has(m.id));
        }

        // Otherwise restore persisted IDs from localStorage
        if (restored.length === 0 && typeof window !== 'undefined') {
          try {
            const rawSaved = localStorage.getItem(SELECTED_MODELS_STORAGE_KEY);
            if (rawSaved) {
              const savedIds = JSON.parse(rawSaved);
              if (Array.isArray(savedIds) && savedIds.length > 0) {
                const byId = new Map(loadedModels.map((m) => [m.id, m]));
                restored = savedIds.map((id) => byId.get(id)).filter(Boolean);
              }
            }
          } catch {
            // Ignore malformed saved selection
          }
        }

        if (restored.length === 0) {
          restored = pickDefaultModels(loadedModels);
        }

        setSelectedModels(restored);
      }

      setHasLoadedModels(true);
      setErrorRef.current?.(null);
    } catch (error) {
      console.error('Error loading models from backend:', error);
      const message = `Failed to load AI models: ${error?.message || 'Unknown error'}`;
      toastRef.current?.error(message);
      setErrorRef.current?.(message);
    } finally {
      loadingRef.current = false;
      setModelsLoading(false);
    }
  }, [setSelectedModels]);

  useEffect(() => {
    if (!isClient || authLoading) return;

    const currentUserKey = user?._id || user?.id || null;
    if (lastLoadedUserKeyRef.current === currentUserKey) return;

    // On logout, clear auth-specific selection only if user previously existed
    if (lastLoadedUserKeyRef.current && !currentUserKey) {
      selectedModelsRef.current = [];
      setSelectedModelsState([]);
    }

    lastLoadedUserKeyRef.current = currentUserKey;
    loadModels();
  }, [user, isClient, authLoading, loadModels]);

  return {
    models,
    setModels,
    modelsLoading,
    hasLoadedModels,
    selectedModels,
    setSelectedModels,
    loadModels,
    refreshModels: loadModels,
  };
};
