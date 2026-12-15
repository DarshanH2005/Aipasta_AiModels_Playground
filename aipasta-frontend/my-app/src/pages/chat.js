import { useState, useRef, useEffect, useCallback, lazy, Suspense } from 'react';
import Head from 'next/head';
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
  IconLogout,
  IconPin,
  IconPinned,
  IconSettings,
  IconTrash,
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
  setShowPlansModal,
}) {
  const toast = useToast();
  const {
    user,
    credits,
    isAuthenticated,
    loading: authLoading,
    logout,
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
  const [, setError] = useState(null);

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

    const currentInput = inputValue;
    const currentFiles = attachedFiles;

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

  const sidebarLinks =
    user?.role === 'admin'
      ? [
          {
            label: 'Admin Panel',
            href: '/admin',
            icon: IconSettings,
          },
        ]
      : [];

  return (
    <>
      <Head>
        <title>AI Pasta - Chat</title>
        <meta
          name="description"
          content="Chat with AI models through AI Pasta"
        />
      </Head>

      {/* Model Selection Modal */}
      <ModelSelectionModal
        isOpen={showModelModal}
        onClose={() => setShowModelModal(false)}
        models={models}
        selectedModels={selectedModels}
        onModelsChange={setSelectedModels}
      />

      {/* Mobile-First Responsive Layout */}
      <div className="h-screen flex bg-gray-50 dark:bg-neutral-950 p-2 gap-2">
        {/* Enhanced Mobile Overlay */}
        {open && (
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40 lg:hidden transition-all duration-300 ease-in-out animate-in fade-in-0"
            onClick={() => setOpen(false)}
          />
        )}

        <Sidebar
          open={open}
          setOpen={setOpen}
          animate={true}
          locked={locked}
          setLocked={setLocked}
        >
          <SidebarBody
            className={`flex flex-col gap-2 h-full bg-white dark:bg-neutral-900 shadow-xl border border-gray-200 dark:border-neutral-800 p-4 transition-all duration-300 ease-in-out ${
              open
                ? 'fixed inset-y-0 left-0 z-50 w-80 lg:relative lg:w-auto rounded-none lg:rounded-xl transform translate-x-0'
                : 'rounded-xl transform -translate-x-full lg:translate-x-0'
            }`}
          >
            <div className="flex flex-col space-y-2 flex-shrink-0">
              {/* Logo Card */}
              <div
                className={`flex items-center ${
                  !(open || locked) ? 'justify-center p-2' : 'justify-between p-3'
                } bg-gray-50 dark:bg-neutral-800 rounded-lg shadow-sm`}
              >
                {!(open || locked) ? (
                  <div className="text-2xl">🍝</div>
                ) : (
                  <>
                    <div className="flex items-center space-x-3">
                      <div className="text-2xl">🍝</div>
                      <div className="font-bold text-xl text-neutral-800 dark:text-neutral-100 whitespace-nowrap overflow-hidden">
                        AI Pasta
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const newLocked = !locked;
                        setLocked(newLocked);
                        if (newLocked) {
                          setOpen(true);
                        }
                      }}
                      className={`p-2 rounded-lg transition-colors ${
                        locked
                          ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400'
                          : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-700 hover:text-neutral-700 dark:hover:text-neutral-200'
                      }`}
                      title={locked ? 'Unpin sidebar' : 'Pin sidebar open'}
                    >
                      {locked ? (
                        <IconPinned className="h-4 w-4" />
                      ) : (
                        <IconPin className="h-4 w-4" />
                      )}
                    </button>
                  </>
                )}
              </div>

              {/* Status Card */}
              <div
                className={`bg-white dark:bg-neutral-800 rounded-lg shadow-sm border border-gray-200 dark:border-neutral-700 ${
                  !(open || locked) ? 'p-2' : 'p-3'
                }`}
              >
                <div
                  className={`w-full flex items-center justify-center ${
                    !(open || locked) ? 'p-1' : 'p-2'
                  } rounded-lg ${
                    backendStatus.isOnline
                      ? 'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400'
                      : 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400'
                  }`}
                >
                  <div
                    className={`w-3 h-3 rounded-full ${
                      backendStatus.isOnline ? 'bg-green-500' : 'bg-red-500'
                    } ${!(open || locked) ? 'animate-pulse' : 'mr-2'}`}
                    title={
                      backendStatus.isOnline ? 'Backend Online' : 'Backend Offline'
                    }
                  />
                  {(open || locked) && (
                    <span className="text-xs font-medium">
                      {backendStatus.isOnline ? 'Backend Online' : 'Offline Mode'}
                    </span>
                  )}
                </div>
              </div>

              {/* Navigation */}
              {sidebarLinks.length > 0 && (
                <div className="flex flex-col gap-1 flex-shrink-0">
                  {sidebarLinks.map((link, idx) => (
                    <a
                      key={idx}
                      href={link.href}
                      className={`flex items-center ${
                        !(open || locked)
                          ? 'p-2 justify-center touch-target'
                          : 'p-3 sm:p-2 touch-target'
                      } rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 hover:text-neutral-800 dark:hover:text-neutral-100 transition-colors`}
                    >
                      <link.icon className="w-5 h-5" />
                      {(open || locked) && (
                        <span className="ml-3 text-sm font-medium whitespace-nowrap">
                          {link.label}
                        </span>
                      )}
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Chat History Card - Only show when open or locked */}
            {(open || locked) && (
              <div className="bg-white dark:bg-neutral-800 rounded-lg shadow-sm border border-gray-200 dark:border-neutral-700 p-3 flex-1 min-h-0 overflow-hidden flex flex-col">
                <div className="flex items-center justify-between mb-3 min-w-0 flex-shrink-0">
                  <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wider truncate">
                    Recent Chats
                  </div>
                  <button
                    type="button"
                    onClick={handleStartNewChat}
                    className="text-xs text-purple-600 hover:text-purple-700 dark:text-purple-400 dark:hover:text-purple-300 font-medium px-2 py-1 rounded-md hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors flex-shrink-0"
                  >
                    New Chat
                  </button>
                </div>

                <div className="overflow-hidden rounded-lg bg-gray-50 dark:bg-neutral-700 p-2 min-w-0 flex-1 flex flex-col relative">
                  {chatSessionsLoading ? (
                    <div className="text-xs text-neutral-400 dark:text-neutral-500 p-3 text-center">
                      Loading chats...
                    </div>
                  ) : chatSessions.length === 0 ? (
                    <div className="text-xs text-neutral-400 dark:text-neutral-500 p-3 text-center">
                      No chat history yet
                    </div>
                  ) : (
                    <>
                      <div className="space-y-0.5 flex-1 overflow-y-auto overflow-x-hidden scrollbar-custom min-w-0">
                        {!currentSessionId && (
                          <div className="grid grid-cols-[1fr] items-center group rounded-lg transition-all shadow-sm min-w-0 bg-purple-100 dark:bg-purple-900/30 border border-purple-200 dark:border-purple-800">
                            <div className="text-left p-2 text-xs transition-colors min-w-0 w-full">
                              <div className="font-medium truncate min-w-0 text-xs text-purple-700 dark:text-purple-300">
                                New Chat
                              </div>
                              <div className="text-purple-500 dark:text-purple-400 mt-0.5 truncate text-xs opacity-75">
                                Start typing to create...
                              </div>
                            </div>
                          </div>
                        )}
                        {chatSessions.map((session) => {
                          const sessionId = session._id || session.id;
                          return (
                            <div
                              key={sessionId}
                              className={`grid grid-cols-[1fr_auto] items-center group rounded-lg transition-all shadow-sm min-w-0 ${
                                currentSessionId === sessionId
                                  ? 'bg-purple-100 dark:bg-purple-900/30 border border-purple-200 dark:border-purple-800'
                                  : 'bg-white dark:bg-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-700 border border-transparent hover:border-gray-200 dark:hover:border-neutral-700'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleLoadChat(sessionId)}
                                className="text-left p-3 sm:p-2 text-xs transition-colors min-w-0 w-full touch-target"
                              >
                                <div
                                  className={`font-medium truncate min-w-0 text-xs ${
                                    currentSessionId === sessionId
                                      ? 'text-purple-700 dark:text-purple-300'
                                      : 'text-neutral-600 dark:text-neutral-400'
                                  }`}
                                >
                                  {session.title || 'Untitled Chat'}
                                </div>
                                <div className="text-neutral-400 dark:text-neutral-500 mt-0.5 truncate text-xs opacity-75">
                                  {new Date(session.createdAt).toLocaleDateString()}
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDeleteSession(sessionId, () => setMessages([]))
                                }
                                className="opacity-0 group-hover:opacity-100 p-1.5 text-neutral-400 hover:text-red-500 transition-all rounded-md hover:bg-red-50 dark:hover:bg-red-900/20 flex-shrink-0"
                                title="Delete chat"
                              >
                                <IconTrash className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      {chatSessions.length > 8 && (
                        <div className="absolute bottom-0 left-0 right-0 h-4 bg-gradient-to-t from-gray-50 dark:from-neutral-700 to-transparent pointer-events-none rounded-b-lg"></div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Sidebar footer - only show when expanded */}
            {(open || locked) && (
              <SidebarFooter className="px-0">
                <div className="bg-white dark:bg-neutral-800 rounded-lg shadow-sm border border-gray-200 dark:border-neutral-700 p-3 space-y-2">
                  <div className="flex items-center p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-neutral-700 transition-colors">
                    <ThemeToggle size="sm" />
                    <span className="ml-3 text-sm font-medium text-neutral-700 dark:text-neutral-200">
                      Theme
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={logout}
                    className="w-full flex items-center p-2 rounded-lg text-neutral-700 dark:text-neutral-200 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                  >
                    <IconLogout className="w-5 h-5" />
                    <span className="ml-3 text-sm font-medium">Logout</span>
                  </button>
                </div>
              </SidebarFooter>
            )}
          </SidebarBody>
        </Sidebar>

        {/* Main Chat Area */}
        <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-neutral-900 rounded-none sm:rounded-xl shadow-sm border-0 sm:border border-gray-200 dark:border-neutral-800 relative">
          <ChatHeader
            open={open}
            setOpen={setOpen}
            selectedModels={selectedModels}
            modelsLoading={modelsLoading}
            setShowModelModal={setShowModelModal}
            setIsSettingsOpen={setIsSettingsOpen}
            logout={logout}
          />

          <ChatArea
            messages={messages}
            conversationFlow={conversationFlow}
            selectedModels={selectedModels}
            isSubmitting={isSubmitting}
            hasActiveResponses={hasActiveResponses}
            messagesEndRef={messagesEndRef}
          />

          <ChatInputBar
            inputValue={inputValue}
            setInputValue={setInputValue}
            attachedFiles={attachedFiles}
            isSubmitting={isSubmitting}
            hasActiveResponses={hasActiveResponses}
            selectedModels={selectedModels}
            credits={credits}
            isAuthenticated={isAuthenticated}
            isClient={isClient}
            sendMessage={sendMessage}
            backendOnline={backendStatus.isOnline}
            isReconnecting={isReconnecting}
            AI_CHAT_PLACEHOLDERS={AI_CHAT_PLACEHOLDERS}
          />
        </div>
      </div>

      {isSettingsOpen && (
        <Suspense
          fallback={
            <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50">
              <div className="animate-spin w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full" />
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
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-neutral-950">
        <div className="animate-spin w-8 h-8 border-4 border-purple-600 border-t-transparent rounded-full" />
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
        setShowPlansModal={setShowPlansModal}
      />
      {showPlansModal && (
        <Suspense
          fallback={
            <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50">
              <div className="animate-spin w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full" />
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
