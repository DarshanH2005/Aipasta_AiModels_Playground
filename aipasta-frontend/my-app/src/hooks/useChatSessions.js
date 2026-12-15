import { useState, useRef, useEffect, useCallback } from 'react';
import {
  getChatSessions,
  deleteChatSession,
  clearChatSessionsCache,
} from '../lib/api-client';

export const useChatSessions = (
  isAuthenticated,
  authLoading,
  updateBackendStatus,
  toast
) => {
  const [chatSessions, setChatSessions] = useState([]);
  const [chatSessionsLoading, setChatSessionsLoading] = useState(true);
  const [currentSessionId, setCurrentSessionId] = useState(null);

  const chatSessionsCache = useRef({
    data: null,
    timestamp: 0,
    loading: false,
  });
  const CACHE_DURATION = 30000;
  const lastLoadTime = useRef(0);
  const MIN_LOAD_INTERVAL = 5000;

  const toastRef = useRef(toast);
  const updateBackendStatusRef = useRef(updateBackendStatus);

  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    updateBackendStatusRef.current = updateBackendStatus;
  }, [updateBackendStatus]);

  const loadChatSessions = useCallback(
    async (force = false) => {
      if (authLoading) return;

      if (!isAuthenticated) {
        chatSessionsCache.current = { data: null, timestamp: 0, loading: false };
        clearChatSessionsCache();
        lastLoadTime.current = 0;
        setChatSessions([]);
        setCurrentSessionId(null);
        setChatSessionsLoading(false);
        return;
      }

      const now = Date.now();

      if (!force && now - lastLoadTime.current < MIN_LOAD_INTERVAL) {
        return;
      }

      if (
        !force &&
        chatSessionsCache.current.data &&
        now - chatSessionsCache.current.timestamp < CACHE_DURATION
      ) {
        setChatSessions(chatSessionsCache.current.data);
        setChatSessionsLoading(false);
        return;
      }

      if (chatSessionsCache.current.loading) return;

      try {
        setChatSessionsLoading(true);
        chatSessionsCache.current.loading = true;
        lastLoadTime.current = now;

        const sessions = await getChatSessions();
        const sessionData = Array.isArray(sessions) ? sessions : [];

        chatSessionsCache.current = {
          data: sessionData,
          timestamp: Date.now(),
          loading: false,
        };

        setChatSessions(sessionData);
        updateBackendStatusRef.current?.(true);
      } catch (error) {
        console.error('Failed to fetch chat sessions:', error);
        chatSessionsCache.current.loading = false;

        const status = error?.status;
        if (!status || status >= 500) {
          updateBackendStatusRef.current?.(false, error);
        }

        if (status === 429 || error?.code === 'RATE_LIMIT') {
          toastRef.current?.warning(
            'Too many requests — please wait a moment before refreshing.'
          );
        } else if (status === 401 || error?.code === 'AUTHENTICATION_REQUIRED') {
          setChatSessions([]);
        } else if (status >= 500) {
          toastRef.current?.error('Server error while loading chat history.');
        } else if (!status) {
          toastRef.current?.error('Backend unavailable — working in offline mode.');
        } else {
          toastRef.current?.error(error?.message || 'Failed to load chat history.');
        }
        setChatSessions([]);
      } finally {
        setChatSessionsLoading(false);
        chatSessionsCache.current.loading = false;
      }
    },
    [isAuthenticated, authLoading]
  );

  useEffect(() => {
    loadChatSessions(false);
  }, [loadChatSessions]);

  const handleDeleteSession = async (sessionId, onSuccess) => {
    if (!sessionId) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm('Are you sure you want to delete this conversation?')
    ) {
      return;
    }

    try {
      await deleteChatSession(sessionId);
      clearChatSessionsCache();
      chatSessionsCache.current = { data: null, timestamp: 0, loading: false };

      setChatSessions((prev) =>
        prev.filter(
          (session) =>
            session._id !== sessionId &&
            session.id !== sessionId &&
            session.sessionId !== sessionId
        )
      );

      if (currentSessionId === sessionId) {
        setCurrentSessionId(null);
        onSuccess?.();
      }

      toastRef.current?.success('Chat deleted successfully');
    } catch (error) {
      console.error('Failed to delete chat session:', error);
      toastRef.current?.error('Failed to delete chat. Please try again.');
    }
  };

  const handleNewChat = (onSuccess) => {
    setCurrentSessionId(null);
    onSuccess?.();
  };

  const refreshSessions = useCallback(() => {
    chatSessionsCache.current = { data: null, timestamp: 0, loading: false };
    lastLoadTime.current = 0;
    clearChatSessionsCache();
    return loadChatSessions(true);
  }, [loadChatSessions]);

  return {
    chatSessions,
    setChatSessions,
    chatSessionsLoading,
    currentSessionId,
    setCurrentSessionId,
    handleDeleteSession,
    handleNewChat,
    refreshSessions,
  };
};
