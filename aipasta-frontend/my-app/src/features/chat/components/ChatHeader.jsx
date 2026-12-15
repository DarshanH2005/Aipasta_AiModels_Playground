import React from 'react';
import {
  IconMenu2,
  IconBrain,
  IconSettings,
  IconLogout,
  IconLayoutColumns,
  IconLayoutList,
  IconCoins,
  IconChevronDown,
  IconLoader2,
} from '@tabler/icons-react';

const BTN_INTERACTION =
  'transition-[transform,background-color,color,box-shadow,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

const ChatHeader = ({
  open = false,
  setOpen,
  selectedModels = [],
  modelsLoading = false,
  setShowModelModal,
  setIsSettingsOpen,
  logout,
  layoutMode = 'columns',
  setLayoutMode,
  credits = 0,
  onOpenPlans,
  backendOnline = true,
}) => {
  const safeModels = Array.isArray(selectedModels) ? selectedModels : [];
  const safeCredits = Number.isFinite(Number(credits)) ? Number(credits) : 0;
  const isTabbed = layoutMode === 'tabs' || layoutMode === 'tabbed';
  const visibleChips = safeModels.slice(0, 2);
  const extraCount = Math.max(0, safeModels.length - visibleChips.length);

  const handleBalanceClick = () => {
    if (typeof onOpenPlans === 'function') {
      onOpenPlans();
    } else if (typeof setIsSettingsOpen === 'function') {
      setIsSettingsOpen(true);
    }
  };

  return (
    <header className="sticky top-0 z-30 bg-white/90 dark:bg-neutral-900/90 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-3 py-2.5 sm:px-4 sm:py-3 rounded-none sm:rounded-t-xl">
      <div className="flex items-center justify-between gap-2 min-w-0">
        {/* Left: Mobile Menu + Status + Model Selector Trigger */}
        <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
          <button
            type="button"
            onClick={() => setOpen?.(!open)}
            className={`lg:hidden p-2 rounded-lg text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex-shrink-0 ${BTN_INTERACTION}`}
            aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={Boolean(open)}
          >
            <IconMenu2 className="w-5 h-5" />
          </button>

          {/* Subtle backend connectivity dot */}
          <span
            className="inline-flex items-center flex-shrink-0"
            title={backendOnline ? 'Backend online' : 'Backend offline'}
            aria-label={backendOnline ? 'Backend online' : 'Backend offline'}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                backendOnline
                  ? 'bg-emerald-500 ring-2 ring-emerald-500/20'
                  : 'bg-red-500 ring-2 ring-red-500/25 animate-pulse'
              }`}
            />
          </span>

          {/* Selected model chips / trigger button */}
          <button
            type="button"
            onClick={() => setShowModelModal?.(true)}
            disabled={modelsLoading}
            aria-label={
              safeModels.length === 0
                ? 'Select AI models'
                : `Selected ${safeModels.length} model${safeModels.length === 1 ? '' : 's'}. Click to change models`
            }
            className={`group flex items-center gap-1.5 sm:gap-2 min-w-0 max-w-full rounded-xl px-2.5 py-1.5 text-left border border-neutral-200 dark:border-neutral-700 bg-neutral-50/90 dark:bg-neutral-800/90 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-60 disabled:cursor-not-allowed ${BTN_INTERACTION}`}
          >
            {modelsLoading ? (
              <>
                <IconLoader2 className="w-4 h-4 text-purple-600 dark:text-purple-400 animate-spin flex-shrink-0" />
                <span className="text-xs sm:text-sm font-medium text-neutral-600 dark:text-neutral-300 truncate">
                  Loading models...
                </span>
              </>
            ) : safeModels.length === 0 ? (
              <>
                <IconBrain className="w-4 h-4 text-purple-600 dark:text-purple-400 flex-shrink-0" />
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 truncate">
                  Select Models
                </span>
                <IconChevronDown className="w-3.5 h-3.5 text-neutral-400 flex-shrink-0" />
              </>
            ) : (
              <>
                <IconBrain className="w-4 h-4 text-purple-600 dark:text-purple-400 flex-shrink-0" />

                {/* Mobile compact count */}
                <span className="sm:hidden text-xs font-semibold text-neutral-800 dark:text-neutral-100 truncate">
                  {safeModels.length === 1
                    ? safeModels[0]?.name || '1 Model'
                    : `${safeModels.length} Models`}
                </span>

                {/* Desktop / tablet model chips */}
                <div className="hidden sm:flex items-center gap-1.5 min-w-0">
                  {visibleChips.map((model, idx) => (
                    <span
                      key={model?.id || model?.modelId || idx}
                      className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-white dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 ring-1 ring-neutral-200/80 dark:ring-neutral-600/80 max-w-[140px] truncate"
                    >
                      {model?.name || model?.id || 'Model'}
                    </span>
                  ))}
                  {extraCount > 0 && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-xs font-semibold bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 flex-shrink-0">
                      +{extraCount}
                    </span>
                  )}
                </div>

                <IconChevronDown className="w-3.5 h-3.5 text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-200 flex-shrink-0" />
              </>
            )}
          </button>
        </div>

        {/* Right: Layout Switcher + Credits Pill + Settings + Logout */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
          {safeModels.length > 1 && (
            <div
              role="group"
              aria-label="Response layout mode"
              className="inline-flex items-center rounded-lg bg-neutral-100 dark:bg-neutral-800 p-0.5 ring-1 ring-neutral-200/80 dark:ring-neutral-700/80"
            >
              <button
                type="button"
                onClick={() => setLayoutMode?.('columns')}
                aria-label="Columns layout"
                aria-pressed={!isTabbed}
                title="Columns view"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium ${BTN_INTERACTION} ${
                  !isTabbed
                    ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                }`}
              >
                <IconLayoutColumns className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Columns</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode?.('tabs')}
                aria-label="Tabs layout"
                aria-pressed={isTabbed}
                title="Tabs view"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium ${BTN_INTERACTION} ${
                  isTabbed
                    ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                }`}
              >
                <IconLayoutList className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Tabs</span>
              </button>
            </div>
          )}

          {/* Clickable Token Balance Pill */}
          <button
            type="button"
            onClick={handleBalanceClick}
            aria-label={`Token balance: ${safeCredits.toLocaleString()} tokens. Open plans or settings`}
            title="View plans & token balance"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold ring-1 ${BTN_INTERACTION} ${
              safeCredits <= 0
                ? 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 ring-red-200 dark:ring-red-800/60 hover:bg-red-100 dark:hover:bg-red-900/50'
                : safeCredits < 100
                ? 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 ring-amber-200 dark:ring-amber-800/60 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                : 'bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 ring-purple-200 dark:ring-purple-800/60 hover:bg-purple-100 dark:hover:bg-purple-900/50'
            }`}
          >
            <IconCoins className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="tabular-nums">
              {safeCredits.toLocaleString()}
              <span className="hidden sm:inline"> tokens</span>
            </span>
          </button>

          {/* Settings Button */}
          <button
            type="button"
            onClick={() => setIsSettingsOpen?.(true)}
            aria-label="Open settings"
            title="Settings"
            className={`p-2 rounded-lg text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 ${BTN_INTERACTION}`}
          >
            <IconSettings className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>

          {/* Logout Button */}
          <button
            type="button"
            onClick={() => logout?.()}
            aria-label="Log out"
            title="Log out"
            className={`p-2 rounded-lg text-neutral-700 dark:text-neutral-200 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/30 dark:hover:text-red-400 ${BTN_INTERACTION}`}
          >
            <IconLogout className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>
      </div>
    </header>
  );
};

export default ChatHeader;
