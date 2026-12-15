import { useState, useRef, useEffect, useCallback, lazy, Suspense } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useAuth } from '../contexts/AuthContext';
import {
  useToast,
  Sidebar,
  SidebarBody,
  SidebarProvider,
  SidebarFooter,
} from '../shared';
import ThemeToggle from '../components/ui/working-theme-toggle';
import { AuthModal, ModelSelectionModal } from '../features';
import {
  IconChevronRight,
  IconCoins,
  IconLogout,
  IconMessagePlus,
  IconPin,
  IconPinned,
  IconRefresh,
  IconSettings,
  IconSparkles,
  IconTrash,
  IconWifi,
  IconWifiOff,
  IconX,
} from '@tabler/icons-react';

import { useStreamingResponses, streamModelResponse } from '../hooks/useStreamingResponses';
import {
  getChatSession,
  createChatSession,
  checkBackendHealth,
  retryBackendConnection,
} from '../lib/api-client';
import { AI_CHAT_PLACEHOLDERS } from '../constants/models';

import { useChatSessions } from '../hooks/useChatSessions';
import { useChatModels } from '../hooks/useChatModels';
import { useChatMessages } from '../hooks/useChatMessages';

import ChatHeader from '../features/chat/components/ChatHeader';
import ChatArea from '../features/chat/components/ChatArea';
import ChatInputBar from '../features/chat/components/ChatInputBar';

const SettingsModal = lazy(() => import('../shared/components/SettingsModal'));
const PlansModal = lazy(() => import('../shared/components/PlansModal'));

function AiPastaLogo({ className = 'w-7 h-7' }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="9" className="fill-violet-600 dark:fill-violet-500" />
      <path
        d="M8.5 11.5C11.5 8.5 15 8.5 16 12C17 15.5 20.5 15.5 23.5 12.5"
        stroke="white"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M8.5 16.5C11.5 13.5 15 13.5 16 17C17 20.5 20.5 20.5 23.5 17.5"
        stroke="white"
        strokeOpacity="0.82"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M8.5 21.5C11.5 18.5 15 18.5 16 22C17 24 20.5 24 23.5 22"
        stroke="white"
        strokeOpacity="0.6"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function getModelTokenCost(model) {
  if (!model) return 10;
  const pricing = model.pricing || {};
  const hasPricing =
    typeof pricing.input !== 'undefined' ||
    typeof pricing.output !== 'undefined' ||
    typeof pricing.image !== 'undefined';

  if (hasPricing) {
    const input = typeof pricing.input === 'number' ? pricing.input : 0;
    const output = typeof pricing.output === 'number' ? pricing.output : 0;
    if (input === 0 && output === 0) return 1;
    return 10;
  }
  if (model.isPaid || model.paid) return 10;
  if (model.free) return 1;
  return 10;
}

function ChatPageContent({
  open,
  setOpen,
  locked,
  setLocked,
  showPlansModal,
  setShowPlansModal,
}) {
  const toast = useToast();
  const {
    user,
    credits,
    isAuthenticated,
    loading: authLoading,
    logout,
    refreshUser,
  } = useAuth();

  const [isClient, setIsClient] = useState(false);
  useEffect(() => setIsClient(true), []);

  const [backendStatus, setBackendStatus] = useState({
    isOnline: true,
    lastChecked: null,
    errorCount: 0,
  });
  const [isReconnecting, setIsReconnecting] = useState(false);
  const reconnectingRef = useRef(false);
  const [error, setError] = useState(null);
  const [layoutMode, setLayoutMode] = useState('columns');

  const updateBackendStatus = useCallback((isOnline) => {
    setBackendStatus((prev) => ({
      isOnline,
      lastChecked: new Date(),
      errorCount: isOnline
        ? 0
        : prev.isOnline === isOnline
          ? prev.errorCount
          : prev.errorCount + 1,
    }));
  }, []);

  const {
    chatSessions,
    chatSessionsLoading,
    currentSessionId,
    setCurrentSessionId,
    handleDeleteSession,
    handleNewChat,
    refreshSessions,
  } = useChatSessions(isAuthenticated, authLoading, updateBackendStatus, toast);

  const { models, modelsLoading, selectedModels, setSelectedModels } = useChatModels(
    user,
    isClient,
    authLoading,
    toast,
    setError
  );

  const {
    allResponses,
    loadingStates,
    initializeResponse,
    updateResponse,
    setResponseError,
    clearResponses,
    hasActiveResponses,
    registerAbortController,
    abortAll,
  } = useStreamingResponses();

  const { messages, setMessages, conversationFlow } = useChatMessages(
    allResponses,
    clearResponses,
    hasActiveResponses,
    loadingStates
  );

  const [inputValue, setInputValue] = useState('');
  const [attachedFiles, setAttachedFiles] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showModelModal, setShowModelModal] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const messagesEndRef = useRef(null);
  const userScrolledUpRef = useRef(false);
  const lastMessageCountRef = useRef(0);

  // Periodic unified backend health check
  useEffect(() => {
    let interval = null;
    let isActive = true;

    const runHealthCheck = async () => {
      if (!isActive) return;
      try {
        const isHealthy = await checkBackendHealth();
        if (isActive) updateBackendStatus(Boolean(isHealthy));
      } catch {
        if (isActive) updateBackendStatus(false);
      }
    };

    runHealthCheck();
    interval = setInterval(runHealthCheck, 30000);

    return () => {
      isActive = false;
      if (interval) clearInterval(interval);
    };
  }, [updateBackendStatus]);

  // Track user scroll position inside ChatArea to keep auto-scroll smart
  useEffect(() => {
    const scrollContainer = messagesEndRef.current?.parentElement;
    if (!scrollContainer) return;

    const handleScroll = () => {
      const distanceFromBottom =
        scrollContainer.scrollHeight -
        scrollContainer.scrollTop -
        scrollContainer.clientHeight;
      userScrolledUpRef.current = distanceFromBottom > 140;
    };

    scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    return () => scrollContainer.removeEventListener('scroll', handleScroll);
  }, [isClient, authLoading]);

  // Smart auto-scroll when new messages or streaming chunks arrive
  useEffect(() => {
    const endEl = messagesEndRef.current;
    if (!endEl) return;

    const hasNewMessage = messages.length > lastMessageCountRef.current;
    lastMessageCountRef.current = messages.length;

    if (hasNewMessage) {
      userScrolledUpRef.current = false;
    }

    if (userScrolledUpRef.current && !hasNewMessage) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    endEl.scrollIntoView({
      behavior: hasNewMessage && !prefersReducedMotion ? 'smooth' : 'auto',
      block: 'end',
    });
  }, [messages.length, allResponses, isSubmitting]);

  const handleBackendOffline = useCallback(async () => {
    if (reconnectingRef.current) return;
    reconnectingRef.current = true;
    updateBackendStatus(false);
    setIsReconnecting(true);
    toast.error('Backend is currently offline', {
      description: 'Attempting to reconnect...',
      duration: 5000,
    });

    try {
      const reconnected = await retryBackendConnection(3, 1000);
      if (reconnected) {
        updateBackendStatus(true);
        toast.success('Backend reconnected successfully');
      } else {
        updateBackendStatus(false);
        toast.error('Failed to reconnect to backend', {
          description: 'Please verify the backend server is running and try again.',
        });
      }
    } catch {
      updateBackendStatus(false);
      toast.error('Connection retry failed');
    } finally {
      reconnectingRef.current = false;
      setIsReconnecting(false);
    }
  }, [toast, updateBackendStatus]);

  const handleLoadChat = useCallback(
    async (sessionId) => {
      if (!sessionId) return;
      abortAll?.();
      setCurrentSessionId(sessionId);
      setMessages([]);
      clearResponses();
      setError(null);

      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setOpen(false);
      }

      try {
        const sessionData = await getChatSession(sessionId);
        if (sessionData?.session && sessionData?.messages) {
          const formattedMessages = sessionData.messages.map((msg) => ({
            id: msg._id || msg.id,
            turnId: msg.turnId,
            content: msg.content,
            isUser: msg.role === 'user',
            timestamp: msg.createdAt || msg.timestamp,
            model:
              msg.role !== 'user' && msg.model
                ? {
                    name: msg.model.name,
                    id: msg.model.id,
                    provider: msg.model.provider || 'OpenRouter',
                  }
                : undefined,
            status: msg.status,
            error: msg.error,
            usage: msg.usage,
            cost: msg.cost,
            responseTime: msg.responseTime,
            files: msg.files || msg.attachments,
            attachments: msg.attachments || msg.files,
          }));
          setMessages(
            formattedMessages.sort(
              (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
            )
          );
        }
      } catch (err) {
        toast.error(`Failed to load chat session: ${err.message}`);
      }
    },
    [abortAll, clearResponses, setCurrentSessionId, setMessages, setOpen, toast]
  );

  const handleStartNewChat = useCallback(() => {
    abortAll?.();
    clearResponses();
    handleNewChat(() => {
      setMessages([]);
      setInputValue('');
      setAttachedFiles([]);
      setError(null);
    });
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setOpen(false);
    }
  }, [abortAll, clearResponses, handleNewChat, setMessages, setOpen]);

  const sendMessage = async () => {
    if (
      (!inputValue.trim() && attachedFiles.length === 0) ||
      selectedModels.length === 0 ||
      isSubmitting
    ) {
      return;
    }

    if (!backendStatus.isOnline || isReconnecting) {
      if (!isReconnecting) handleBackendOffline();
      return;
    }

    const tokensNeeded = selectedModels.reduce(
      (total, model) => total + getModelTokenCost(model),
      0
    );
    if (tokensNeeded > credits) {
      toast.error(
        `Insufficient tokens: need ${tokensNeeded}, available ${credits}.`
      );
      return;
    }

    try {
      const isHealthy = await checkBackendHealth();
      if (!isHealthy) {
        handleBackendOffline();
        return;
      }
      updateBackendStatus(true);
    } catch {
      handleBackendOffline();
      return;
    }

    setIsSubmitting(true);

    const currentInput = inputValue;
    const currentFiles = attachedFiles;

    let sessionId = currentSessionId;
    if (!sessionId) {
      const trimmedMessage = currentInput.trim();
      const titleBase =
        trimmedMessage ||
        (currentFiles[0]?.name ? `Attachment: ${currentFiles[0].name}` : 'New Chat');
      const title =
        titleBase.length > 50 ? `${titleBase.substring(0, 50).trim()}...` : titleBase;

      try {
        const sessionResult = await createChatSession(
          null,
          title,
          selectedModels[0]?.id
        );
        if (sessionResult?.success && sessionResult.session) {
          sessionId = sessionResult.session.id || sessionResult.session._id;
          setCurrentSessionId(sessionId);
          refreshSessions();
        }
      } catch (err) {
        if (
          err?.message?.includes('Failed to fetch') ||
          err?.code === 'BACKEND_OFFLINE'
        ) {
          handleBackendOffline();
          setIsSubmitting(false);
          return;
        }
        toast.warning('Session creation failed; messages may not be persisted');
      }
    }

    const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const userMessage = {
      id: turnId,
      turnId,
      content: currentInput,
      isUser: true,
      timestamp: new Date().toISOString(),
      files: currentFiles,
      attachments: currentFiles,
    };

    userScrolledUpRef.current = false;
    setMessages((prev) => {
      const recentDup = prev.find(
        (msg) =>
          msg.isUser &&
          msg.content === currentInput &&
          Date.now() - new Date(msg.timestamp).getTime() < 5000
      );
      if (recentDup) return prev;
      return [...prev, userMessage];
    });
    setInputValue('');
    setAttachedFiles([]);

    const streamPromises = selectedModels.map(async (model, index) => {
      const modelId = model.modelId || model.id;
      const responseId = `response-${turnId}-${index}`;
      const abortController = new AbortController();
      const startedAt = Date.now();

      registerAbortController?.(responseId, abortController);

      try {
        if (index > 0) {
          await new Promise((res) => setTimeout(res, 150 * index));
        }
        if (abortController.signal.aborted) return;

        initializeResponse(responseId, {
          model: `${model.provider || 'OpenRouter'}/${model.name || modelId}`,
          modelId,
          provider: model.provider || 'OpenRouter',
          tokens: getModelTokenCost(model),
          turnId,
        });

        await streamModelResponse(
          model,
          currentInput,
          currentFiles,
          (chunk, isComplete) => updateResponse(responseId, chunk, isComplete),
          (completionResult) => {
            const aiMsg =
              completionResult?.data?.aiMessage ||
              completionResult?.aiMessage ||
              completionResult?.data ||
              {};
            const meta = {
              usage:
                completionResult?.usage ||
                aiMsg?.usage ||
                completionResult?.data?.usage ||
                null,
              cost:
                completionResult?.cost ??
                aiMsg?.cost ??
                completionResult?.data?.cost ??
                getModelTokenCost(model),
              responseTime:
                completionResult?.responseTime ??
                aiMsg?.responseTime ??
                Date.now() - startedAt,
              modelId,
            };
            updateResponse(responseId, '', true, meta);
            if (!abortController.signal.aborted && !completionResult?.aborted) {
              toast.success(`${model.name || modelId} completed`);
            }
          },
          (err) => {
            if (
              err?.name === 'AbortError' ||
              err?.code === 'ABORTED' ||
              abortController.signal.aborted
            ) {
              updateResponse(responseId, '', true, {
                aborted: true,
                modelId,
                responseTime: Date.now() - startedAt,
              });
              return;
            }
            setResponseError(responseId, err);
            if (err?.code === 'BACKEND_OFFLINE') {
              handleBackendOffline();
            } else if (!err?.message?.toLowerCase?.().includes('rate limit')) {
              toast.error(`${model.name || modelId}: ${err?.message || err}`);
            }
          },
          sessionId,
          false,
          abortController.signal
        );
      } catch (outerError) {
        if (
          outerError?.name === 'AbortError' ||
          abortController.signal.aborted
        ) {
          updateResponse(responseId, '', true, {
            aborted: true,
            modelId,
            responseTime: Date.now() - startedAt,
          });
          return;
        }
        setResponseError(responseId, outerError);
      }
    });

    try {
      await Promise.allSettled(streamPromises);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isSidebarExpanded = open || locked;

  return (
    <>
      <Head>
        <title>AI Pasta — Multi-Model Chat</title>
      </Head>

      <ModelSelectionModal
        isOpen={showModelModal}
        onClose={() => setShowModelModal(false)}
        models={models}
        selectedModels={selectedModels}
        onModelsChange={setSelectedModels}
      />

      <div className="h-screen flex bg-[var(--bg-app)] text-[var(--text-primary)] p-0 lg:p-2.5 gap-0 lg:gap-2.5 overflow-hidden">
        <Sidebar open={open} setOpen={setOpen} animate={true} locked={locked} setLocked={setLocked}>
          <SidebarBody className="gap-3">
            {/* Brand + Pin Header */}
            <div
              className={`flex items-center flex-shrink-0 rounded-xl bg-slate-100/80 dark:bg-zinc-800/70 border border-slate-200/70 dark:border-white/5 ${
                isSidebarExpanded ? 'justify-between px-3 py-2.5 pr-10 lg:pr-3' : 'justify-center p-2'
              }`}
            >
              <Link
                href="/"
                aria-label="AI Pasta Home"
                className="flex items-center gap-2.5 min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                <AiPastaLogo className="w-7 h-7 shrink-0" />
                {isSidebarExpanded && (
                  <span className="font-bold text-base tracking-tight text-slate-900 dark:text-zinc-100 truncate">
                    AI Pasta
                  </span>
                )}
              </Link>

              {isSidebarExpanded && (
                <button
                  type="button"
                  onClick={() => {
                    const nextLocked = !locked;
                    setLocked(nextLocked);
                    if (nextLocked) setOpen(true);
                  }}
                  aria-label={locked ? 'Unlock sidebar' : 'Pin sidebar open'}
                  aria-pressed={locked}
                  title={locked ? 'Unpin sidebar' : 'Pin sidebar open'}
                  className={`hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-lg active:scale-[0.97] transition-[transform,background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    locked
                      ? 'bg-violet-500/15 text-violet-600 dark:text-violet-400'
                      : 'text-slate-500 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-700'
                  }`}
                >
                  {locked ? (
                    <IconPinned className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <IconPin className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>

            {/* Backend Status + Token Wallet / Plans */}
            <div className="flex flex-col gap-2 flex-shrink-0">
              {isSidebarExpanded ? (
                <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-800/50 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium ${
                        backendStatus.isOnline
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : 'bg-rose-500/10 text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {backendStatus.isOnline ? (
                        <IconWifi className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <IconWifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {backendStatus.isOnline ? 'Backend Online' : 'Offline Mode'}
                      </span>
                    </div>

                    {!backendStatus.isOnline && (
                      <button
                        type="button"
                        onClick={handleBackendOffline}
                        disabled={isReconnecting}
                        aria-label="Retry backend connection"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 active:scale-[0.97] transition-[transform,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                      >
                        <IconRefresh
                          className={`w-3 h-3 ${isReconnecting ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{isReconnecting ? 'Retrying' : 'Retry'}</span>
                      </button>
                    )}
                  </div>

                  {/* Live Token Balance Pill + Plans Trigger */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-white/10">
                    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200 tabular-nums">
                      <IconCoins className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                      <span>{isClient ? credits.toLocaleString() : '0'} TOK</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setShowPlansModal(true);
                        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                          setOpen(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-violet-600/10 hover:bg-violet-600/20 text-violet-700 dark:text-violet-300 border border-violet-500/20 active:scale-[0.97] transition-[transform,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                    >
                      <IconSparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Plans</span>
                      <IconChevronRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={!backendStatus.isOnline ? handleBackendOffline : undefined}
                    title={backendStatus.isOnline ? 'Backend Online' : 'Offline — Click to retry'}
                    aria-label={backendStatus.isOnline ? 'Backend Online' : 'Retry backend connection'}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
                      backendStatus.isOnline
                        ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                        : 'bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400 active:scale-[0.97]'
                    }`}
                  >
                    {backendStatus.isOnline ? (
                      <IconWifi className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <IconWifiOff className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleStartNewChat}
                    title="New Chat"
                    aria-label="Start new chat"
                    className="w-10 h-10 rounded-xl flex items-center justify-center bg-violet-600 hover:bg-violet-500 text-white active:scale-[0.97] transition-[transform,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <IconMessagePlus className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowPlansModal(true)}
                    title={`Tokens: ${credits.toLocaleString()} — View Plans`}
                    aria-label="Open plans and token balance"
                    className="w-10 h-10 rounded-xl flex items-center justify-center bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 active:scale-[0.97] transition-[transform,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <IconCoins className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {/* Recent Chats List */}
            {isSidebarExpanded && (
              <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-zinc-800/40 p-2.5 overflow-hidden">
                <div className="flex items-center justify-between mb-2 px-1 flex-shrink-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                    Recent Chats
                  </span>
                  <button
                    type="button"
                    onClick={handleStartNewChat}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-violet-700 dark:text-violet-300 hover:bg-violet-500/10 active:scale-[0.97] transition-[transform,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <IconMessagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>New</span>
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto scrollbar-custom space-y-1 pr-0.5">
                  {chatSessionsLoading ? (
                    <div className="text-xs text-slate-500 dark:text-zinc-400 p-4 text-center">
                      Loading conversations...
                    </div>
                  ) : chatSessions.length === 0 ? (
                    <div className="text-xs text-slate-500 dark:text-zinc-400 p-4 text-center">
                      No chat history yet
                    </div>
                  ) : (
                    chatSessions.map((session) => {
                      const sessionId = session._id || session.id;
                      const isActive = currentSessionId === sessionId;
                      return (
                        <div
                          key={sessionId}
                          className={`group grid grid-cols-[1fr_auto] items-center rounded-xl border transition-colors ${
                            isActive
                              ? 'bg-violet-50 dark:bg-violet-500/15 border-violet-200 dark:border-violet-500/30'
                              : 'bg-white/80 dark:bg-zinc-900/60 border-transparent hover:border-slate-200 dark:hover:border-white/10 hover:bg-white dark:hover:bg-zinc-800/80'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleLoadChat(sessionId)}
                            className="text-left px-2.5 py-2 min-w-0 w-full rounded-l-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                          >
                            <div
                              className={`text-xs font-medium truncate ${
                                isActive
                                  ? 'text-violet-800 dark:text-violet-200'
                                  : 'text-slate-700 dark:text-zinc-200'
                              }`}
                            >
                              {session.title || 'Untitled Chat'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-zinc-500 mt-0.5 truncate tabular-nums">
                              {new Date(session.createdAt).toLocaleDateString()}
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteSession(sessionId, () => setMessages([]));
                            }}
                            aria-label={`Delete conversation ${session.title || 'Untitled'}`}
                            title="Delete conversation"
                            className="mr-1 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 focus-visible:opacity-100 active:scale-[0.97] transition-[transform,opacity,color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                          >
                            <IconTrash className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Sidebar Footer */}
            <SidebarFooter>
              {isSidebarExpanded ? (
                <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-800/50 p-2 space-y-1">
                  <div className="flex items-center justify-between px-2 py-1.5 rounded-lg">
                    <div className="flex items-center gap-2.5">
                      <ThemeToggle size="sm" />
                      <span className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                        Appearance
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(true);
                      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                        setOpen(false);
                      }
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-zinc-700/70 active:scale-[0.97] transition-[transform,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <IconSettings className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Settings &amp; Wallet</span>
                  </button>

                  <button
                    type="button"
                    onClick={logout}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 active:scale-[0.97] transition-[transform,background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  >
                    <IconLogout className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <ThemeToggle size="sm" />
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(true)}
                    title="Settings"
                    aria-label="Open settings"
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 active:scale-[0.97] transition-[transform,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <IconSettings className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={logout}
                    title="Sign Out"
                    aria-label="Sign out"
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 active:scale-[0.97] transition-[transform,background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  >
                    <IconLogout className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </SidebarFooter>
          </SidebarBody>
        </Sidebar>

        {/* Main Chat Surface */}
        <main className="flex-1 flex flex-col min-w-0 h-full bg-white dark:bg-zinc-900 rounded-none lg:rounded-2xl shadow-sm border-0 lg:border border-slate-200/80 dark:border-white/10 relative overflow-hidden">
          <ChatHeader
            open={open}
            setOpen={setOpen}
            selectedModels={selectedModels}
            modelsLoading={modelsLoading}
            setShowModelModal={setShowModelModal}
            setIsSettingsOpen={setIsSettingsOpen}
            logout={logout}
            layoutMode={layoutMode}
            setLayoutMode={setLayoutMode}
            credits={credits}
            onOpenPlans={() => setShowPlansModal(true)}
            backendOnline={backendStatus.isOnline}
          />

          {error && (
            <div
              role="alert"
              className="mx-3 sm:mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs sm:text-sm text-rose-800 dark:text-rose-200"
            >
              <span className="truncate">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Dismiss error banner"
                className="p-1 rounded-md hover:bg-rose-500/10 active:scale-[0.97] transition-transform"
              >
                <IconX className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          <ChatArea
            messages={messages}
            conversationFlow={conversationFlow}
            selectedModels={selectedModels}
            isSubmitting={isSubmitting}
            hasActiveResponses={hasActiveResponses}
            messagesEndRef={messagesEndRef}
            layoutMode={layoutMode}
            onSelectPrompt={(prompt) => setInputValue(prompt)}
            onOpenModelModal={() => setShowModelModal(true)}
          />

          <ChatInputBar
            inputValue={inputValue}
            setInputValue={setInputValue}
            attachedFiles={attachedFiles}
            setAttachedFiles={setAttachedFiles}
            isSubmitting={isSubmitting}
            hasActiveResponses={hasActiveResponses}
            selectedModels={selectedModels}
            credits={credits}
            isAuthenticated={isAuthenticated}
            isClient={isClient}
            sendMessage={sendMessage}
            onStopGeneration={abortAll}
            onOpenModelModal={() => setShowModelModal(true)}
            backendOnline={backendStatus.isOnline}
            isReconnecting={isReconnecting}
            AI_CHAT_PLACEHOLDERS={AI_CHAT_PLACEHOLDERS}
          />
        </main>
      </div>

      {isSettingsOpen && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm flex items-center justify-center">
              <div className="animate-spin w-6 h-6 border-2 border-violet-500 border-t-transparent rounded-full" />
            </div>
          }
        >
          <SettingsModal
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            onUpgradeClick={() => {
              setIsSettingsOpen(false);
              setShowPlansModal(true);
            }}
          />
        </Suspense>
      )}
    </>
  );
}

export default function ChatPage() {
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showPlansModal, setShowPlansModal] = useState(false);

  const toast = useToast();
  const { user, loading: authLoading, refreshUser } = useAuth();

  useEffect(() => {
    if (!authLoading && !user) setShowAuthModal(true);
    else setShowAuthModal(false);
  }, [user, authLoading]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[var(--bg-app)] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <SidebarProvider open={open} setOpen={setOpen} locked={locked} setLocked={setLocked}>
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => {
          if (user) setShowAuthModal(false);
        }}
        initialMode="login"
        requireAuth={!user}
      />
      <ChatPageContent
        open={open}
        setOpen={setOpen}
        locked={locked}
        setLocked={setLocked}
        showPlansModal={showPlansModal}
        setShowPlansModal={setShowPlansModal}
      />
      {showPlansModal && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm flex items-center justify-center">
              <div className="animate-spin w-6 h-6 border-2 border-violet-500 border-t-transparent rounded-full" />
            </div>
          }
        >
          <PlansModal
            isOpen={showPlansModal}
            onClose={() => setShowPlansModal(false)}
            onPlanSelect={async () => {
              await refreshUser?.();
              toast.success('Plan updated successfully');
            }}
          />
        </Suspense>
      )}
    </SidebarProvider>
  );
}
