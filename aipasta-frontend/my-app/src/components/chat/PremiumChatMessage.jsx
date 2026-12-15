"use client";

import { useState, memo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  IconRobot,
  IconCopy,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconAlertCircle,
  IconClock,
  IconCoins,
  IconCpu,
  IconFile,
} from '@tabler/icons-react';
import { SlideUp, TypingAnimation, SkeletonLoader } from '../animations';
import MarkdownRenderer from '../../shared/components/MarkdownRenderer';

const EASE_OUT = [0.23, 1, 0.32, 1];

function formatLatency(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms) || ms <= 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatCostValue(cost) {
  if (cost === null || cost === undefined) return null;
  if (typeof cost === 'number') {
    if (cost === 0) return 'Free';
    return Number.isInteger(cost) ? `${cost} TOK` : `$${cost.toFixed(4)}`;
  }
  if (typeof cost === 'object') {
    const tokens = cost.tokens ?? cost.totalTokens;
    if (typeof tokens === 'number') return `${tokens.toLocaleString()} TOK`;
    const usd = cost.usd ?? cost.total;
    if (typeof usd === 'number') return `$${usd.toFixed(4)}`;
  }
  return null;
}

function extractTokenCount(message) {
  if (!message) return null;
  const usageTotal =
    message.usage?.total_tokens ??
    message.usage?.totalTokens ??
    (typeof message.usage?.prompt_tokens === 'number' &&
    typeof message.usage?.completion_tokens === 'number'
      ? message.usage.prompt_tokens + message.usage.completion_tokens
      : null);
  const value = usageTotal ?? message.tokensUsed ?? message.totalTokens ?? message.tokens;
  return typeof value === 'number' && value > 0 ? value : null;
}

function normalizeModelBadge(model) {
  if (!model) return { provider: 'AI', name: 'Assistant' };
  const rawName = model.name || model.id || 'Assistant';
  const rawProvider = model.provider || '';
  if (rawName.includes('/') && (!rawProvider || rawName.toLowerCase().startsWith(`${rawProvider.toLowerCase()}/`))) {
    const [parsedProvider, ...rest] = rawName.split('/');
    return {
      provider: rawProvider || parsedProvider || 'AI',
      name: rest.join('/') || rawName,
    };
  }
  return {
    provider: rawProvider || 'OpenRouter',
    name: rawName,
  };
}

const PremiumChatMessage = memo(
  ({
    message,
    isUser,
    streamingResponses,
    hasActiveResponses,
    isStreaming = false,
    delay = 0,
  }) => {
    const [imageLoaded, setImageLoaded] = useState({});
    const [isExpanded, setIsExpanded] = useState(true);
    const [copied, setCopied] = useState(false);

    const handleImageLoad = (fileKey) => {
      setImageLoaded((prev) => ({ ...prev, [fileKey]: true }));
    };

    const handleCopy = async (text) => {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch (err) {
        console.error('Failed to copy text:', err);
      }
    };

    // Fallback branch if streamingResponses array is passed directly
    if (!isUser && streamingResponses && streamingResponses.length > 0) {
      return (
        <SlideUp delay={delay} className="flex justify-start mb-4 px-3 sm:px-5">
          <div className="max-w-4xl w-full rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/90 dark:bg-zinc-900/90 shadow-sm p-4">
            {hasActiveResponses && (
              <div className="flex items-center gap-2.5 text-violet-600 dark:text-violet-400">
                <IconRobot className="w-5 h-5 animate-pulse" aria-hidden="true" />
                <span className="text-sm font-medium">Models are responding</span>
                <TypingAnimation />
              </div>
            )}
          </div>
        </SlideUp>
      );
    }

    if (!message) return null;

    const displayContent = message.content || '';
    const isLongMessage = !isUser && displayContent.length > 3500;
    const isFailed = message.status === 'failed' || Boolean(message.error);
    const errorMessage =
      typeof message.error === 'string'
        ? message.error
        : message.error?.message || 'The model failed to generate a response.';

    const attachments = message.attachments?.length
      ? message.attachments
      : message.files || [];

    const { provider, name: modelName } = normalizeModelBadge(message.model);
    const latencyText = formatLatency(message.responseTime ?? message.latency);
    const tokenCount = extractTokenCount(message);
    const costText = formatCostValue(message.cost);

    return (
      <SlideUp
        delay={delay}
        className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-5 px-3 sm:px-5`}
      >
        <div
          className={`w-full ${
            isUser
              ? 'max-w-[90%] sm:max-w-[75%] rounded-2xl rounded-br-md bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-600/15 border border-violet-500/40'
              : 'max-w-[96%] sm:max-w-[84%] rounded-2xl rounded-bl-md bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200/90 dark:border-white/10 shadow-sm'
          } transition-shadow duration-200`}
        >
          {/* Assistant Header: Model Badge + Metadata Pills */}
          {!isUser && (message.model || latencyText || tokenCount || costText) && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] rounded-t-2xl">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
                  <IconRobot className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {modelName}
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-200/80 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-300/60 dark:border-white/10">
                  {provider}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium tabular-nums text-slate-600 dark:text-zinc-400">
                {latencyText && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-zinc-800/80 border border-slate-200/80 dark:border-white/10">
                    <IconClock className="w-3 h-3 text-sky-500" aria-hidden="true" />
                    <span>{latencyText}</span>
                  </span>
                )}
                {tokenCount && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-zinc-800/80 border border-slate-200/80 dark:border-white/10">
                    <IconCpu className="w-3 h-3 text-violet-500" aria-hidden="true" />
                    <span>{tokenCount.toLocaleString()} tok</span>
                  </span>
                )}
                {costText && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-zinc-800/80 border border-slate-200/80 dark:border-white/10">
                    <IconCoins className="w-3 h-3 text-amber-500" aria-hidden="true" />
                    <span>{costText}</span>
                  </span>
                )}
              </div>
            </div>
          )}

          <div className={isUser ? 'px-4 py-3.5' : 'p-4 sm:p-5'}>
            {/* Error Banner when status === 'failed' or error exists */}
            {isFailed && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 p-3 text-sm text-rose-800 dark:text-rose-200"
              >
                <IconAlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-xs uppercase tracking-wider text-rose-700 dark:text-rose-300 mb-0.5">
                    Response failed
                  </p>
                  <p className="text-sm leading-relaxed break-words">{errorMessage}</p>
                </div>
              </div>
            )}

            {/* Message Content */}
            {displayContent && (
              <div>
                {isUser ? (
                  <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words text-white">
                    {displayContent}
                  </p>
                ) : (
                  <div className="relative">
                    <div
                      className={
                        isLongMessage && !isExpanded
                          ? 'max-h-[420px] overflow-hidden relative'
                          : ''
                      }
                    >
                      <MarkdownRenderer content={displayContent} />
                      {isLongMessage && !isExpanded && (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-white dark:from-zinc-900 to-transparent" />
                      )}
                    </div>

                    {isStreaming && (
                      <div className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-violet-600 dark:text-violet-400">
                        <TypingAnimation />
                        <span>Streaming response</span>
                      </div>
                    )}

                    {isLongMessage && (
                      <button
                        type="button"
                        onClick={() => setIsExpanded((prev) => !prev)}
                        className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-violet-600 dark:text-violet-400 hover:text-violet-700 dark:hover:text-violet-300 active:scale-[0.97] transition-[transform,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-md px-1.5 py-1"
                      >
                        {isExpanded ? (
                          <>
                            <IconChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Show less</span>
                          </>
                        ) : (
                          <>
                            <IconChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Show full response</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Responsive Attachments (supports files & attachments) */}
            {attachments.length > 0 && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {attachments.map((attachment, idx) => {
                  const key = attachment.id || `${attachment.name || 'file'}-${idx}`;
                  const mime = attachment.type || '';
                  const src = attachment.url || attachment.preview;
                  const fileName = attachment.name || 'Attachment';

                  if (mime.startsWith('image/') && src) {
                    return (
                      <div
                        key={key}
                        className={`relative overflow-hidden rounded-xl border ${
                          isUser
                            ? 'border-white/20 bg-black/15'
                            : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-zinc-800/60'
                        }`}
                      >
                        {!imageLoaded[key] && (
                          <SkeletonLoader width="100%" height="140px" rounded="rounded-none" />
                        )}
                        <img
                          src={src}
                          alt={fileName}
                          loading="lazy"
                          onLoad={() => handleImageLoad(key)}
                          className={`w-full max-h-60 object-cover transition-opacity duration-200 ${
                            imageLoaded[key] ? 'opacity-100' : 'opacity-0 absolute inset-0'
                          }`}
                        />
                        <div
                          className={`px-2.5 py-1.5 text-[11px] truncate ${
                            isUser
                              ? 'text-white/85 bg-black/20'
                              : 'text-slate-600 dark:text-zinc-400'
                          }`}
                        >
                          {fileName}
                        </div>
                      </div>
                    );
                  }

                  if (mime.startsWith('audio/') && src) {
                    return (
                      <div
                        key={key}
                        className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-black/5 dark:bg-white/5 p-3"
                      >
                        <div className="text-xs font-medium mb-2 truncate">{fileName}</div>
                        <audio controls className="w-full h-9" src={src} />
                      </div>
                    );
                  }

                  if (mime.startsWith('video/') && src) {
                    return (
                      <div
                        key={key}
                        className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-black/5 dark:bg-white/5 p-2"
                      >
                        <video
                          controls
                          className="w-full max-h-56 rounded-lg"
                          src={src}
                        />
                        <div className="mt-1.5 px-1 text-xs truncate opacity-80">{fileName}</div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={key}
                      className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs border ${
                        isUser
                          ? 'bg-white/10 border-white/20 text-white'
                          : 'bg-slate-50 dark:bg-zinc-800/70 border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300'
                      }`}
                    >
                      <IconFile className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate font-medium">{fileName}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Footer: Copy & Timestamp */}
            <div
              className={`mt-3 pt-2.5 border-t flex items-center justify-between gap-3 text-xs ${
                isUser
                  ? 'border-white/15 text-violet-100/80'
                  : 'border-slate-200/70 dark:border-white/10 text-slate-500 dark:text-zinc-500'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {message.timestamp && (
                  <time dateTime={new Date(message.timestamp).toISOString()} className="tabular-nums">
                    {new Date(message.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                )}
                {isUser && (message.totalTokens || message.tokens) && (
                  <span className="tabular-nums">
                    · {(message.totalTokens || message.tokens).toLocaleString()} TOK
                    {message.modelCount ? ` (${message.modelCount} models)` : ''}
                  </span>
                )}
              </div>

              {!isUser && displayContent && (
                <button
                  type="button"
                  onClick={() => handleCopy(displayContent)}
                  aria-label={copied ? 'Copied response' : 'Copy response'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 active:scale-[0.97] transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {copied ? (
                      <motion.span
                        key="check"
                        initial={{ scale: 0.9, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.9, opacity: 0 }}
                        transition={{ duration: 0.14, ease: EASE_OUT }}
                        className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400"
                      >
                        <IconCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copied</span>
                      </motion.span>
                    ) : (
                      <motion.span
                        key="copy"
                        initial={{ scale: 0.9, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.9, opacity: 0 }}
                        transition={{ duration: 0.14, ease: EASE_OUT }}
                        className="inline-flex items-center gap-1"
                      >
                        <IconCopy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              )}
            </div>
          </div>
        </div>
      </SlideUp>
    );
  }
);

PremiumChatMessage.displayName = 'PremiumChatMessage';

export default PremiumChatMessage;
