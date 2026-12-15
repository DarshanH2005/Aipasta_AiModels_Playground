import React, { memo, useState, useEffect, useRef } from 'react';
import {
  IconChevronDown,
  IconChevronUp,
  IconCopy,
  IconCheck,
  IconLoader2,
  IconRobot,
  IconRefresh,
  IconAlertCircle,
  IconClock,
} from '@tabler/icons-react';
import MarkdownRenderer from '../../../shared/components/MarkdownRenderer';

const INTERACTIVE_BTN =
  'transition-[transform,background-color,color,opacity,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

export const getProviderInfo = (modelString = '', explicitProvider = '') => {
  const raw = String(modelString || '');
  const parts = raw.split('/').filter(Boolean);
  if (parts.length > 1) {
    return {
      provider: explicitProvider || parts[0] || 'OpenRouter',
      modelName: parts.slice(1).join('/') || raw,
    };
  }
  return {
    provider: explicitProvider || 'OpenRouter',
    modelName: raw || 'Unknown Model',
  };
};

export const getProviderBadgeClass = (provider = '') => {
  const colors = {
    openai:
      'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:ring-emerald-800/60',
    anthropic:
      'bg-orange-50 text-orange-800 ring-1 ring-orange-200 dark:bg-orange-900/30 dark:text-orange-300 dark:ring-orange-800/60',
    google:
      'bg-blue-50 text-blue-800 ring-1 ring-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:ring-blue-800/60',
    cohere:
      'bg-purple-50 text-purple-800 ring-1 ring-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:ring-purple-800/60',
    meta:
      'bg-sky-50 text-sky-800 ring-1 ring-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:ring-sky-800/60',
    mistral:
      'bg-rose-50 text-rose-800 ring-1 ring-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:ring-rose-800/60',
    deepseek:
      'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:ring-indigo-800/60',
    openrouter:
      'bg-purple-50 text-purple-800 ring-1 ring-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:ring-purple-800/60',
    default:
      'bg-neutral-100 text-neutral-800 ring-1 ring-neutral-200 dark:bg-neutral-800 dark:text-neutral-200 dark:ring-neutral-700',
  };

  return colors[String(provider || '').toLowerCase()] || colors.default;
};

export const formatResponseCost = (response) => {
  if (!response) return null;

  const tokenCount =
    response.tokensUsed ??
    response.tokens ??
    response.usage?.totalTokens ??
    null;

  const rawCost = response.cost;
  if (rawCost && typeof rawCost === 'object') {
    if (typeof rawCost.usd === 'number' && Number.isFinite(rawCost.usd)) {
      if (rawCost.usd === 0) return 'Free';
      const formatted = Number(rawCost.usd)
        .toFixed(6)
        .replace(/0+$/, '')
        .replace(/\.$/, '');
      return `$${formatted || '0'}`;
    }
    if (typeof rawCost.tokens === 'number' && Number.isFinite(rawCost.tokens)) {
      return `${rawCost.tokens.toLocaleString()} tok`;
    }
  }

  if (typeof rawCost === 'number' && Number.isFinite(rawCost)) {
    if (rawCost === 0) return 'Free';
    if (rawCost > 0 && rawCost < 1) {
      const formatted = Number(rawCost)
        .toFixed(6)
        .replace(/0+$/, '')
        .replace(/\.$/, '');
      return `$${formatted || '0'}`;
    }
    if (Number.isInteger(rawCost)) {
      return `${rawCost.toLocaleString()} tok`;
    }
    const formatted = Number(rawCost)
      .toFixed(4)
      .replace(/0+$/, '')
      .replace(/\.$/, '');
    return `$${formatted || '0'}`;
  }

  if (typeof tokenCount === 'number' && Number.isFinite(tokenCount) && tokenCount > 0) {
    return `${tokenCount.toLocaleString()} tok`;
  }

  return null;
};

export const formatResponseTime = (response, fallbackTimestamp) => {
  if (typeof response?.responseTime === 'number' && response.responseTime > 0) {
    return response.responseTime >= 1000
      ? `${(response.responseTime / 1000).toFixed(1)}s`
      : `${Math.round(response.responseTime)}ms`;
  }
  const ts = response?.timestamp || fallbackTimestamp;
  if (!ts) return null;
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const StreamingResponseCard = memo(
  ({
    response,
    timestamp,
    attachments = [],
    defaultExpanded = false,
    onToggle,
    onRetryModel,
  }) => {
    const [isExpanded, setIsExpanded] = useState(defaultExpanded);
    const [copied, setCopied] = useState(false);
    const contentRef = useRef(null);
    const copyTimerRef = useRef(null);
    const shouldAutoScrollRef = useRef(true);

    useEffect(() => {
      return () => {
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      };
    }, []);

    // Auto-scroll directly on the overflow-y-auto container while streaming
    useEffect(() => {
      if (!isExpanded || !response?.content) return;
      const container = contentRef.current;
      if (container && shouldAutoScrollRef.current) {
        container.scrollTop = container.scrollHeight;
      }
    }, [response?.content, isExpanded]);

    const handleScroll = (e) => {
      const container = e.currentTarget;
      const distanceFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      shouldAutoScrollRef.current = distanceFromBottom < 24;
    };

    const handleToggle = () => {
      const next = !isExpanded;
      setIsExpanded(next);
      onToggle?.(next);
    };

    const handleCopy = async () => {
      if (!response?.content) return;
      try {
        await navigator.clipboard.writeText(response.content);
        setCopied(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
      } catch (error) {
        console.error('Failed to copy text:', error);
      }
    };

    if (!response) {
      return (
        <div className="rounded-xl p-4 bg-white dark:bg-neutral-800 ring-1 ring-neutral-200 dark:ring-neutral-700">
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            No response available
          </p>
        </div>
      );
    }

    const { provider, modelName } = getProviderInfo(
      response.model,
      response.provider
    );
    const hasError = Boolean(response.error);
    const isStreaming = !response.isComplete && !hasError;
    const costLabel = formatResponseCost(response);
    const timeLabel = formatResponseTime(response, timestamp);

    return (
      <article className="rounded-xl bg-white dark:bg-neutral-800/95 ring-1 ring-neutral-200 dark:ring-neutral-700 shadow-sm overflow-hidden">
        {/* Header with accessible collapse trigger + sibling action buttons */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-neutral-50/80 dark:bg-neutral-900/50 border-b border-neutral-200 dark:border-neutral-700/80">
          <button
            type="button"
            onClick={handleToggle}
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} response from ${modelName}`}
            className={`flex items-center gap-2.5 flex-1 min-w-0 text-left rounded-lg py-0.5 pr-2 ${INTERACTIVE_BTN}`}
          >
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-semibold min-w-0 max-w-full ${getProviderBadgeClass(
                provider
              )}`}
            >
              <IconRobot
                className={`w-3.5 h-3.5 flex-shrink-0 ${
                  isStreaming ? 'animate-pulse text-purple-500' : ''
                }`}
              />
              <span className="truncate">{modelName}</span>
            </span>

            <span className="hidden sm:inline text-xs text-neutral-500 dark:text-neutral-400 truncate">
              {provider}
            </span>

            {/* Status Badge */}
            {hasError ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 flex-shrink-0">
                <IconAlertCircle className="w-3 h-3" />
                Error
              </span>
            ) : isStreaming ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 flex-shrink-0">
                <IconLoader2 className="w-3 h-3 animate-spin" />
                Streaming
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 flex-shrink-0">
                Done
              </span>
            )}
          </button>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {costLabel && (
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-medium bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 ring-1 ring-neutral-200 dark:ring-neutral-700">
                {costLabel}
              </span>
            )}
            {timeLabel && (
              <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                <IconClock className="w-3 h-3" />
                {timeLabel}
              </span>
            )}
            {hasError && typeof onRetryModel === 'function' && (
              <button
                type="button"
                onClick={() => onRetryModel(response)}
                aria-label={`Retry ${modelName}`}
                title="Retry model"
                className={`p-1.5 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-700 ${INTERACTIVE_BTN}`}
              >
                <IconRefresh className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              disabled={!response.content}
              aria-label={`Copy response from ${modelName}`}
              title="Copy response"
              className={`p-1.5 rounded-lg text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-200/70 dark:hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed ${INTERACTIVE_BTN}`}
            >
              {copied ? (
                <IconCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <IconCopy className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={handleToggle}
              aria-expanded={isExpanded}
              aria-label={isExpanded ? 'Collapse response' : 'Expand response'}
              className={`p-1.5 rounded-lg text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-200/70 dark:hover:bg-neutral-700 ${INTERACTIVE_BTN}`}
            >
              {isExpanded ? (
                <IconChevronUp className="w-4 h-4" />
              ) : (
                <IconChevronDown className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Expandable Body */}
        {isExpanded && (
          <div className="p-4 space-y-3">
            {Array.isArray(attachments) && attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((attachment, idx) => (
                  <span
                    key={attachment?.id || idx}
                    className="inline-flex items-center px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-700/70 text-xs text-neutral-700 dark:text-neutral-300"
                  >
                    {attachment?.name || `Attachment ${idx + 1}`}
                  </span>
                ))}
              </div>
            )}

            {hasError ? (
              <div className="rounded-xl bg-red-50 dark:bg-red-900/20 ring-1 ring-red-200 dark:ring-red-800/50 p-3.5 text-sm text-red-700 dark:text-red-300">
                <p className="font-semibold mb-1">Model request failed</p>
                <p className="whitespace-pre-wrap break-words">{response.error}</p>
              </div>
            ) : response.content ? (
              <div>
                <div
                  ref={contentRef}
                  onScroll={handleScroll}
                  className="max-h-[400px] overflow-y-auto scrollbar-custom pr-1"
                >
                  <MarkdownRenderer
                    content={response.content}
                    className="leading-relaxed text-sm sm:text-[15px]"
                    enableSyntaxHighlighting={true}
                    enableGfm={true}
                  />
                </div>
                {isStreaming && (
                  <div className="flex items-center gap-2 mt-2.5 text-xs text-blue-600 dark:text-blue-400 font-medium">
                    <IconLoader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Generating response...</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-center py-6 text-sm text-neutral-500 dark:text-neutral-400">
                <IconLoader2 className="w-4 h-4 animate-spin mr-2" />
                Waiting for response...
              </div>
            )}
          </div>
        )}
      </article>
    );
  }
);

StreamingResponseCard.displayName = 'StreamingResponseCard';

export default StreamingResponseCard;
