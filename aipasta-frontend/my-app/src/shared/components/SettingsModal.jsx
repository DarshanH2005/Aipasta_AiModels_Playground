import React, { useState, useEffect } from 'react';
import {
  IconX,
  IconUser,
  IconWallet,
  IconRefresh,
  IconSparkles,
  IconPalette,
  IconChartBar,
} from '@tabler/icons-react';
import WalletDisplay from './WalletDisplay';
import ThemeToggle from '../../components/ui/working-theme-toggle';
import { useAuth } from '../../contexts/AuthContext';

const BTN_INTERACTION =
  'transition-[transform,background-color,color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

const SettingsModal = ({ isOpen, onClose, onUpgradeClick }) => {
  // All hooks must run unconditionally on every render before any early return
  const { user, refreshUser } = useAuth();
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleRefreshUser = async () => {
    setIsRefreshing(true);
    try {
      await refreshUser?.();
    } catch (error) {
      console.error('Failed to refresh user data:', error);
    } finally {
      setIsRefreshing(false);
    }
  };

  const tokensBalance =
    (user?.tokens &&
      (typeof user.tokens === 'number' ? user.tokens : user.tokens.balance)) ??
    user?.credits ??
    0;

  const walletStateFromUser = user
    ? {
        tokens: tokensBalance,
        freeTokens: user.tokens?.freeTokens ?? 0,
        paidTokens: user.tokens?.paidTokens ?? 0,
        totalTokensSpent:
          user.tokens?.totalUsed ??
          user.tokens?.totalSpent ??
          user.totalTokensSpent ??
          user.stats?.tokensUsed ??
          0,
        totalUsed: user.tokens?.totalUsed ?? user.stats?.tokensUsed ?? 0,
        totalRequests:
          user.usage?.totalRequests ??
          user.stats?.messagesGenerated ??
          user.totalRequests ??
          0,
        totalCost: user.usage?.totalCost ?? user.stats?.totalCost?.usd ?? 0,
        premiumRequests: user.stats?.premiumRequests ?? 0,
        currentPlan: user.currentPlan,
        transactions: user.tokens?.transactions ?? user.transactions ?? [],
      }
    : undefined;

  const hasPaidPlan = Boolean(user?.currentPlan && user.currentPlan !== null);
  const completedPurchases = Array.isArray(user?.planHistory)
    ? user.planHistory.filter((p) => p.status === 'completed').length
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal panel */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-5xl max-h-[90vh] rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <IconUser className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="settings-modal-title"
                className="text-lg font-semibold text-neutral-900 dark:text-neutral-100"
              >
                Settings &amp; Wallet
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Account details, token balance, and workspace preferences
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefreshUser}
              disabled={isRefreshing}
              aria-label="Sync account balance"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 disabled:opacity-50 ${BTN_INTERACTION}`}
            >
              <IconRefresh className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isRefreshing ? 'Syncing...' : 'Sync'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className={`p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 ${BTN_INTERACTION}`}
            >
              <IconX className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-custom p-4 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Left Column: Wallet & Plan */}
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                    <IconWallet className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    Plan &amp; Token Wallet
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                      hasPaidPlan
                        ? 'bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300'
                        : 'bg-neutral-200/80 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300'
                    }`}
                  >
                    {hasPaidPlan ? 'Active Paid Plan' : 'Free Starter'}
                  </span>
                </div>

                {/* Token Breakdown */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200/70 dark:border-emerald-800/50">
                    <div className="text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {(user?.tokens?.freeTokens ?? 0).toLocaleString()}
                    </div>
                    <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      Free Tokens
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200/70 dark:border-blue-800/50">
                    <div className="text-base font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                      {(user?.tokens?.paidTokens ?? 0).toLocaleString()}
                    </div>
                    <div className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                      Paid Tokens
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-purple-50 dark:bg-purple-900/20 border border-purple-200/70 dark:border-purple-800/50">
                    <div className="text-base font-bold text-purple-700 dark:text-purple-300 tabular-nums">
                      {Number(tokensBalance).toLocaleString()}
                    </div>
                    <div className="text-[11px] font-medium text-purple-600 dark:text-purple-400">
                      Total Balance
                    </div>
                  </div>
                </div>

                <WalletDisplay
                  walletState={walletStateFromUser}
                  onWalletUpdate={() => {}}
                  onUpgradeClick={onUpgradeClick}
                />
              </div>
            </div>

            {/* Right Column: Profile, Stats, Appearance */}
            <div className="space-y-4">
              {/* Account Profile */}
              <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-800">
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3 flex items-center gap-2">
                  <IconUser className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  Account Information
                </h3>
                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500 dark:text-neutral-400">Name</span>
                    <span className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {user?.name || 'Guest'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500 dark:text-neutral-400">Email</span>
                    <span className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {user?.email || 'Not signed in'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-3">
                    <span className="text-neutral-500 dark:text-neutral-400">Role</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${
                        user?.role === 'admin'
                          ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                      }`}
                    >
                      {user?.role || 'user'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500 dark:text-neutral-400">Member since</span>
                    <span className="font-medium text-neutral-900 dark:text-neutral-100 tabular-nums">
                      {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : 'N/A'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-3">
                    <span className="text-neutral-500 dark:text-neutral-400">Status</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        user?.isActive !== false
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                          : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                      }`}
                    >
                      {user?.isActive !== false ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Usage Statistics */}
              <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-800">
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3 flex items-center gap-2">
                  <IconChartBar className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  Usage Summary
                </h3>
                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-neutral-500 dark:text-neutral-400">Total Requests</span>
                    <span className="font-medium text-neutral-900 dark:text-neutral-100 tabular-nums">
                      {(user?.usage?.totalRequests ?? user?.stats?.messagesGenerated ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500 dark:text-neutral-400">Tokens Consumed</span>
                    <span className="font-medium text-neutral-900 dark:text-neutral-100 tabular-nums">
                      {(
                        user?.tokens?.totalUsed ??
                        user?.usage?.totalTokens ??
                        user?.stats?.tokensUsed ??
                        0
                      ).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500 dark:text-neutral-400">Estimated Spend</span>
                    <span className="font-medium text-neutral-900 dark:text-neutral-100 tabular-nums">
                      ${Number(user?.usage?.totalCost ?? user?.stats?.totalCost?.usd ?? 0).toFixed(4)}
                    </span>
                  </div>
                  {completedPurchases > 0 && (
                    <div className="flex justify-between pt-2 border-t border-neutral-200 dark:border-neutral-700">
                      <span className="text-neutral-500 dark:text-neutral-400">Plan Purchases</span>
                      <span className="font-medium text-neutral-900 dark:text-neutral-100 tabular-nums">
                        {completedPurchases}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Appearance & Upgrade */}
              <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                      <IconPalette className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      Appearance
                    </h3>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      Switch between light and dark theme
                    </p>
                  </div>
                  <ThemeToggle size="sm" />
                </div>

                {!hasPaidPlan && typeof onUpgradeClick === 'function' && (
                  <button
                    type="button"
                    onClick={onUpgradeClick}
                    className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-sm font-semibold ${BTN_INTERACTION}`}
                  >
                    <IconSparkles className="w-4 h-4" />
                    <span>Explore Paid Plans &amp; Top-Ups</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
