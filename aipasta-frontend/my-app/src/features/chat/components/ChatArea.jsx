import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import {
  IconBrain,
  IconCode,
  IconSparkles,
  IconScale,
  IconFeather,
  IconArrowDown,
  IconAdjustmentsHorizontal,
} from '@tabler/icons-react';
import PremiumChatMessage from '../../../components/chat/PremiumChatMessage';
import { MultiResponseContainer } from '../../../features';

const STARTER_PROMPTS = [
  {
    id: 'code-architecture',
    title: 'Code Architecture',
    description: 'Design scalable systems, APIs, and clean patterns.',
    prompt:
      'Design a resilient rate-limiter middleware in Node.js using a Redis sliding window, including edge cases and error handling.',
    icon: IconCode,
    accent:
      'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 ring-blue-200/70 dark:ring-blue-800/60',
  },
  {
    id: 'deep-reasoning',
    title: 'Deep Reasoning',
    description: 'Break down complex trade-offs step by step.',
    prompt:
      'Walk through the engineering trade-offs between strong consistency and eventual consistency in globally distributed databases.',
    icon: IconBrain,
    accent:
      'text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/30 ring-purple-200/70 dark:ring-purple-800/60',
  },
  {
    id: 'compare-summarize',
    title: 'Compare & Summarize',
    description: 'Contrast technologies with clear decision criteria.',
    prompt:
      'Compare REST, GraphQL, and gRPC across latency, caching, schema evolution, and browser support in a concise table.',
    icon: IconScale,
    accent:
      'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 ring-emerald-200/70 dark:ring-emerald-800/60',
  },
  {
    id: 'creative-writing',
    title: 'Creative Writing',
    description: 'Draft crisp, human-sounding copy and stories.',
    prompt:
      'Write a sharp 150-word product launch announcement for a multi-model AI workspace that sounds thoughtful and direct, without buzzwords.',
    icon: IconFeather,
    accent:
      'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 ring-amber-200/70 dark:ring-amber-800/60',
  },
];

const BUTTON_MOTION =
  'transition-[transform,background-color,border-color,box-shadow,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

const getLoadingCount = (loadingStates) => {
  if (!loadingStates) return 0;
  if (Array.isArray(loadingStates)) return loadingStates.length;
  if (loadingStates instanceof Map) {
    return Array.from(loadingStates.values()).filter(Boolean).length;
  }
  return 0;
};

const parseModelLabel = (modelString = '', fallbackProvider = 'OpenRouter') => {
  const parts = String(modelString).split('/');
  if (parts.length > 1) {
    return {
      provider: parts[0] || fallbackProvider,
      name: parts.slice(1).join('/') || modelString,
    };
  }
  return {
    provider: fallbackProvider,
    name: modelString || 'AI Assistant',
  };
};

const ChatArea = ({
  messages = [],
  conversationFlow = [],
  selectedModels = [],
  isSubmitting = false,
  hasActiveResponses = false,
  messagesEndRef,
  layoutMode = 'columns',
  onSelectPrompt,
  onOpenModelModal,
}) => {
  const scrollContainerRef = useRef(null);
  const localEndRef = useRef(null);
  const isNearBottomRef = useRef(true);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const safeFlow = useMemo(
    () => (Array.isArray(conversationFlow) ? conversationFlow : []),
    [conversationFlow]
  );
  const safeModels = Array.isArray(selectedModels) ? selectedModels : [];
  const isEmpty = safeFlow.length === 0 && (!Array.isArray(messages) || messages.length === 0);

  const setEndNode = useCallback(
    (node) => {
      localEndRef.current = node;
      if (!messagesEndRef) return;
      if (typeof messagesEndRef === 'function') {
        messagesEndRef(node);
      } else {
        messagesEndRef.current = node;
      }
    },
    [messagesEndRef]
  );

  const scrollToLatest = useCallback((behavior = 'smooth') => {
    const endEl = localEndRef.current;
    if (endEl && typeof endEl.scrollIntoView === 'function') {
      endEl.scrollIntoView({ behavior, block: 'end' });
    } else if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
  }, []);

  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    const nearBottom = distanceFromBottom < 120;
    isNearBottomRef.current = nearBottom;
    setShowJumpToLatest(!nearBottom && safeFlow.length > 0);
  }, [safeFlow.length]);

  useEffect(() => {
    if (safeFlow.length === 0) {
      setShowJumpToLatest(false);
      isNearBottomRef.current = true;
      return;
    }
    if (isNearBottomRef.current) {
      const behavior = hasActiveResponses ? 'auto' : 'smooth';
      const endEl = localEndRef.current;
      if (endEl && typeof endEl.scrollIntoView === 'function') {
        endEl.scrollIntoView({ behavior, block: 'end' });
      }
    }
  }, [safeFlow, isSubmitting, hasActiveResponses]);

  const findPrecedingUserMessage = (currentIndex) => {
    for (let i = currentIndex - 1; i >= 0; i -= 1) {
      const candidate = safeFlow[i];
      if (candidate?.type === 'message' && candidate?.data?.isUser) {
        return candidate.data;
      }
    }
    return null;
  };

  return (
    <div className="relative flex-1 min-h-0 flex flex-col bg-gray-50/70 dark:bg-neutral-900/50">
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto scrollbar-custom mobile-scroll py-4 sm:py-6 chat-window"
      >
        {isEmpty ? (
          <div className="max-w-3xl mx-auto px-4 py-8 sm:py-12">
            {/* Clean Hero Header */}
            <div className="text-center mb-8">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 ring-1 ring-purple-200 dark:ring-purple-800/60 mb-4">
                <IconSparkles className="w-6 h-6" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100 mb-2">
                Compare AI perspectives in one thread
              </h2>
              <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 max-w-xl mx-auto">
                Send a prompt once and evaluate answers side by side across your selected models.
              </p>

              {/* Selected Models Status Pill */}
              <div className="mt-5 inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-full bg-white dark:bg-neutral-800 ring-1 ring-neutral-200 dark:ring-neutral-700 shadow-sm">
                <span
                  className={`w-2 h-2 rounded-full ${
                    safeModels.length > 0 ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                {safeModels.length === 0 ? (
                  <>
                    <span className="text-xs sm:text-sm font-medium text-neutral-700 dark:text-neutral-300">
                      No models selected yet
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenModelModal?.()}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-600 hover:bg-purple-700 text-white ${BUTTON_MOTION}`}
                    >
                      <IconAdjustmentsHorizontal className="w-3.5 h-3.5" />
                      Choose Models
                    </button>
                  </>
                ) : (
                  <>
                    <span className="text-xs sm:text-sm font-medium text-neutral-700 dark:text-neutral-200">
                      {safeModels.length} model{safeModels.length === 1 ? '' : 's'} active:
                    </span>
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      {safeModels.slice(0, 3).map((m, idx) => (
                        <span
                          key={m?.id || m?.modelId || idx}
                          className="px-2 py-0.5 rounded-full text-xs font-medium bg-purple-50 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300"
                        >
                          {m?.name || m?.id}
                        </span>
                      ))}
                      {safeModels.length > 3 && (
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-neutral-100 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300">
                          +{safeModels.length - 3} more
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenModelModal?.()}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold text-purple-700 dark:text-purple-300 bg-purple-100/80 dark:bg-purple-900/40 hover:bg-purple-200/80 dark:hover:bg-purple-900/60 ${BUTTON_MOTION}`}
                    >
                      Edit Models
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* 4 Clickable Starter Prompt Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {STARTER_PROMPTS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectPrompt?.(item.prompt)}
                    className={`group text-left p-4 rounded-xl bg-white dark:bg-neutral-800/90 ring-1 ring-neutral-200/90 dark:ring-neutral-700/90 hover:ring-purple-400/80 dark:hover:ring-purple-500/70 hover:bg-purple-50/30 dark:hover:bg-neutral-800 shadow-sm hover:shadow-md ${BUTTON_MOTION}`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ring-1 ${item.accent}`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 group-hover:text-purple-700 dark:group-hover:text-purple-300 transition-colors duration-150">
                          {item.title}
                        </div>
                        <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5 line-clamp-2">
                          {item.description}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="max-w-7xl mx-auto space-y-2">
            {safeFlow.map((item, index) => {
              if (item?.type === 'message' && item.data) {
                const message = item.data;
                const normalizedMessage = {
                  ...message,
                  attachments: message.attachments || message.files || [],
                };
                return (
                  <div key={message.id || `msg-${index}`}>
                    <PremiumChatMessage
                      message={normalizedMessage}
                      isUser={Boolean(message.isUser)}
                      streamingResponses={[]}
                      hasActiveResponses={false}
                      delay={0}
                    />
                  </div>
                );
              }

              if (item?.type === 'responses' && item.data) {
                const responseData = item.data;
                const responses = Array.isArray(responseData.responses)
                  ? responseData.responses
                  : [];
                const precedingUser = findPrecedingUserMessage(index);
                const turnAttachments =
                  precedingUser?.attachments || precedingUser?.files || [];

                const isSingleCompletedTurn =
                  responses.length === 1 &&
                  safeModels.length <= 1 &&
                  !responseData.hasActiveResponses &&
                  !responses[0]?.error;

                if (isSingleCompletedTurn) {
                  const single = responses[0];
                  const parsed = parseModelLabel(single.model, single.provider);
                  return (
                    <div key={single.id || `single-resp-${index}`}>
                      <PremiumChatMessage
                        message={{
                          id: single.id || `resp-${index}`,
                          content: single.content,
                          isUser: false,
                          timestamp: single.timestamp || responseData.timestamp,
                          model: {
                            id: single.modelId,
                            name: parsed.name,
                            provider: parsed.provider,
                          },
                          usage: single.usage || null,
                          cost: single.cost ?? null,
                          responseTime: single.responseTime ?? null,
                          tokensUsed:
                            single.usage?.totalTokens ??
                            (typeof single.cost === 'number' ? single.cost : undefined),
                          attachments: turnAttachments,
                        }}
                        isUser={false}
                        streamingResponses={[]}
                        hasActiveResponses={false}
                        delay={0}
                      />
                    </div>
                  );
                }

                return (
                  <div
                    key={`responses-${responseData.timestamp || index}-${index}`}
                    className="mb-6 px-2 sm:px-4"
                  >
                    <MultiResponseContainer
                      responses={responses}
                      timestamp={responseData.timestamp}
                      userMessage={precedingUser}
                      attachments={turnAttachments}
                      layoutMode={layoutMode}
                      defaultLayout={layoutMode}
                      isLoading={Boolean(responseData.hasActiveResponses)}
                      loadingModelCount={getLoadingCount(responseData.loadingStates)}
                    />
                  </div>
                );
              }

              return null;
            })}
          </div>
        )}

        {isSubmitting && !hasActiveResponses && (
          <div className="max-w-7xl mx-auto mb-6 px-4">
            <div className="inline-flex items-center gap-3 bg-white dark:bg-neutral-800 rounded-xl px-4 py-3 shadow-sm ring-1 ring-neutral-200 dark:ring-neutral-700">
              <div className="w-4 h-4 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
              <span className="text-sm font-medium text-neutral-700 dark:text-neutral-200">
                Preparing model responses...
              </span>
            </div>
          </div>
        )}

        <div ref={setEndNode} className="h-1" />
      </div>

      {/* Floating Jump to Latest button */}
      {showJumpToLatest && (
        <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center z-20 px-4">
          <button
            type="button"
            onClick={() => scrollToLatest('smooth')}
            aria-label="Jump to latest messages"
            className={`pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 shadow-lg hover:bg-neutral-800 dark:hover:bg-neutral-100 ${BUTTON_MOTION}`}
          >
            <IconArrowDown className="w-3.5 h-3.5" />
            <span>Jump to latest</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default ChatArea;
