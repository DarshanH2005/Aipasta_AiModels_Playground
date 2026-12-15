import React, { useState, useEffect, useRef } from 'react';
import {
  IconCopy,
  IconCheck,
  IconRobot,
  IconLoader2,
  IconMaximize,
  IconMinimize,
  IconExternalLink,
  IconX,
  IconAlertCircle,
  IconClock,
  IconRefresh,
} from '@tabler/icons-react';
import MarkdownRenderer from '../../../shared/components/MarkdownRenderer';
import {
  getProviderInfo,
  getProviderBadgeClass,
  formatResponseCost,
  formatResponseTime,
} from './StreamingResponseCard';

const INTERACTIVE_BTN =
  'transition-[transform,background-color,color,opacity,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

const ColumnResponseLayout = ({
  responses = [],
  timestamp,
  attachments = [],
  onRetryModel,
}) => {
  const [copiedStates, setCopiedStates] = useState({});
  const [expandedCards, setExpandedCards] = useState(() => new Set([0, 1, 2]));
  const [popupContent, setPopupContent] = useState(null);
  const [showPopup, setShowPopup] = useState(false);
  const copyTimersRef = useRef({});

  // Reset expanded state and close any open popup when turn timestamp changes
  useEffect(() => {
    setExpandedCards(new Set([0, 1, 2]));
    setShowPopup(false);
    setPopupContent(null);
  }, [timestamp]);

  useEffect(() => {
    const timers = copyTimersRef.current;
    return () => {
      Object.values(timers).forEach((timerId) => clearTimeout(timerId));
    };
  }, []);

  const closePopup = () => {
    setShowPopup(false);
    setPopupContent(null);
  };

  // Handle Escape key for expanded dialog
  useEffect(() => {
    if (!showPopup) return undefined;
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        closePopup();
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showPopup]);

  const handleCopy = async (content, key) => {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedStates((prev) => ({ ...prev, [key]: true }));
      if (copyTimersRef.current[key]) {
        clearTimeout(copyTimersRef.current[key]);
      }
      copyTimersRef.current[key] = setTimeout(() => {
        setCopiedStates((prev) => ({ ...prev, [key]: false }));
      }, 2000);
    } catch (error) {
      console.error('Failed to copy text:', error);
    }
  };

  const handleToggleExpand = (index) => {
    setExpandedCards((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const handlePopup = (response, index) => {
    const { provider, modelName } = getProviderInfo(
      response?.model,
      response?.provider
    );
    setPopupContent({
      response,
      index,
      provider,
      modelName,
    });
    setShowPopup(true);
  };

  if (!Array.isArray(responses) || responses.length === 0) return null;

  const isHorizontalTrack = responses.length > 3;
  const gridClass =
    responses.length === 1
      ? 'grid grid-cols-1 gap-4'
      : responses.length === 2
      ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
      : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4';

  const renderResponseCard = (response, index) => {
    const { provider, modelName } = getProviderInfo(
      response?.model,
      response?.provider
    );
    const hasError = Boolean(response?.error);
    const isStreaming = !response?.isComplete && !hasError;
    const isExpanded = expandedCards.has(index);
    const costLabel = formatResponseCost(response);
    const timeLabel = formatResponseTime(response, timestamp);
    const copyKey = response?.id || index;

    return (
      <article
        key={response?.id || index}
        className="flex flex-col h-full bg-white dark:bg-neutral-800/95 ring-1 ring-neutral-200 dark:ring-neutral-700 rounded-xl shadow-sm overflow-hidden transition-shadow duration-150 hover:shadow-md"
      >
        {/* Header */}
        <div className="border-b border-neutral-200 dark:border-neutral-700/80 bg-neutral-50/90 dark:bg-neutral-900/50 px-3.5 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs font-semibold rounded-lg min-w-0 max-w-full ${getProviderBadgeClass(
                  provider
                )}`}
                title={`${modelName} (${provider})`}
              >
                <IconRobot
                  className={`w-3.5 h-3.5 flex-shrink-0 ${
                    isStreaming ? 'animate-pulse text-purple-500' : ''
                  }`}
                />
                <span className="truncate">{modelName}</span>
              </span>
            </div>

            <div className="flex items-center gap-1 flex-shrink-0">
              {hasError && typeof onRetryModel === 'function' && (
                <button
                  type="button"
                  onClick={() => onRetryModel(response, index)}
                  aria-label={`Retry ${modelName}`}
                  title="Retry"
                  className={`p-1.5 rounded-lg text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-200/60 dark:hover:bg-neutral-700 ${INTERACTIVE_BTN}`}
                >
                  <IconRefresh className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => handlePopup(response, index)}
                aria-label={`Expand ${modelName} response in modal`}
                title="Open focused view"
                className={`p-1.5 rounded-lg text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-200/60 dark:hover:bg-neutral-700 ${INTERACTIVE_BTN}`}
              >
                <IconExternalLink className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => handleToggleExpand(index)}
                aria-label={isExpanded ? `Collapse ${modelName}` : `Expand ${modelName}`}
                aria-expanded={isExpanded}
                title={isExpanded ? 'Collapse' : 'Expand'}
                className={`p-1.5 rounded-lg text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-200/60 dark:hover:bg-neutral-700 ${INTERACTIVE_BTN}`}
              >
                {isExpanded ? (
                  <IconMinimize className="w-4 h-4" />
                ) : (
                  <IconMaximize className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleCopy(response?.content || '', copyKey)}
                disabled={!response?.content}
                aria-label={`Copy ${modelName} response`}
                title="Copy response"
                className={`p-1.5 rounded-lg text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-200/60 dark:hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed ${INTERACTIVE_BTN}`}
              >
                {copiedStates[copyKey] ? (
                  <IconCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <IconCopy className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Status + Cost / Time Meta Row */}
          <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
            <div className="flex items-center gap-1.5 min-w-0">
              {hasError ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300">
                  <IconAlertCircle className="w-3 h-3" />
                  Error
                </span>
              ) : isStreaming ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300">
                  <IconLoader2 className="w-3 h-3 animate-spin" />
                  Streaming
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full font-medium bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">
                  Done
                </span>
              )}
              <span className="truncate">{provider}</span>
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              {costLabel && (
                <span className="font-mono font-medium px-1.5 py-0.5 rounded bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 ring-1 ring-neutral-200 dark:ring-neutral-700">
                  {costLabel}
                </span>
              )}
              {timeLabel && (
                <span className="inline-flex items-center gap-1">
                  <IconClock className="w-3 h-3" />
                  {timeLabel}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div
          className={`flex-1 flex flex-col ${
            isExpanded ? '' : 'max-h-96 overflow-hidden'
          }`}
        >
          <div className="p-4 flex-1">
            {index === 0 && Array.isArray(attachments) && attachments.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {attachments.map((attachment, attachmentIndex) => (
                  <span
                    key={attachment?.id || attachmentIndex}
                    className="inline-flex items-center px-2 py-1 rounded-md bg-neutral-100 dark:bg-neutral-700/70 text-xs text-neutral-700 dark:text-neutral-300"
                  >
                    {attachment?.name || `Attachment ${attachmentIndex + 1}`}
                  </span>
                ))}
              </div>
            )}

            {hasError ? (
              <div className="rounded-xl bg-red-50 dark:bg-red-900/20 ring-1 ring-red-200 dark:ring-red-800/50 p-3 text-sm text-red-700 dark:text-red-300">
                <p className="font-semibold mb-1">Request failed</p>
                <p className="whitespace-pre-wrap break-words">{response.error}</p>
              </div>
            ) : response?.content ? (
              <MarkdownRenderer
                content={response.content}
                className="text-sm leading-relaxed"
                enableSyntaxHighlighting={true}
                enableGfm={true}
              />
            ) : (
              <div className="flex items-center justify-center py-8 text-sm text-neutral-500 dark:text-neutral-400">
                <IconLoader2 className="w-4 h-4 animate-spin mr-2" />
                Waiting for response...
              </div>
            )}
          </div>

          {!isExpanded && response?.content && (
            <div className="border-t border-neutral-200 dark:border-neutral-700/80 p-2.5 bg-neutral-50 dark:bg-neutral-900/40">
              <button
                type="button"
                onClick={() => handleToggleExpand(index)}
                className={`w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-purple-700 dark:text-purple-300 py-2 px-3 rounded-lg bg-purple-50 dark:bg-purple-900/30 hover:bg-purple-100 dark:hover:bg-purple-900/50 ${INTERACTIVE_BTN}`}
              >
                <IconMaximize className="w-3.5 h-3.5" />
                <span>Show full response ({response.content.length.toLocaleString()} chars)</span>
              </button>
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <>
      {isHorizontalTrack ? (
        <div className="flex gap-4 overflow-x-auto scrollbar-custom pb-3 snap-x snap-mandatory">
          {responses.map((response, index) => (
            <div
              key={response?.id || index}
              className="min-w-[300px] sm:min-w-[340px] w-[300px] sm:w-[360px] flex-shrink-0 snap-start"
            >
              {renderResponseCard(response, index)}
            </div>
          ))}
        </div>
      ) : (
        <div className={gridClass}>
          {responses.map((response, index) => renderResponseCard(response, index))}
        </div>
      )}

      {/* Accessible Focused Response Modal */}
      {showPopup && popupContent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="column-popup-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
          onClick={closePopup}
        >
          <div
            className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl ring-1 ring-neutral-200 dark:ring-neutral-700 max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/80 flex-shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  id="column-popup-title"
                  className={`inline-flex items-center gap-1.5 px-3 py-1 text-sm font-semibold rounded-lg min-w-0 ${getProviderBadgeClass(
                    popupContent.provider
                  )}`}
                >
                  <IconRobot className="w-4 h-4 flex-shrink-0" />
                  <span className="truncate">{popupContent.modelName}</span>
                </span>
                {formatResponseCost(popupContent.response) && (
                  <span className="text-xs font-mono font-medium text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 px-2.5 py-1 rounded-md ring-1 ring-neutral-200 dark:ring-neutral-700 flex-shrink-0">
                    {formatResponseCost(popupContent.response)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      popupContent.response?.content || '',
                      `popup-${popupContent.index}`
                    )
                  }
                  disabled={!popupContent.response?.content}
                  aria-label="Copy response"
                  className={`p-2 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 disabled:opacity-40 ${INTERACTIVE_BTN}`}
                >
                  {copiedStates[`popup-${popupContent.index}`] ? (
                    <IconCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <IconCopy className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={closePopup}
                  aria-label="Close expanded view"
                  className={`p-2 rounded-lg text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 ${INTERACTIVE_BTN}`}
                >
                  <IconX className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 scrollbar-custom">
              {popupContent.response?.error ? (
                <div className="rounded-xl bg-red-50 dark:bg-red-900/20 ring-1 ring-red-200 dark:ring-red-800/50 p-4 text-sm text-red-700 dark:text-red-300">
                  <p className="font-semibold mb-1">Error</p>
                  <p>{popupContent.response.error}</p>
                </div>
              ) : (
                <MarkdownRenderer
                  content={popupContent.response?.content || 'No content available.'}
                  className="text-sm sm:text-base leading-relaxed"
                  enableSyntaxHighlighting={true}
                  enableGfm={true}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default ColumnResponseLayout;
