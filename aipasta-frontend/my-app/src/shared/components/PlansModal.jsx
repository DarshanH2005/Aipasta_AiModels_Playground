import React, { useState, useEffect, useCallback } from 'react';
import { buildApiUrl, getAuthToken } from '../../lib/api-client.js';
import { useAuth } from '../../contexts/AuthContext.js';
import { useToast } from './ToastNotifications.jsx';
import {
  IconCheck,
  IconStar,
  IconBolt,
  IconShield,
  IconRocket,
  IconX,
  IconLock,
} from '@tabler/icons-react';

const BTN_INTERACTION =
  'transition-[transform,background-color,color,opacity,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900';

async function safeParseResponse(response) {
  try {
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      return { __nonJson: true, text };
    }
  } catch (err) {
    return { __nonJson: true, text: String(err) };
  }
}

const PlansModal = ({ isOpen, onClose, onPlanSelect }) => {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [purchasingPlanId, setPurchasingPlanId] = useState(null);

  const { user, refreshUser } = useAuth();
  const toast = useToast();

  const loadPlans = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await fetch(buildApiUrl('/api/plans'), {
        credentials: 'include',
      });
      const data = await safeParseResponse(response);
      if (data?.__nonJson) {
        throw new Error('Unexpected response when loading plans');
      }
      if (response.ok && data.status === 'success') {
        setPlans(Array.isArray(data.data?.plans) ? data.data.plans : []);
      } else {
        setError(data?.message || 'Failed to load plans');
      }
    } catch (err) {
      console.error('Error loading plans:', err);
      setError(err?.message || 'Failed to load plans');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadPlans();
    }
  }, [isOpen, loadPlans]);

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

  const handlePurchase = async (plan) => {
    const token = getAuthToken();
    if (!token) {
      toast.error('Please sign in to activate or purchase a plan.');
      return;
    }

    setPurchasingPlanId(plan._id);
    try {
      // Free starter plans activate directly
      if (plan.priceINR === 0) {
        const response = await fetch(buildApiUrl(`/api/plans/${plan._id}/purchase`), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ paymentMethod: 'free' }),
        });
        const result = await safeParseResponse(response);
        if (!response.ok || result?.__nonJson || result.status !== 'success') {
          throw new Error(result?.message || 'Plan activation failed');
        }
        await refreshUser?.();
        onPlanSelect?.(result.data);
        toast.success(
          `Activated ${plan.displayName}${
            plan.tokens > 0 ? ` (+${plan.tokens.toLocaleString()} tokens)` : ''
          }`
        );
        setPurchasingPlanId(null);
        onClose?.();
        return;
      }

      // Paid plans create a Razorpay order server-side
      const createRes = await fetch(buildApiUrl(`/api/plans/${plan._id}/create-order`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const createResult = await safeParseResponse(createRes);
      if (
        !createRes.ok ||
        createResult?.__nonJson ||
        createResult.status !== 'success' ||
        !createResult.data
      ) {
        throw new Error(createResult?.message || 'Failed to create payment order');
      }

      const { orderId, amount, currency, razorpayKey } = createResult.data;

      await new Promise((resolve, reject) => {
        if (window.Razorpay) return resolve();
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.async = true;
        script.onload = resolve;
        script.onerror = () => reject(new Error('Failed to load Razorpay checkout'));
        document.body.appendChild(script);
      });

      const options = {
        key: razorpayKey,
        amount,
        currency,
        name: 'AI Pasta',
        description: plan.displayName,
        order_id: orderId,
        modal: {
          ondismiss: () => {
            setPurchasingPlanId(null);
          },
        },
        handler: async (response) => {
          try {
            const currentToken = getAuthToken();
            if (!currentToken) {
              throw new Error('Authentication session expired. Please sign in again.');
            }

            const verifyRes = await fetch(
              buildApiUrl(`/api/plans/${plan._id}/verify-payment`),
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${currentToken}`,
                },
                body: JSON.stringify({
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              }
            );

            const verifyResult = await safeParseResponse(verifyRes);
            if (!verifyRes.ok || verifyResult?.__nonJson || verifyResult.status !== 'success') {
              throw new Error(
                verifyResult?.message || `Verification failed (${verifyRes.status})`
              );
            }

            if (verifyResult.data?.user) {
              window.dispatchEvent(
                new CustomEvent('aiPasta:userUpdated', { detail: verifyResult.data.user })
              );
            }
            await refreshUser?.();
            onPlanSelect?.(verifyResult.data);
            toast.success(
              `Payment verified — ${plan.tokens.toLocaleString()} tokens credited.`
            );
            onClose?.();
          } catch (err) {
            console.error('Verification error:', err);
            toast.error(`Payment verification failed: ${err?.message || 'Unknown error'}`);
          } finally {
            setPurchasingPlanId(null);
          }
        },
        prefill: {
          name: user?.name || '',
          email: user?.email || '',
        },
        notes: {
          plan_id: plan._id,
        },
        theme: {
          color: '#7C3AED',
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.on?.('payment.failed', (failResp) => {
        setPurchasingPlanId(null);
        toast.error(failResp?.error?.description || 'Payment failed. Please try again.');
      });
      rzp.open();
    } catch (err) {
      console.error('Purchase error:', err);
      toast.error(err?.message || 'Purchase failed. Please try again.');
      setPurchasingPlanId(null);
    }
  };

  const getPlanIcon = (modelType) => {
    switch (modelType) {
      case 'free':
        return <IconBolt className="w-5 h-5" />;
      case 'paid':
        return <IconRocket className="w-5 h-5" />;
      case 'premium':
        return <IconShield className="w-5 h-5" />;
      default:
        return <IconStar className="w-5 h-5" />;
    }
  };

  const formatTokens = (tokens) => {
    const n = Number(tokens) || 0;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(0)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
    return n.toString();
  };

  if (!isOpen) return null;

  const currentPlanId =
    typeof user?.currentPlan === 'object' ? user.currentPlan?._id : user?.currentPlan;

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plans-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-6xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Sticky Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6 bg-gradient-to-r from-purple-600 to-indigo-600 text-white flex-shrink-0">
          <div>
            <h2 id="plans-modal-title" className="text-xl sm:text-2xl font-bold">
              Choose Your Token Plan
            </h2>
            <p className="text-xs sm:text-sm text-purple-100 mt-0.5">
              Unlock paid and multimodal models with instant token top-ups
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plans modal"
            className={`p-2 hover:bg-white/15 rounded-lg ${BTN_INTERACTION}`}
          >
            <IconX className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-custom p-5 sm:p-6">
          {loading ? (
            <div className="flex items-center justify-center py-14">
              <div className="animate-spin rounded-full h-7 w-7 border-2 border-purple-600 border-t-transparent" />
              <span className="ml-3 text-sm text-neutral-600 dark:text-neutral-400">
                Loading plans...
              </span>
            </div>
          ) : error ? (
            <div className="text-center py-12 space-y-3">
              <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
              <button
                type="button"
                onClick={loadPlans}
                className={`px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-sm font-medium ${BTN_INTERACTION}`}
              >
                Try Again
              </button>
            </div>
          ) : plans.length === 0 ? (
            <div className="text-center py-12 text-sm text-neutral-500 dark:text-neutral-400">
              No plans are currently available.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {plans.map((plan) => {
                const isCurrent = Boolean(currentPlanId && currentPlanId === plan._id);
                const isRecommended = plan.modelType === 'paid' || plan.name === 'pro-essential';
                const isThisPurchasing = purchasingPlanId === plan._id;
                const anyPurchasing = purchasingPlanId !== null;

                return (
                  <div
                    key={plan._id}
                    className={`relative rounded-xl border p-5 flex flex-col justify-between transition-[border-color,box-shadow] duration-150 ${
                      isRecommended
                        ? 'border-purple-500 bg-purple-50/40 dark:bg-purple-900/15 shadow-md ring-1 ring-purple-500/20'
                        : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div
                          className={`flex items-center justify-center w-10 h-10 rounded-xl ${
                            plan.modelType === 'free'
                              ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300'
                              : plan.modelType === 'premium'
                                ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-300'
                                : 'bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-300'
                          }`}
                        >
                          {getPlanIcon(plan.modelType)}
                        </div>

                        {isCurrent ? (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                            Current Plan
                          </span>
                        ) : isRecommended ? (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-600 text-white">
                            Recommended
                          </span>
                        ) : null}
                      </div>

                      <h3 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
                        {plan.displayName}
                      </h3>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 mb-4 leading-relaxed">
                        {plan.description}
                      </p>

                      {/* Price */}
                      <div className="mb-4 pb-4 border-b border-neutral-200 dark:border-neutral-700/70">
                        {plan.priceINR === 0 ? (
                          <div>
                            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                              Free
                            </div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                              {formatTokens(plan.tokens)} starter tokens
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-baseline gap-1">
                              <span className="text-2xl font-bold text-neutral-900 dark:text-white tabular-nums">
                                ₹{plan.priceINR}
                              </span>
                              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                                one-time pack
                              </span>
                            </div>
                            <div className="text-xs font-medium text-purple-700 dark:text-purple-300 mt-1 tabular-nums">
                              {formatTokens(plan.tokens)} tokens •{' '}
                              {Math.round(plan.tokens / plan.priceINR).toLocaleString()} tok/₹
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Features */}
                      <ul className="space-y-2 mb-5">
                        {(Array.isArray(plan.features) ? plan.features : []).map((feature, idx) => (
                          <li key={idx} className="flex items-start gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                            <IconCheck className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => handlePurchase(plan)}
                      disabled={anyPurchasing}
                      className={`w-full py-2.5 px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${BTN_INTERACTION} ${
                        isRecommended
                          ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-sm'
                          : 'bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200'
                      }`}
                    >
                      {isThisPurchasing ? (
                        <>
                          <span className="animate-spin rounded-full h-4 w-4 border-2 border-current border-t-transparent" />
                          <span>Processing...</span>
                        </>
                      ) : plan.priceINR === 0 ? (
                        <span>{isCurrent ? 'Active Plan' : 'Activate Free Plan'}</span>
                      ) : (
                        <span>Get {formatTokens(plan.tokens)} Tokens</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 sm:px-6 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400 flex-shrink-0">
          <div className="inline-flex items-center gap-1.5">
            <IconLock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Secured by Razorpay Checkout with server-side signature verification</span>
          </div>
          <span>Tokens never expire</span>
        </div>
      </div>
    </div>
  );
};

export default PlansModal;
