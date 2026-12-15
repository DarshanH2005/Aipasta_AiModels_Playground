import React, { useState, useEffect, useRef, useId } from 'react';
import {
  IconCopy,
  IconCheck,
  IconRobot,
  IconLoader2,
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

const TabbedResponseLayout = ({
  responses = [],
  timestamp,
  attachments = [],
  onRetryModel,
}) => {
  const [activeTab, setActiveTab] = useState(0);
  const [copiedStates, setCopiedStates] = useState({});
  const copyTimersRef = useRef({});
  const tabRefs = useRef([]);
  const baseId = useId();

  useEffect(() => {
    setActiveTab(0);
  }, [timestamp]);

  useEffect(() => {
    setActiveTab((prev) => {
      if (!Array.isArray(responses) || responses.length === 0) return 0;
      return Math.min(prev, responses.length - 1);
    });
  }, [responses]);

  useEffect(() => {
    const timers = copyTimersRef.current;
    return () => {
      Object.values(timers).forEach((timerId) => clearTimeout(timerId));
    };
  }, []);

  if (!Array.isArray(responses) || responses.length === 0) return null;

  const safeActiveTab = Math.min(activeTab, responses.length - 1);
  const activeResponse = responses[safeActiveTab];
  const { provider, modelName } = getProviderInfo(
    activeResponse?.model,
    activeResponse?.provider
  );
  const hasError = Boolean(activeResponse?.error);
  const isStreaming = !activeResponse?.isComplete && !hasError;
  const activeCostLabel = formatResponseCost(activeResponse);
  const activeTimeLabel = formatResponseTime(activeResponse, timestamp);
  const activeCopyKey = activeResponse?.id || safeActiveTab;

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

  const handleTabKeyDown = (e, index) => {
    if (responses.length <= 1) return;
    let nextIndex = null;
    if (e.key === 'ArrowRight') {
      nextIndex = (index + 1) % responses.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (index - 1 + responses.length) % responses.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = responses.length - 1;
    }
    if (nextIndex !== null) {
      e.preventDefault();
      setActiveTab(nextIndex);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="bg-white dark:bg-neutral-800/95 ring-1 ring-neutral-200 dark:ring-neutral-700 rounded-xl overflow-hidden shadow-sm">
      {/* Tab Headers */}
      <div className="border-b border-neutral-200 dark:border-neutral-700/80 bg-neutral-50 dark:bg-neutral-900/60">
        <div
          role="tablist"
          aria-label="Model responses"
          className="flex overflow-x-auto scrollbar-custom gap-1 p-1.5"
        >
          {responses.map((response, index) => {
            const tabInfo = getProviderInfo(response?.model, response?.provider);
            const isTabActive = safeActiveTab === index;
            const tabHasError = Boolean(response?.error);
            const isTabStreaming = !response?.isComplete && !tabHasError;
            const tabCost = formatResponseCost(response);
            const tabId = `${baseId}-tab-${index}`;
            const panelId = `${baseId}-panel-${index}`;

            return (
              <button
                key={response?.id || index}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                id={tabId}
                type="button"
                role="tab"
                aria-selected={isTabActive}
                aria-controls={panelId}
                tabIndex={isTabActive ? 0 : -1}
                onClick={() => setActiveTab(index)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`flex-shrink-0 px-3 py-2 rounded-lg text-left min-w-[130px] max-w-[220px] ${INTERACTIVE_BTN} ${
                  isTabActive
                    ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-sm ring-1 ring-purple-500/40'
                    : 'text-neutral-600 dark:text-neutral-400 hover:bg-white/70 dark:hover:bg-neutral-800/60 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {tabHasError ? (
                    <IconAlertCircle className="w-3.5 h-3.5 text-red-500 flex-shrink-0" />
                  ) : isTabStreaming ? (
                    <IconLoader2 className="w-3.5 h-3.5 animate-spin text-blue-500 flex-shrink-0" />
                  ) : (
                    <IconRobot
                      className={`w-3.5 h-3.5 flex-shrink-0 ${
                        isTabActive
                          ? 'text-purple-600 dark:text-purple-400'
                          : 'text-neutral-400'
                      }`}
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate">
                      {tabInfo.modelName}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] opacity-75 truncate">
                      <span className="truncate">{tabInfo.provider}</span>
                      {tabCost && (
                        <>
                          <span>•</span>
                          <span className="font-mono flex-shrink-0">{tabCost}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Tab Panel */}
      {activeResponse && (
        <div
          id={`${baseId}-panel-${safeActiveTab}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${safeActiveTab}`}
          className="p-4 sm:p-5 space-y-4"
        >
          {/* Model Info Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs sm:text-sm font-semibold rounded-lg min-w-0 max-w-full ${getProviderBadgeClass(
                  provider
                )}`}
              >
                <IconRobot className="w-4 h-4 flex-shrink-0" />
                <span className="truncate">{modelName}</span>
              </span>

              {hasError ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300">
                  <IconAlertCircle className="w-3.5 h-3.5" />
                  Error
                </span>
              ) : isStreaming ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300">
                  <IconLoader2 className="w-3.5 h-3.5 animate-spin" />
                  Streaming...
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">
                  Done
                </span>
              )}

              {activeTimeLabel && (
                <span className="inline-flex items-center gap-1 text-xs text-neutral-500 dark:text-neutral-400">
                  <IconClock className="w-3.5 h-3.5" />
                  {activeTimeLabel}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              {activeCostLabel && (
                <span className="text-xs font-mono font-medium bg-neutral-100 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200 px-2.5 py-1 rounded-md">
                  {activeCostLabel}
                </span>
              )}
              {hasError && typeof onRetryModel === 'function' && (
                <button
                  type="button"
                  onClick={() => onRetryModel(activeResponse, safeActiveTab)}
                  aria-label={`Retry ${modelName}`}
                  title="Retry"
                  className={`p-2 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-700 ${INTERACTIVE_BTN}`}
                >
                  <IconRefresh className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleCopy(activeResponse.content || '', activeCopyKey)}
                disabled={!activeResponse.content}
                aria-label={`Copy ${modelName} response`}
                title="Copy response"
                className={`p-2 rounded-lg text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed ${INTERACTIVE_BTN}`}
              >
                {copiedStates[activeCopyKey] ? (
                  <IconCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <IconCopy className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Attachments */}
          {Array.isArray(attachments) && attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((attachment, idx) => (
                <span
                  key={attachment?.id || idx}
                  className="inline-flex items-center gap-1.5 bg-neutral-100 dark:bg-neutral-700/70 px-2.5 py-1 rounded-lg text-xs text-neutral-700 dark:text-neutral-300"
                >
                  <span>{attachment?.name || `Attachment ${idx + 1}`}</span>
                  {attachment?.size ? (
                    <span className="opacity-70">
                      ({(attachment.size / 1024).toFixed(1)} KB)
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          )}

          {/* Response Content */}
          <div className="rounded-xl bg-neutral-50/70 dark:bg-neutral-900/60 ring-1 ring-neutral-200/80 dark:ring-neutral-700/80 p-4 max-h-[500px] overflow-y-auto scrollbar-custom">
            {hasError ? (
              <div className="rounded-lg bg-red-50 dark:bg-red-900/20 ring-1 ring-red-200 dark:ring-red-800/50 p-3.5 text-sm text-red-700 dark:text-red-300">
                <p className="font-semibold mb-1">Request failed</p>
                <p className="whitespace-pre-wrap break-words">{activeResponse.error}</p>
              </div>
            ) : activeResponse.content ? (
              <MarkdownRenderer
                content={activeResponse.content}
                className="text-sm sm:text-[15px] leading-relaxed"
                enableSyntaxHighlighting={true}
                enableGfm={true}
              />
            ) : (
              <div className="flex items-center justify-center py-8 text-sm text-neutral-500 dark:text-neutral-400">
                <IconLoader2 className="w-5 h-5 animate-spin mr-2" />
                <span>Waiting for response...</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TabbedResponseLayout;
