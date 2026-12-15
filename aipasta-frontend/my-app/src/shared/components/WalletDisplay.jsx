import React, { useState, useEffect } from 'react';
import {
  IconWallet,
  IconRefresh,
  IconPlus,
  IconClock,
  IconArrowUp,
  IconArrowDown,
} from '@tabler/icons-react';
import { formatTokens, getWalletState } from '../../lib/wallet';

const BTN_INTERACTION =
  'transition-[transform,background-color,color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500';

const WalletDisplay = ({ walletState, onUpgradeClick }) => {
  const [showTransactions, setShowTransactions] = useState(false);
  const [isClient, setIsClient] = useState(false);
  const [localWalletState, setLocalWalletState] = useState(walletState ?? null);

  useEffect(() => {
    setIsClient(true);
    if (!walletState) {
      try {
        setLocalWalletState(getWalletState());
      } catch {
        setLocalWalletState({
          tokens: 0,
          totalTokensSpent: 0,
          totalRequests: 0,
          transactions: [],
        });
      }
    }
  }, [walletState]);

  useEffect(() => {
    if (walletState) {
      setLocalWalletState(walletState);
    }
  }, [walletState]);

  const getBalanceColor = (balance) => {
    const b = typeof balance === 'number' ? balance : parseInt(balance, 10) || 0;
    if (b < 100) return 'text-red-600 dark:text-red-400';
    if (b < 1000) return 'text-amber-600 dark:text-amber-400';
    return 'text-emerald-600 dark:text-emerald-400';
  };

  const getTransactionIcon = (type) => {
    switch (type) {
      case 'deduct':
        return <IconArrowDown className="w-3.5 h-3.5 text-red-500 flex-shrink-0" />;
      case 'topup':
        return <IconArrowUp className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />;
      case 'refund':
        return <IconRefresh className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />;
      case 'admin_credit':
      case 'admin_credit_free':
      case 'admin_credit_paid':
        return <IconArrowUp className="w-3.5 h-3.5 text-purple-500 flex-shrink-0" />;
      default:
        return <IconWallet className="w-3.5 h-3.5 text-neutral-500 flex-shrink-0" />;
    }
  };

  if (!isClient) {
    return (
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <IconWallet className="w-4 h-4 text-purple-600" />
            <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
              Wallet
            </span>
          </div>
          <span className="p-1 text-neutral-300 dark:text-neutral-600">
            <IconPlus className="w-4 h-4" />
          </span>
        </div>
        <div className="text-center py-2">
          <div className="text-xl font-bold text-neutral-400 dark:text-neutral-500">--- TOK</div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400">
            Available Tokens
          </div>
        </div>
      </div>
    );
  }

  const ws = walletState ||
    localWalletState || {
      tokens: 0,
      totalTokensSpent: 0,
      totalRequests: 0,
      transactions: [],
    };
  const balanceTokens = ws.tokens ?? ws.balance ?? 0;
  const spentTokens = ws.totalTokensSpent ?? ws.totalUsed ?? ws.totalSpent ?? 0;
  const transactions = Array.isArray(ws.transactions) ? ws.transactions : [];

  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <IconWallet className="w-4 h-4 text-purple-600 dark:text-purple-400" />
          <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Token Activity
          </span>
        </div>
        {typeof onUpgradeClick === 'function' && (
          <button
            type="button"
            onClick={onUpgradeClick}
            aria-label="Top up tokens or view plans"
            title="View plans"
            className={`p-1.5 rounded-lg text-neutral-500 hover:text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-900/30 ${BTN_INTERACTION}`}
          >
            <IconPlus className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Balance */}
      <div className="text-center py-1">
        <div className={`text-2xl font-bold tabular-nums ${getBalanceColor(balanceTokens)}`}>
          {formatTokens(balanceTokens)}
        </div>
        <div className="text-xs text-neutral-500 dark:text-neutral-400">
          Available Balance
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-2.5 text-sm">
        <div className="text-center p-2 bg-neutral-50 dark:bg-neutral-800 rounded-lg">
          <div className="font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums">
            {formatTokens(spentTokens)}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400">Tokens Used</div>
        </div>
        <div className="text-center p-2 bg-neutral-50 dark:bg-neutral-800 rounded-lg">
          <div className="font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums">
            {ws.totalRequests || 0}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400">Requests</div>
        </div>
      </div>

      {/* Transactions Toggle */}
      <div className="border-t border-neutral-200 dark:border-neutral-800 pt-2.5">
        <button
          type="button"
          onClick={() => setShowTransactions((prev) => !prev)}
          aria-expanded={showTransactions}
          className={`w-full flex items-center justify-between text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white py-1 rounded ${BTN_INTERACTION}`}
        >
          <span>Recent Transactions ({transactions.length})</span>
          <IconClock
            className={`w-4 h-4 transition-transform duration-150 ${
              showTransactions ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {showTransactions && (
        <div className="max-h-44 overflow-y-auto scrollbar-custom space-y-2 pr-1">
          {transactions.slice(0, 8).map((transaction, index) => {
            const txKey = transaction.id || transaction._id || `tx-${index}`;
            const txType = transaction.type || 'deduct';
            return (
              <div key={txKey} className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  {getTransactionIcon(txType)}
                  <div className="min-w-0">
                    <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {transaction.description || 'Token usage'}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                      {transaction.timestamp
                        ? new Date(transaction.timestamp).toLocaleDateString()
                        : ''}
                    </div>
                  </div>
                </div>
                <div
                  className={`font-semibold tabular-nums flex-shrink-0 ${
                    txType === 'deduct'
                      ? 'text-red-600 dark:text-red-400'
                      : txType.includes('admin_credit')
                        ? 'text-purple-600 dark:text-purple-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {txType === 'deduct' ? '-' : '+'}
                  {formatTokens(transaction.amount || 0)}
                </div>
              </div>
            );
          })}

          {transactions.length === 0 && (
            <div className="text-center text-neutral-500 dark:text-neutral-400 text-xs py-2">
              No transactions yet
            </div>
          )}
        </div>
      )}

      {typeof onUpgradeClick === 'function' && (
        <div className="border-t border-neutral-200 dark:border-neutral-800 pt-2">
          <button
            type="button"
            onClick={onUpgradeClick}
            className={`w-full text-xs font-semibold text-purple-600 dark:text-purple-400 hover:underline py-1 rounded ${BTN_INTERACTION}`}
          >
            View Upgrade Plans
          </button>
        </div>
      )}
    </div>
  );
};

export default WalletDisplay;
