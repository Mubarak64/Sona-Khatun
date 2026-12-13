import React, { useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, Lock, ShieldAlert, Tag, X } from 'lucide-react';
import { createRazorpayOrder, getIntegrationStatus, verifyRazorpayPayment } from '../lib/api';
import { auth, formatInr } from '../lib/firebase';
import { recordFailedTransaction, validateCoupon } from '../lib/store';
import type { Coupon, IntegrationStatus, SiteSettings } from '../types/domain';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (resp: Record<string, unknown>) => void) => void;
    };
  }
}

export interface CheckoutPayload {
  title: string;
  subtitle: string;
  purpose: 'membership' | 'order' | 'project' | 'credit_topup';
  referenceId: string;
  baseAmountInr: number;
  planId?: string;
  userEmail: string;
  userName: string;
  userPhone?: string;
  allowCredits?: boolean;
  creditCost?: number;
  availableCredits?: number;
}

export interface CheckoutCompletion {
  gateway: 'razorpay' | 'credits' | 'manual';
  amountPaidInr: number;
  discountInr: number;
  coupon?: Coupon;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  verificationToken?: string;
}

export function RazorpayCheckoutModal({
  payload,
  settings,
  onClose,
  onSuccess,
}: {
  payload: CheckoutPayload;
  settings: SiteSettings;
  onClose: () => void;
  onSuccess: (result: CheckoutCompletion) => Promise<void>;
}) {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | undefined>(undefined);
  const [discountInr, setDiscountInr] = useState(0);
  const [couponMsg, setCouponMsg] = useState('');
  const [manualRef, setManualRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    getIntegrationStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  const subtotal = Math.max(0, payload.baseAmountInr - discountInr);
  const taxAmount = Math.round((subtotal * (settings.taxPercent || 0)) / 100);
  const totalPayable = subtotal + taxAmount;
  const requestedMode = settings.paymentMode === 'live' ? 'live' : 'test';
  const activeMode = status?.razorpay.mode || requestedMode;
  const isTestMode = activeMode !== 'live';

  const handleApplyCoupon = async () => {
    setCouponMsg('');
    try {
      const res = await validateCoupon(couponCode, payload.baseAmountInr, payload.planId);
      if (!res.valid) {
        setAppliedCoupon(undefined);
        setDiscountInr(0);
        setCouponMsg(res.reason || 'Invalid coupon.');
        return;
      }
      setAppliedCoupon(res.coupon);
      setDiscountInr(res.discountInr);
      setCouponMsg(`Coupon ${res.coupon?.code} applied: -${formatInr(res.discountInr)}`);
    } catch (err) {
      setAppliedCoupon(undefined);
      setDiscountInr(0);
      setCouponMsg(err instanceof Error ? err.message : 'Unable to validate coupon.');
    }
  };

  const handlePayWithRazorpay = async () => {
    if (totalPayable < 1) {
      setErrorMsg('Razorpay requires a minimum payable amount of ₹1.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const orderResp = await createRazorpayOrder({
        amountInr: totalPayable,
        purpose: payload.purpose,
        referenceId: payload.referenceId,
        receipt: `NXP_${Date.now().toString(36).toUpperCase()}`,
        paymentMode: requestedMode,
      });

      if (!orderResp.configured || !orderResp.order || !orderResp.keyId) {
        setErrorMsg(
          orderResp.error ||
            `Razorpay ${isTestMode ? 'TEST' : 'LIVE'} Gateway is not configured on the server yet.`
        );
        setBusy(false);
        return;
      }

      if (!window.Razorpay) {
        setErrorMsg('Razorpay Checkout SDK could not load. Check your network connection.');
        setBusy(false);
        return;
      }

      const rzp = new window.Razorpay({
        key: orderResp.keyId,
        amount: orderResp.order.amount,
        currency: 'INR',
        name: settings.siteName || 'NEXSCAN PRO',
        description: payload.title,
        order_id: orderResp.order.id,
        prefill: {
          name: payload.userName,
          email: payload.userEmail,
          contact: payload.userPhone || '',
        },
        theme: {
          color: '#246BFE',
        },
        handler: async (response: Record<string, unknown>) => {
          try {
            const verification = await verifyRazorpayPayment({
              razorpay_order_id: String(response.razorpay_order_id || ''),
              razorpay_payment_id: String(response.razorpay_payment_id || ''),
              razorpay_signature: String(response.razorpay_signature || ''),
              paymentMode: requestedMode,
            });
            if (!verification.verified) {
              setErrorMsg(verification.error || 'Payment signature verification failed.');
              setBusy(false);
              return;
            }
            await onSuccess({
              gateway: 'razorpay',
              amountPaidInr: totalPayable,
              discountInr,
              coupon: appliedCoupon,
              razorpayOrderId: verification.razorpayOrderId,
              razorpayPaymentId: verification.razorpayPaymentId,
              verificationToken: verification.verificationToken,
            });
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Verification error.');
            setBusy(false);
          }
        },
        modal: {
          ondismiss: () => {
            setBusy(false);
          },
        },
      });

      rzp.on('payment.failed', (resp: Record<string, unknown>) => {
        const errObj = resp.error as
          | { description?: string; metadata?: { order_id?: string; payment_id?: string } }
          | undefined;
        setErrorMsg(errObj?.description || 'Payment failed in Razorpay checkout.');
        setBusy(false);
        const uid = auth.currentUser?.uid;
        if (uid) {
          void recordFailedTransaction({
            userId: uid,
            userEmail: payload.userEmail,
            userName: payload.userName,
            purpose: payload.purpose,
            referenceId: payload.referenceId,
            amountInr: totalPayable,
            razorpayOrderId: errObj?.metadata?.order_id || orderResp.order?.id,
            razorpayPaymentId: errObj?.metadata?.payment_id || '',
          });
        }
      });

      rzp.open();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start Razorpay checkout.');
      setBusy(false);
    }
  };

  const handleManualSubmit = async () => {
    if (!manualRef.trim()) {
      setErrorMsg('Enter your UPI UTR or bank transfer reference number.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      await onSuccess({
        gateway: 'manual',
        amountPaidInr: totalPayable,
        discountInr,
        coupon: appliedCoupon,
        razorpayPaymentId: `MANUAL_${manualRef.trim().slice(0, 60)}`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit manual payment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] text-slate-900 dark:text-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080B12]">
          <div>
            <p className="text-xs font-semibold text-[#246BFE] dark:text-[#00D9FF]">
              {settings.siteName || 'NEXSCAN PRO'} Secure Checkout
            </p>
            <h3 className="text-lg font-bold tracking-tight mt-0.5">{payload.title}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{payload.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {isTestMode && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <div>
                <p className="font-semibold">TEST MODE ONLY — Simulated Razorpay Environment</p>
                <p className="text-amber-700/90 dark:text-amber-300/90 mt-0.5">
                  No real bank funds are charged in Test Mode. Switch to Live Mode in Admin Payments once production keys are verified.
                </p>
              </div>
            </div>
          )}

          {/* Coupon Input */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Promo / Coupon Code
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="Enter coupon code"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12] focus:outline-none focus:ring-2 focus:ring-[#246BFE]"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyCoupon}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Apply
              </button>
            </div>
            {couponMsg && (
              <p className={`text-xs ${appliedCoupon ? 'text-[#16C784]' : 'text-amber-500'}`}>
                {couponMsg}
              </p>
            )}
          </div>

          {/* Breakdown */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080B12] p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">Subtotal</span>
              <span className="font-mono tabular-nums">{formatInr(payload.baseAmountInr)}</span>
            </div>
            {discountInr > 0 && (
              <div className="flex justify-between text-[#16C784]">
                <span>Coupon Discount</span>
                <span className="font-mono tabular-nums">-{formatInr(discountInr)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">
                Tax / GST ({settings.taxPercent || 0}%)
              </span>
              <span className="font-mono tabular-nums">{formatInr(taxAmount)}</span>
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between text-base font-bold">
              <span>Total Payable</span>
              <span className="font-mono tabular-nums text-[#246BFE] dark:text-[#00D9FF]">
                {formatInr(totalPayable)}
              </span>
            </div>
          </div>

          {/* Razorpay Status & Action */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#00D9FF]" />
                Razorpay Server-Verified Checkout ({isTestMode ? 'TEST MODE ONLY' : 'LIVE MODE'})
              </span>
              <span
                className={
                  status?.razorpay.configured ? 'text-[#16C784] font-semibold' : 'text-amber-500 font-semibold'
                }
              >
                {status ? status.razorpay.status : 'Checking...'}
              </span>
            </div>

            <button
              type="button"
              disabled={busy || !status?.razorpay.configured || totalPayable < 1}
              onClick={handlePayWithRazorpay}
              className="w-full py-3 px-4 rounded-xl bg-[#246BFE] hover:bg-blue-500 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <CreditCard className="w-4 h-4" />
              {busy
                ? 'Verifying Payment...'
                : totalPayable < 1
                ? 'Minimum ₹1 required for Razorpay'
                : status?.razorpay.configured
                ? `Pay ${formatInr(totalPayable)} (${isTestMode ? 'Test Mode' : 'Live Razorpay'})`
                : 'Razorpay Gateway Not Configured'}
            </button>

            {!status?.razorpay.configured && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300 flex gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {status?.razorpay.liveKeyBlocked
                    ? 'A LIVE Razorpay key (rzp_live_*) cannot be used while Test Mode is active. Configure TEST keys (rzp_test_*) or switch to Live Mode in Admin Payments.'
                    : `Razorpay ${isTestMode ? 'TEST' : 'LIVE'} credentials are not configured on the server yet. Online payments remain disabled until valid server keys are added.`}
                </span>
              </div>
            )}
          </div>

          {/* Admin-controlled Manual Payment Verification Fallback */}
          {settings.allowManualPayment && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Manual UPI / Bank Transfer Verification
                </span>
                <span className="text-xs text-slate-500">Admin Verified</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Transfer {formatInr(totalPayable)} to UPI / Business Account ({settings.supportPhone || settings.contactEmail}) and enter your UTR reference below. Status updates after admin verification.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualRef}
                  onChange={(e) => setManualRef(e.target.value)}
                  placeholder="Enter UPI UTR / Transaction Reference"
                  className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleManualSubmit}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#246BFE] text-[#246BFE] dark:text-[#00D9FF] dark:border-[#00D9FF]/40 hover:bg-[#246BFE]/10 whitespace-nowrap"
                >
                  Submit UTR
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 rotate-45" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
