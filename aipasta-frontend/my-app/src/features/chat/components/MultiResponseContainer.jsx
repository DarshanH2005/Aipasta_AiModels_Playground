import React, { memo, useState, useMemo, useCallback, useEffect } from 'react';
import {
  IconLayoutCards,
  IconLayoutList,
  IconLayoutColumns,
  IconLoader2,
  IconAlertTriangle,
  IconCheck,
  IconAlertCircle,
} from '@tabler/icons-react';
import StreamingResponseCard from './StreamingResponseCard';
import TabbedResponseLayout from './TabbedResponseLayout';
import ColumnResponseLayout from './ColumnResponseLayout';

const INTERACTIVE_BTN =
  'transition-[transform,background-color,color,opacity,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

const normalizeLayout = (mode) => {
  if (mode === 'tabs' || mode === 'tabbed') return 'tabbed';
  if (mode === 'cards') return 'cards';
  return 'columns';
};

const MultiResponseContainer = memo(
  ({
    responses = [],
    timestamp,
    attachments = [],
    userMessage = null,
    layoutMode: controlledLayoutMode,
    defaultLayout = 'columns',
    showLayoutToggle = true,
    isLoading = false,
    loadingModelCount = 0,
    onRetryModel,
  }) => {
    const [layoutMode, setLayoutMode] = useState(() =>
      normalizeLayout(controlledLayoutMode || defaultLayout)
    );
    const [expandedCards, setExpandedCards] = useState(() => new Set([0]));
    const [renderLimit, setRenderLimit] = useState(3);

    useEffect(() => {
      if (controlledLayoutMode) {
        setLayoutMode(normalizeLayout(controlledLayoutMode));
      }
    }, [controlledLayoutMode]);

    useEffect(() => {
      setExpandedCards(new Set([0]));
      setRenderLimit(3);
    }, [timestamp]);

    const memoizedResponses = useMemo(
      () => (Array.isArray(responses) ? responses : []),
      [responses]
    );

    const statusSummary = useMemo(() => {
      let active = 0;
      let completed = 0;
      let errored = 0;
      memoizedResponses.forEach((resp) => {
        if (resp?.error) {
          errored += 1;
        } else if (resp?.isComplete) {
          completed += 1;
        } else {
          active += 1;
        }
      });
      return { active, completed, errored };
    }, [memoizedResponses]);

    const handleCardToggle = useCallback((index, isExpanded) => {
      setExpandedCards((prev) => {
        const next = new Set(prev);
        if (isExpanded) next.add(index);
        else next.delete(index);
        return next;
      });
    }, []);

    const visibleResponses = useMemo(
      () =>
        layoutMode === 'cards'
          ? memoizedResponses.slice(0, renderLimit)
          : memoizedResponses,
      [memoizedResponses, renderLimit, layoutMode]
    );

    const hasMoreResponses =
      memoizedResponses.length > renderLimit && layoutMode === 'cards';

    const loadMoreResponses = useCallback(() => {
      setRenderLimit((prev) => Math.min(prev + 3, memoizedResponses.length));
    }, [memoizedResponses.length]);

    if (!memoizedResponses.length && !isLoading) {
      return null;
    }

    if (isLoading && !memoizedResponses.length) {
      return (
        <div className="bg-white dark:bg-neutral-800 ring-1 ring-neutral-200 dark:ring-neutral-700 rounded-xl p-5 shadow-sm">
          <div className="flex items-center justify-center gap-3">
            <IconLoader2 className="w-5 h-5 animate-spin text-purple-600 dark:text-purple-400" />
            <div className="text-sm font-medium text-neutral-600 dark:text-neutral-300">
              Requesting responses from {loadingModelCount || 'selected'} model
              {loadingModelCount === 1 ? '' : 's'}...
            </div>
          </div>
        </div>
      );
    }

    return (
      <section
        aria-label={
          userMessage?.content
            ? `Model responses for ${String(userMessage.content).slice(0, 60)}`
            : 'Model responses'
        }
        className="space-y-3"
      >
        {/* Status Summary Header & Layout Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-neutral-700 dark:text-neutral-200">
              {memoizedResponses.length} model{memoizedResponses.length === 1 ? '' : 's'}
            </span>

            {statusSummary.active > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300">
                <IconLoader2 className="w-3 h-3 animate-spin" />
                {statusSummary.active} active
              </span>
            )}

            {statusSummary.completed > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">
                <IconCheck className="w-3 h-3" />
                {statusSummary.completed} completed
              </span>
            )}

            {statusSummary.errored > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300">
                <IconAlertCircle className="w-3 h-3" />
                {statusSummary.errored} error{statusSummary.errored === 1 ? '' : 's'}
              </span>
            )}
          </div>

          {showLayoutToggle && memoizedResponses.length > 1 && (
            <div
              role="group"
              aria-label="Response view layout"
              className="bg-neutral-100 dark:bg-neutral-800 rounded-lg p-1 inline-flex items-center gap-1 ring-1 ring-neutral-200/80 dark:ring-neutral-700/80"
            >
              <button
                type="button"
                onClick={() => setLayoutMode('columns')}
                aria-pressed={layoutMode === 'columns'}
                aria-label="Columns layout"
                title="Compare side by side"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${INTERACTIVE_BTN} ${
                  layoutMode === 'columns'
                    ? 'bg-white dark:bg-neutral-700 shadow-sm text-neutral-900 dark:text-white'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <IconLayoutColumns size={14} />
                <span>Columns</span>
              </button>

              <button
                type="button"
                onClick={() => setLayoutMode('tabbed')}
                aria-pressed={layoutMode === 'tabbed'}
                aria-label="Tabs layout"
                title="Tabbed view"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${INTERACTIVE_BTN} ${
                  layoutMode === 'tabbed'
                    ? 'bg-white dark:bg-neutral-700 shadow-sm text-neutral-900 dark:text-white'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <IconLayoutList size={14} />
                <span>Tabs</span>
              </button>

              <button
                type="button"
                onClick={() => setLayoutMode('cards')}
                aria-pressed={layoutMode === 'cards'}
                aria-label="Stacked cards layout"
                title="Stacked cards"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${INTERACTIVE_BTN} ${
                  layoutMode === 'cards'
                    ? 'bg-white dark:bg-neutral-700 shadow-sm text-neutral-900 dark:text-white'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <IconLayoutCards size={14} />
                <span>Cards</span>
              </button>
            </div>
          )}
        </div>

        {/* Layout Renderer */}
        {layoutMode === 'tabbed' && memoizedResponses.length > 1 ? (
          <TabbedResponseLayout
            responses={memoizedResponses}
            timestamp={timestamp}
            attachments={attachments}
            layoutMode={layoutMode}
            defaultLayout={defaultLayout}
            onRetryModel={onRetryModel}
          />
        ) : layoutMode === 'columns' && memoizedResponses.length > 1 ? (
          <ColumnResponseLayout
            responses={memoizedResponses}
            timestamp={timestamp}
            attachments={attachments}
            layoutMode={layoutMode}
            defaultLayout={defaultLayout}
            onRetryModel={onRetryModel}
          />
        ) : (
          <div className="space-y-3">
            {visibleResponses.map((response, index) => (
              <StreamingResponseCard
                key={`${response?.id || index}-${response?.model || 'unknown'}`}
                response={response}
                timestamp={timestamp}
                attachments={index === 0 ? attachments : []}
                defaultExpanded={expandedCards.has(index)}
                onToggle={(isExpanded) => handleCardToggle(index, isExpanded)}
                onRetryModel={
                  onRetryModel
                    ? () => onRetryModel(response, index)
                    : undefined
                }
              />
            ))}

            {hasMoreResponses && (
              <div className="text-center py-2">
                <button
                  type="button"
                  onClick={loadMoreResponses}
                  className={`px-4 py-2 bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-semibold ${INTERACTIVE_BTN}`}
                >
                  Load {Math.min(3, memoizedResponses.length - renderLimit)} more response
                  {memoizedResponses.length - renderLimit > 1 ? 's' : ''}
                </button>
              </div>
            )}

            {isLoading && memoizedResponses.length > 0 && (
              <div className="bg-neutral-50 dark:bg-neutral-800/80 ring-1 ring-neutral-200 dark:ring-neutral-700 rounded-xl p-3.5">
                <div className="flex items-center gap-2.5">
                  <IconLoader2 className="w-4 h-4 animate-spin text-purple-600 dark:text-purple-400" />
                  <span className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300">
                    Waiting for remaining responses...
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {memoizedResponses.length > 10 && (
          <div className="bg-amber-50 dark:bg-amber-900/20 ring-1 ring-amber-200 dark:ring-amber-800/50 rounded-xl p-3">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 text-xs">
              <IconAlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>
                <strong>Tip:</strong> Comparing {memoizedResponses.length} models at once. Switch to Tabs view for easier reading.
              </span>
            </div>
          </div>
        )}
      </section>
    );
  }
);

MultiResponseContainer.displayName = 'MultiResponseContainer';

export default MultiResponseContainer;
