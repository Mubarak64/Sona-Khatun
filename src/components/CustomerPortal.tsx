import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  ExternalLink,
  FileUp,
  FolderKanban,
  HelpCircle,
  Home,
  KeyRound,
  Layers,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  Send,
  Shield,
  ShoppingBag,
  Sparkles,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { BrandMark } from './BrandMark';
import {
  RazorpayCheckoutModal,
  type CheckoutCompletion,
  type CheckoutPayload,
} from './RazorpayCheckoutModal';
import { formatDateTime, formatInr, makeId } from '../lib/firebase';
import {
  activateMembershipWithPayment,
  cancelCustomerMembership,
  customerApproveSocialItem,
  customerCloseTicket,
  customerConfirmOrderComplete,
  customerConfirmProjectComplete,
  customerPayProjectQuotation,
  customerPayQuotedOrder,
  customerRequestOrderRevision,
  customerRequestProjectRevision,
  fetchCustomerMemberships,
  fetchCustomerMessages,
  fetchCustomerOrders,
  fetchCustomerProjects,
  fetchCustomerRefunds,
  fetchCustomerSocialRequests,
  fetchCustomerTickets,
  fetchCustomerTransactions,
  fetchFilesForContext,
  fetchUserNotifications,
  markNotificationRead,
  registerExternalFileLink,
  sendThreadMessage,
  submitRefundRequest,
  submitServiceOrder,
  submitServiceReview,
  submitSocialRequest,
  submitSupportTicket,
  submitWebAppProject,
  updateCustomerProfile,
  uploadAttachment,
} from '../lib/store';
import type {
  FileAsset,
  Membership,
  MembershipPlan,
  Message,
  Notification,
  RefundRequest,
  ServiceCategory,
  ServiceItem,
  ServiceOrder,
  SiteSettings,
  SocialRequest,
  SupportTicket,
  Transaction,
  WebAppProject,
} from '../types/domain';

export type CustomerTab =
  | 'overview'
  | 'membership'
  | 'services'
  | 'requests'
  | 'orders'
  | 'payments'
  | 'projects'
  | 'social'
  | 'notifications'
  | 'support'
  | 'profile';

const ORDER_STEPS = [
  'Submitted',
  'Confirmed',
  'In Progress',
  'Waiting for Customer',
  'Completed',
];

function isSafeHttpUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function initialsFrom(name: string | undefined, email: string | undefined): string {
  const src = (name || email || 'NP').trim();
  const parts = src.split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export function CustomerPortal({
  settings,
  plans,
  categories,
  services,
  theme,
  toggleTheme,
  initialTab = 'overview',
  preselectedPlan,
  preselectedService,
  onClearPreselection,
  onGoPublic,
  onGoAdmin,
}: {
  settings: SiteSettings;
  plans: MembershipPlan[];
  categories: ServiceCategory[];
  services: ServiceItem[];
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  initialTab?: CustomerTab;
  preselectedPlan?: MembershipPlan | null;
  preselectedService?: ServiceItem | null;
  onClearPreselection: () => void;
  onGoPublic: () => void;
  onGoAdmin?: () => void;
}) {
  const {
    firebaseUser,
    userProfile,
    isStaff,
    sendVerificationEmail,
    changeUserPassword,
    refreshUserState,
    logout,
  } = useAuth();

  const uid = firebaseUser?.uid || '';
  const [tab, setTab] = useState<CustomerTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Customer datasets
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [projects, setProjects] = useState<WebAppProject[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [socialRequests, setSocialRequests] = useState<SocialRequest[]>([]);
  const [refunds, setRefunds] = useState<RefundRequest[]>([]);

  // Checkout Modal State
  const [checkoutState, setCheckoutState] = useState<{
    payload: CheckoutPayload;
    onComplete: (res: CheckoutCompletion) => Promise<void>;
  } | null>(null);

  // Service Request Form State
  const [orderingService, setOrderingService] = useState<ServiceItem | null>(preselectedService || null);
  const [orderPhone, setOrderPhone] = useState(userProfile?.phone || '');
  const [orderRequirements, setOrderRequirements] = useState('');
  const [orderRefLinks, setOrderRefLinks] = useState('');
  const [orderPaymentChoice, setOrderPaymentChoice] = useState<'razorpay' | 'pending'>('razorpay');
  const [orderNonce, setOrderNonce] = useState(() => makeId('nonce'));
  const [orderFiles, setOrderFiles] = useState<FileAsset[]>([]);
  const [externalFileUrl, setExternalFileUrl] = useState('');
  const [externalFileName, setExternalFileName] = useState('');

  // Selected Order / Request Detail
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<ServiceOrder | null>(null);
  const [selectedOrderFiles, setSelectedOrderFiles] = useState<FileAsset[]>([]);
  const [revisionNote, setRevisionNote] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  // Project Brief Form State
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [projTitle, setProjTitle] = useState('');
  const [projType, setProjType] = useState('Business Website');
  const [projDesc, setProjDesc] = useState('');
  const [projBudget, setProjBudget] = useState('₹10,000 - ₹25,000');
  const [projLinks, setProjLinks] = useState('');
  const [projRevisionNotes, setProjRevisionNotes] = useState<Record<string, string>>({});
  const [projFilesMap, setProjFilesMap] = useState<Record<string, FileAsset[]>>({});

  // Social Request Form State
  const [socPlatform, setSocPlatform] = useState<SocialRequest['platform']>('Instagram');
  const [socType, setSocType] = useState<SocialRequest['requestType']>('Post Design');
  const [socTitle, setSocTitle] = useState('');
  const [socBrief, setSocBrief] = useState('');
  const [socDate, setSocDate] = useState('');

  // Support Ticket Form & Active Thread
  const [showTicketForm, setShowTicketForm] = useState(false);
  const [tktCategory, setTktCategory] = useState('Order Support');
  const [tktPriority, setTktPriority] = useState<SupportTicket['priority']>('Medium');
  const [tktSubject, setTktSubject] = useState('');
  const [tktDesc, setTktDesc] = useState('');
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [replyText, setReplyText] = useState('');

  // Refund & Receipt Modals
  const [receiptTxn, setReceiptTxn] = useState<Transaction | null>(null);
  const [refundTxn, setRefundTxn] = useState<Transaction | null>(null);
  const [refundReason, setRefundReason] = useState('');

  // Profile & Change Password State
  const [profName, setProfName] = useState(userProfile?.displayName || '');
  const [profPhone, setProfPhone] = useState(userProfile?.phone || '');
  const [profPhoto, setProfPhoto] = useState(userProfile?.photoURL || '');
  const [profCompany, setProfCompany] = useState(userProfile?.companyName || '');
  const [profWhatsapp, setProfWhatsapp] = useState(Boolean(userProfile?.whatsappConsent));
  const [profIg, setProfIg] = useState(userProfile?.instagramHandle || '');
  const [profLi, setProfLi] = useState(userProfile?.linkedinUrl || '');
  const [profYt, setProfYt] = useState(userProfile?.youtubeChannel || '');
  const [profWeb, setProfWeb] = useState(userProfile?.websiteUrl || '');
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  // Marketplace Filters
  const [svcCatFilter, setSvcCatFilter] = useState('all');
  const [svcSearch, setSvcSearch] = useState('');

  useEffect(() => {
    if (userProfile) {
      setProfName(userProfile.displayName || '');
      setProfPhone(userProfile.phone || '');
      setOrderPhone((prev) => prev || userProfile.phone || '');
      setProfPhoto(userProfile.photoURL || '');
      setProfCompany(userProfile.companyName || '');
      setProfWhatsapp(Boolean(userProfile.whatsappConsent));
      setProfIg(userProfile.instagramHandle || '');
      setProfLi(userProfile.linkedinUrl || '');
      setProfYt(userProfile.youtubeChannel || '');
      setProfWeb(userProfile.websiteUrl || '');
    }
  }, [userProfile]);

  const loadAll = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    try {
      const [m, o, p, tx, tkt, msg, ntf, soc, ref] = await Promise.all([
        fetchCustomerMemberships(uid),
        fetchCustomerOrders(uid),
        fetchCustomerProjects(uid),
        fetchCustomerTransactions(uid),
        fetchCustomerTickets(uid),
        fetchCustomerMessages(uid),
        fetchUserNotifications(uid),
        fetchCustomerSocialRequests(uid),
        fetchCustomerRefunds(uid),
      ]);
      setMemberships(m);
      setOrders(o);
      setProjects(p);
      setTransactions(tx);
      setTickets(tkt);
      setMessages(msg);
      setNotifications(ntf);
      setSocialRequests(soc);
      setRefunds(ref);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load dashboard data.',
      });
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Handle preselected Plan or Service from public site
  useEffect(() => {
    if (preselectedPlan && firebaseUser) {
      openPlanCheckout(preselectedPlan, 'purchase');
      onClearPreselection();
    } else if (preselectedService && firebaseUser) {
      setOrderingService(preselectedService);
      setOrderPaymentChoice('razorpay');
      setTab('services');
      onClearPreselection();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectedPlan, preselectedService, firebaseUser]);

  const activeMembership = memberships.find((m) => m.status === 'active') || null;
  const unreadCount = notifications.filter((n) => !n.read).length;
  const isSuspended = userProfile?.status === 'suspended';

  useEffect(() => {
    if (!uid || !selectedOrder) {
      setSelectedOrderFiles([]);
      return;
    }
    const keys = [selectedOrder.id, selectedOrder.requestNonce].filter(Boolean) as string[];
    Promise.all(keys.map((k) => fetchFilesForContext(uid, k)))
      .then((groups) => {
        const merged = Array.from(new Map(groups.flat().map((f) => [f.id, f])).values());
        setSelectedOrderFiles(merged);
      })
      .catch(() => setSelectedOrderFiles([]));
  }, [uid, selectedOrder]);

  const openPlanCheckout = (
    plan: MembershipPlan,
    actionType: 'purchase' | 'upgrade' | 'downgrade' | 'renewal'
  ) => {
    if (!firebaseUser) return;
    if (isSuspended) {
      setBanner({
        type: 'err',
        text: 'Your account is suspended. Contact support before purchasing or renewing a plan.',
      });
      return;
    }
    setCheckoutState({
      payload: {
        title: `${plan.name} (${actionType})`,
        subtitle: `${plan.durationDays} days time-based access · ${plan.supportPriority} SLA`,
        purpose: 'membership',
        referenceId: plan.id,
        baseAmountInr: plan.priceInr,
        planId: plan.id,
        userEmail: firebaseUser.email || '',
        userName: userProfile?.displayName || firebaseUser.displayName || 'Member',
        userPhone: userProfile?.phone || profPhone || '',
      },
      onComplete: async (res) => {
        if (res.gateway === 'credits') return;
        const result = await activateMembershipWithPayment({
          userId: uid,
          userEmail: firebaseUser.email || '',
          userName: userProfile?.displayName || firebaseUser.displayName || 'Member',
          userPhone: userProfile?.phone || profPhone || '',
          plan,
          actionType,
          amountPaidInr: res.amountPaidInr,
          discountInr: res.discountInr,
          coupon: res.coupon,
          gateway: res.gateway,
          razorpayOrderId: res.razorpayOrderId,
          razorpayPaymentId: res.razorpayPaymentId,
          verificationToken: res.verificationToken,
          settings,
        });
        setCheckoutState(null);
        setBanner({
          type: 'ok',
          text: result.pendingManual
            ? 'Manual payment reference submitted. Your membership activates after admin verification.'
            : `${plan.name} subscription is now active for ${plan.durationDays} days.`,
        });
        await loadAll();
        setTab('membership');
      },
    });
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderingService || !firebaseUser || submittingOrder) return;
    if (isSuspended) {
      setBanner({
        type: 'err',
        text: 'Account suspended: new requests are blocked until your account is reactivated.',
      });
      return;
    }
    if (!orderPhone.trim() || orderPhone.replace(/\D/g, '').length < 8) {
      setBanner({
        type: 'err',
        text: 'Please provide a valid contact phone / WhatsApp number for service updates.',
      });
      return;
    }
    if (!orderRequirements.trim()) {
      setBanner({ type: 'err', text: 'Please fill in your service requirements.' });
      return;
    }

    if (orderPaymentChoice === 'razorpay') {
      setCheckoutState({
        payload: {
          title: orderingService.name,
          subtitle: `${orderingService.categoryName} · ${orderingService.deliveryDays}d est. delivery`,
          purpose: 'order',
          referenceId: orderingService.id,
          baseAmountInr: orderingService.priceInr,
          userEmail: firebaseUser.email || '',
          userName: userProfile?.displayName || 'Member',
          userPhone: orderPhone.trim(),
        },
        onComplete: async (res) => {
          if (res.gateway === 'credits') return;
          const created = await submitServiceOrder({
            userId: uid,
            userName: userProfile?.displayName || 'Member',
            userEmail: firebaseUser.email || '',
            customerPhone: orderPhone.trim(),
            service: orderingService,
            requirements: orderRequirements,
            referenceLinks: orderRefLinks,
            paymentMethod: res.gateway,
            serviceRequestType: 'direct',
            requestNonce: orderNonce,
            amountPaidInr: res.amountPaidInr,
            razorpayOrderId: res.razorpayOrderId,
            razorpayPaymentId: res.razorpayPaymentId,
            verificationToken: res.verificationToken,
            settings,
          });
          setCheckoutState(null);
          setOrderingService(null);
          setOrderRequirements('');
          setOrderRefLinks('');
          setOrderFiles([]);
          setOrderNonce(makeId('nonce'));
          setBanner({
            type: 'ok',
            text: `Payment verified & request ${created.orderNumber} confirmed! Notification dispatched.`,
          });
          await loadAll();
          setTab('orders');
        },
      });
      return;
    }

    setSubmittingOrder(true);
    try {
      const created = await submitServiceOrder({
        userId: uid,
        userName: userProfile?.displayName || 'Member',
        userEmail: firebaseUser.email || '',
        customerPhone: orderPhone.trim(),
        service: orderingService,
        requirements: orderRequirements,
        referenceLinks: orderRefLinks,
        paymentMethod: 'pending',
        serviceRequestType: 'custom_quote',
        requestNonce: orderNonce,
        settings,
      });
      setOrderingService(null);
      setOrderRequirements('');
      setOrderRefLinks('');
      setOrderFiles([]);
      setOrderNonce(makeId('nonce'));
      setBanner({
        type: 'ok',
        text: `Service request ${created.orderNumber} submitted for review & quotation (unpaid until confirmed).`,
      });
      await loadAll();
      setTab('requests');
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit service request.',
      });
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleFileAttach = async (
    file: File,
    contextType: FileAsset['contextType'],
    contextId: string
  ) => {
    try {
      const asset = await uploadAttachment({ ownerId: uid, contextType, contextId, file });
      setOrderFiles((prev) => [...prev, asset]);
      setBanner({ type: 'ok', text: `Uploaded ${asset.fileName}` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    }
  };

  const handleAttachExternalLink = async (
    contextType: FileAsset['contextType'],
    contextId: string
  ) => {
    if (!externalFileUrl.trim()) return;
    try {
      const asset = await registerExternalFileLink({
        ownerId: uid,
        contextType,
        contextId,
        fileName: externalFileName || 'Reference File Link',
        url: externalFileUrl.trim(),
      });
      setOrderFiles((prev) => [...prev, asset]);
      setExternalFileUrl('');
      setExternalFileName('');
      setBanner({ type: 'ok', text: 'Reference file link attached.' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Invalid attachment URL.',
      });
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !projTitle.trim() || !projDesc.trim()) return;
    if (isSuspended) {
      setBanner({ type: 'err', text: 'Account suspended: project submissions are disabled.' });
      return;
    }
    try {
      const created = await submitWebAppProject({
        userId: uid,
        userName: userProfile?.displayName || 'Member',
        userEmail: firebaseUser.email || '',
        title: projTitle,
        projectType: projType,
        description: projDesc,
        budgetRange: projBudget,
        referenceLinks: projLinks,
      });
      setShowProjectForm(false);
      setProjTitle('');
      setProjDesc('');
      setProjLinks('');
      setBanner({ type: 'ok', text: `Project ${created.projectNumber} submitted for quotation.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create project.' });
    }
  };

  const handleSubmitSocial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!socTitle.trim() || !socBrief.trim()) return;
    if (isSuspended) {
      setBanner({ type: 'err', text: 'Account suspended: social content requests are disabled.' });
      return;
    }
    try {
      await submitSocialRequest({
        userId: uid,
        userName: userProfile?.displayName || 'Member',
        platform: socPlatform,
        requestType: socType,
        title: socTitle,
        brief: socBrief,
        scheduledDate: socDate,
      });
      setSocTitle('');
      setSocBrief('');
      setSocDate('');
      setBanner({ type: 'ok', text: 'Social media content request submitted.' });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to submit request.' });
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !tktSubject.trim() || !tktDesc.trim()) return;
    try {
      const res = await submitSupportTicket({
        userId: uid,
        userName: userProfile?.displayName || 'Member',
        userEmail: firebaseUser.email || '',
        category: tktCategory,
        subject: tktSubject,
        description: tktDesc,
        priority: tktPriority,
      });
      setShowTicketForm(false);
      setTktSubject('');
      setTktDesc('');
      setBanner({ type: 'ok', text: `Support ticket ${res.ticketNumber} opened.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to open ticket.' });
    }
  };

  const handleSendTicketReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    try {
      await sendThreadMessage({
        threadType: 'ticket',
        threadId: selectedTicket.id,
        userId: uid,
        senderUid: uid,
        senderName: userProfile?.displayName || 'Customer',
        senderRole: 'customer',
        body: replyText.trim(),
        channel: 'portal',
      });
      setReplyText('');
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to send reply.' });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateCustomerProfile(uid, {
        displayName: profName,
        phone: profPhone,
        photoURL: profPhoto,
        companyName: profCompany,
        whatsappConsent: profWhatsapp,
        instagramHandle: profIg,
        linkedinUrl: profLi,
        youtubeChannel: profYt,
        websiteUrl: profWeb,
      });
      await refreshUserState();
      setBanner({ type: 'ok', text: 'Profile and notification preferences saved.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save profile.' });
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd !== confirmPwd) {
      setBanner({ type: 'err', text: 'New password and confirmation do not match.' });
      return;
    }
    setPwdBusy(true);
    try {
      await changeUserPassword(currentPwd, newPwd);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      setBanner({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not change password.',
      });
    } finally {
      setPwdBusy(false);
    }
  };

  const navItems: { id: CustomerTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <Home className="w-4 h-4" /> },
    { id: 'membership', label: 'My Membership', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'services', label: 'Explore Services', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'requests', label: 'My Service Requests', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'orders', label: 'My Orders', icon: <Layers className="w-4 h-4" /> },
    { id: 'payments', label: 'Payment History', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'projects', label: 'Web & App Projects', icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'social', label: 'Social Studio', icon: <Calendar className="w-4 h-4" /> },
    { id: 'notifications', label: `Notifications${unreadCount ? ` (${unreadCount})` : ''}`, icon: <Bell className="w-4 h-4" /> },
    { id: 'support', label: 'Support', icon: <HelpCircle className="w-4 h-4" /> },
    { id: 'profile', label: 'My Profile', icon: <UserIcon className="w-4 h-4" /> },
  ];

  const paidOrders = orders.filter((o) => o.paymentStatus === 'paid' || ['Confirmed', 'Assigned', 'In Progress', 'Waiting for Customer', 'Revision Requested', 'Completed', 'Refunded'].includes(o.status));
  const pendingRequests = orders.filter((o) => o.paymentStatus !== 'paid' && ['Submitted', 'Under Review', 'Quotation Sent', 'Awaiting Payment'].includes(o.status));
  const totalSpentInr = transactions
    .filter((t) => t.status === 'verified')
    .reduce((acc, t) => acc + (t.amountInr || 0), 0);
  const completedOrdersCount = orders.filter((o) => o.status === 'Completed').length;
  const activeServices = services.filter((s) => s.active);
  const accountCreatedAt = userProfile?.createdAt || firebaseUser?.metadata?.creationTime;

  const renderOrderDetail = (ord: ServiceOrder) => (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-mono text-[#246BFE] dark:text-[#00D9FF]">
            {ord.orderNumber} · Payment: {(ord.paymentStatus || 'pending').toUpperCase()}
          </p>
          <h2 className="text-xl font-bold">{ord.serviceName}</h2>
        </div>
        <button
          type="button"
          onClick={() => setSelectedOrder(null)}
          className="text-xs text-[#246BFE] dark:text-[#00D9FF] font-semibold"
        >
          Back to List
        </button>
      </div>

      {/* Progress Track */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
        {ORDER_STEPS.map((step, idx) => {
          const currentIdx = ORDER_STEPS.indexOf(ord.status);
          const active =
            ord.status === step ||
            (currentIdx >= idx && currentIdx !== -1) ||
            ord.status === 'Completed';
          return (
            <div
              key={step}
              className={`py-2 px-2 rounded-lg border text-[11px] font-medium ${
                active
                  ? 'border-[#246BFE] bg-[#246BFE]/10 text-[#246BFE] dark:text-[#00D9FF]'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              {step}
            </div>
          );
        })}
      </div>

      <div className="grid md:grid-cols-2 gap-6 text-sm">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500">Request Details</p>
          <p>
            Status: <span className="font-semibold text-[#246BFE] dark:text-[#00D9FF]">{ord.status}</span>
          </p>
          <p>Contact Phone: <span className="font-mono">{ord.customerPhone || userProfile?.phone || '—'}</span></p>
          <p>Assigned Team: {ord.assignedStaffName || 'Pending Assignment'}</p>
          <p className="font-mono tabular-nums">
            Revisions Used: {ord.revisionCount} / {ord.maxRevisions}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300 pt-2 whitespace-pre-line">
            {ord.requirements}
          </p>
          {ord.referenceLinks && (
            <p className="text-xs text-slate-500">
              Reference Links:{' '}
              {isSafeHttpUrl(ord.referenceLinks) ? (
                <a
                  href={ord.referenceLinks}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#246BFE] dark:text-[#00D9FF] hover:underline break-all"
                >
                  {ord.referenceLinks}
                </a>
              ) : (
                <span>{ord.referenceLinks}</span>
              )}
            </p>
          )}
          {selectedOrderFiles.length > 0 && (
            <div className="pt-2 space-y-1">
              <p className="text-xs font-semibold text-slate-500">Attached Reference Files</p>
              {selectedOrderFiles.map((f) => (
                <a
                  key={f.id}
                  href={isSafeHttpUrl(f.downloadUrl) ? f.downloadUrl : '#'}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 text-xs text-[#246BFE] dark:text-[#00D9FF] hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{f.fileName}</span>
                </a>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <p className="text-xs font-semibold text-slate-500">Deliverables &amp; Payment</p>
          {ord.deliverableNotes && (
            <p className="text-xs p-3 rounded-lg bg-slate-50 dark:bg-[#080B12] border border-slate-200 dark:border-slate-800">
              {ord.deliverableNotes}
            </p>
          )}
          {(ord.deliverableUrls || []).length > 0 ? (
            <div className="space-y-1.5">
              {ord.deliverableUrls?.map((url, idx) =>
                isSafeHttpUrl(url) ? (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 text-xs text-[#246BFE] dark:text-[#00D9FF] hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Deliverable File #{idx + 1}</span>
                  </a>
                ) : (
                  <span key={url} className="block text-xs text-slate-500">
                    Deliverable #{idx + 1}: {url}
                  </span>
                )
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No deliverables uploaded yet.</p>
          )}

          {/* Pay Unpaid / Quoted Order via Razorpay */}
          {ord.paymentStatus !== 'paid' &&
            ['Submitted', 'Quotation Sent', 'Awaiting Payment'].includes(ord.status) &&
            (ord.quotationInr || 0) > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCheckoutState({
                    payload: {
                      title: `Pay Request ${ord.orderNumber}`,
                      subtitle: ord.serviceName,
                      purpose: 'order',
                      referenceId: ord.id,
                      baseAmountInr: ord.quotationInr || 0,
                      userEmail: firebaseUser?.email || '',
                      userName: userProfile?.displayName || 'Member',
                      userPhone: ord.customerPhone || userProfile?.phone || '',
                    },
                    onComplete: async (res) => {
                      if (res.gateway === 'credits') return;
                      await customerPayQuotedOrder({
                        order: ord,
                        paymentMethod: res.gateway,
                        amountPaidInr: res.amountPaidInr,
                        razorpayOrderId: res.razorpayOrderId,
                        razorpayPaymentId: res.razorpayPaymentId,
                        verificationToken: res.verificationToken,
                        settings,
                      });
                      setCheckoutState(null);
                      setBanner({ type: 'ok', text: 'Payment verified and request confirmed.' });
                      await loadAll();
                      setSelectedOrder(null);
                    },
                  });
                }}
                className="px-4 py-2 rounded-lg bg-[#246BFE] hover:bg-blue-500 text-white text-xs font-semibold"
              >
                Complete Payment ({formatInr(ord.quotationInr || 0)})
              </button>
            )}

          {/* Revision & Completion */}
          {ord.paymentStatus === 'paid' && !['Completed', 'Cancelled', 'Refunded'].includes(ord.status) && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              {ord.revisionCount < ord.maxRevisions && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={revisionNote}
                    onChange={(e) => setRevisionNote(e.target.value)}
                    placeholder="Describe requested revision..."
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!revisionNote.trim()) return;
                      try {
                        await customerRequestOrderRevision(ord, revisionNote);
                        setRevisionNote('');
                        setBanner({ type: 'ok', text: 'Revision requested.' });
                        await loadAll();
                        setSelectedOrder(null);
                      } catch (err) {
                        setBanner({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Unable to request revision.',
                        });
                      }
                    }}
                    className="px-3 py-2 text-xs font-semibold rounded-lg border border-amber-500/40 text-amber-500"
                  >
                    Request Revision
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={async () => {
                  try {
                    await customerConfirmOrderComplete(ord.id);
                    setBanner({ type: 'ok', text: 'Order confirmed as completed.' });
                    await loadAll();
                    setSelectedOrder(null);
                  } catch (err) {
                    setBanner({
                      type: 'err',
                      text: err instanceof Error ? err.message : 'Unable to confirm completion.',
                    });
                  }
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#16C784] text-white"
              >
                Confirm Completion
              </button>
            </div>
          )}

          {ord.status === 'Completed' && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-semibold">Leave a Review</p>
              <div className="flex gap-2">
                <select
                  value={reviewRating}
                  onChange={(e) => setReviewRating(Number(e.target.value))}
                  className="px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>{n} / 5</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Share your feedback..."
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!reviewComment.trim()) return;
                    try {
                      await submitServiceReview({
                        userId: uid,
                        userName: userProfile?.displayName || 'Member',
                        serviceId: ord.serviceId,
                        orderId: ord.id,
                        rating: reviewRating,
                        comment: reviewComment,
                      });
                      setReviewComment('');
                      setBanner({ type: 'ok', text: 'Thank you for your review.' });
                    } catch (err) {
                      setBanner({
                        type: 'err',
                        text: err instanceof Error ? err.message : 'Unable to submit review.',
                      });
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#246BFE] text-white"
                >
                  Submit
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-[#080B12] dark:text-white pb-20 md:pb-0">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#101827] shrink-0">
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onGoPublic} className="min-w-0 text-left">
            <BrandMark settings={settings} compact />
          </button>
        </div>

        {/* Profile quick card */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          {userProfile?.photoURL && isSafeHttpUrl(userProfile.photoURL) ? (
            <img
              src={userProfile.photoURL}
              alt={userProfile.displayName}
              className="w-9 h-9 rounded-full object-cover border border-[#246BFE]/40 shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-[#246BFE]/20 border border-[#246BFE]/40 flex items-center justify-center text-xs font-bold text-[#246BFE] dark:text-[#00D9FF] shrink-0">
              {initialsFrom(userProfile?.displayName, firebaseUser?.email || undefined)}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold truncate">
              {userProfile?.displayName || firebaseUser?.displayName || 'Customer'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {activeMembership ? activeMembership.planName : 'Standard Customer'}
            </p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSelectedOrder(null);
                setTab(item.id);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                tab === item.id
                  ? 'bg-[#246BFE] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
          {isStaff && onGoAdmin && (
            <button
              type="button"
              onClick={onGoAdmin}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#00D9FF]/40 text-[#246BFE] dark:text-[#00D9FF] hover:bg-[#00D9FF]/10"
            >
              <Shield className="w-4 h-4" />
              <span>Admin Workspace</span>
            </button>
          )}
          <button
            type="button"
            onClick={onGoPublic}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Public Website</span>
          </button>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#EF4444] hover:bg-[#EF4444]/10"
          >
            <LogOut className="w-4 h-4" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-14 md:h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#080B12]/90 backdrop-blur-md flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="md:hidden">
              <BrandMark settings={settings} compact />
            </div>
            <span className="hidden md:inline text-sm font-semibold text-slate-700 dark:text-slate-200 truncate">
              {navItems.find((n) => n.id === tab)?.label}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTab('membership')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-[#101827] whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#00D9FF]" />
              <span>{activeMembership ? activeMembership.planName : 'No Membership'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('notifications')}
              aria-label="Notifications"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#101827] relative"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 text-[10px] font-mono bg-[#246BFE] text-white rounded-full px-1.5">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#101827]"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {isStaff && onGoAdmin && (
              <button
                type="button"
                onClick={onGoAdmin}
                className="md:hidden px-2.5 py-1.5 rounded-lg bg-[#246BFE] text-white text-xs font-semibold whitespace-nowrap"
              >
                Admin
              </button>
            )}
            {/* Visible Mobile Logout */}
            <button
              type="button"
              onClick={logout}
              aria-label="Logout"
              className="md:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#EF4444]/40 text-[#EF4444] hover:bg-[#EF4444]/10 text-xs font-semibold whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        {/* Mobile Secondary Tab Switcher */}
        <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSelectedOrder(null);
                setTab(item.id);
              }}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                tab === item.id
                  ? 'bg-[#246BFE] text-white'
                  : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-[#080B12]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Main Scroll Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {isSuspended && (
            <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-xs text-[#EF4444]">
              <p className="font-semibold">Account Suspended</p>
              <p>New orders, project submissions, and membership purchases are disabled. Please open a support ticket.</p>
            </div>
          )}

          {firebaseUser && !firebaseUser.emailVerified && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-amber-800 dark:text-amber-200">
                <p className="font-semibold">Verify your email address</p>
                <p>Check {firebaseUser.email} for a verification link to unlock full account security.</p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await sendVerificationEmail();
                      setBanner({ type: 'ok', text: 'Verification email sent.' });
                    } catch (err) {
                      setBanner({
                        type: 'err',
                        text: err instanceof Error ? err.message : 'Unable to send verification email.',
                      });
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                >
                  Resend Email
                </button>
                <button
                  type="button"
                  onClick={refreshUserState}
                  className="px-3 py-1.5 rounded-lg border border-amber-500/40 text-xs font-semibold"
                >
                  I Verified
                </button>
              </div>
            </div>
          )}

          {banner && (
            <div
              className={`rounded-xl border p-3.5 text-xs flex items-center justify-between gap-4 ${
                banner.type === 'ok'
                  ? 'border-[#16C784]/40 bg-[#16C784]/10 text-[#16C784]'
                  : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
              }`}
            >
              <span>{banner.text}</span>
              <button type="button" onClick={() => setBanner(null)} className="font-semibold shrink-0">
                Dismiss
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {/* TAB: OVERVIEW */}
              {tab === 'overview' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="flex items-start gap-4">
                      {userProfile?.photoURL && isSafeHttpUrl(userProfile.photoURL) ? (
                        <img
                          src={userProfile.photoURL}
                          alt={userProfile.displayName}
                          className="w-14 h-14 rounded-2xl object-cover border border-[#246BFE]/40 shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-2xl bg-[#246BFE]/20 border border-[#246BFE]/40 flex items-center justify-center text-base font-bold text-[#246BFE] dark:text-[#00D9FF] shrink-0">
                          {initialsFrom(userProfile?.displayName, firebaseUser?.email || undefined)}
                        </div>
                      )}
                      <div className="space-y-1">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {firebaseUser?.email} · {userProfile?.phone || 'Add phone in Profile'} · Member since{' '}
                          {accountCreatedAt ? formatDateTime(accountCreatedAt) : 'Active'}
                        </p>
                        <h1 className="text-2xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
                          Welcome back, {userProfile?.displayName || firebaseUser?.displayName || 'Customer'}
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {activeMembership
                            ? `${activeMembership.planName} active until ${formatDateTime(activeMembership.expiryDate)}`
                            : 'No active time-based membership — browse plans or order any service directly.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!activeMembership ? (
                        <button
                          type="button"
                          onClick={() => setTab('membership')}
                          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] hover:bg-blue-500 text-white whitespace-nowrap"
                        >
                          Subscribe Membership
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const currentPlan = plans.find((p) => p.id === activeMembership.planId) || plans[0];
                            if (currentPlan) openPlanCheckout(currentPlan, 'renewal');
                          }}
                          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] hover:bg-blue-500 text-white whitespace-nowrap"
                        >
                          Renew Membership
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setTab('services')}
                        className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Request Service
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('support')}
                        className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Support
                      </button>
                    </div>
                  </div>

                  {/* 4 KPI Cards */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Membership Status</p>
                      <p className={`text-xl font-bold mt-1 ${activeMembership ? 'text-[#16C784]' : 'text-amber-500'}`}>
                        {activeMembership ? activeMembership.planName : 'No Active Plan'}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        {activeMembership ? `Exp: ${formatDateTime(activeMembership.expiryDate)}` : 'Time-based plans'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Service Requests</p>
                      <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#246BFE] dark:text-[#00D9FF]">
                        {orders.length}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">
                        Pending payment: {pendingRequests.length}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Confirmed / Completed</p>
                      <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#16C784]">
                        {paidOrders.length} / {completedOrdersCount}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">
                        Custom projects: {projects.length}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Verified Payments</p>
                      <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                        {formatInr(totalSpentInr)}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">
                        {transactions.length} transactions
                      </p>
                    </div>
                  </div>

                  {/* Recent Orders & Payments */}
                  <div className="grid lg:grid-cols-2 gap-6">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-bold">Recent Service Requests</h2>
                        <button
                          type="button"
                          onClick={() => setTab('requests')}
                          className="text-xs font-semibold text-[#246BFE] dark:text-[#00D9FF]"
                        >
                          View all
                        </button>
                      </div>
                      {orders.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4">
                          No requests yet. Explore services to start your first order.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800">
                          {orders.slice(0, 5).map((ord) => (
                            <div key={ord.id} className="py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold truncate">{ord.serviceName}</p>
                                <p className="text-xs text-slate-500 font-mono">
                                  {ord.orderNumber} · {formatDateTime(ord.createdAt)}
                                </p>
                              </div>
                              <span className="text-xs font-medium text-[#246BFE] dark:text-[#00D9FF] shrink-0">
                                {ord.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-bold">Recent Payments</h2>
                        <button
                          type="button"
                          onClick={() => setTab('payments')}
                          className="text-xs font-semibold text-[#246BFE] dark:text-[#00D9FF]"
                        >
                          View all
                        </button>
                      </div>
                      {transactions.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4">No payment transactions recorded yet.</p>
                      ) : (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800">
                          {transactions.slice(0, 5).map((tx) => (
                            <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold capitalize truncate">
                                  {tx.purpose} · {tx.gateway}
                                </p>
                                <p className="text-xs text-slate-500 font-mono">
                                  {tx.receiptNumber} · {tx.status}
                                </p>
                              </div>
                              <span className="text-sm font-mono font-bold tabular-nums">
                                {formatInr(tx.amountInr)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: TIME-BASED MEMBERSHIP */}
              {tab === 'membership' && (
                <div className="space-y-8">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs text-slate-500">Current Time-Based Subscription</p>
                      <h2 className="text-2xl font-bold mt-0.5">
                        {activeMembership ? activeMembership.planName : 'No Active Membership'}
                      </h2>
                      {activeMembership ? (
                        <p className="text-xs text-slate-500 mt-1">
                          Status: <span className="text-[#16C784] font-semibold uppercase">{activeMembership.status}</span> · Start{' '}
                          {formatDateTime(activeMembership.startDate)} · Expiry{' '}
                          {formatDateTime(activeMembership.expiryDate)}
                        </p>
                      ) : (
                        <p className="text-xs text-slate-500 mt-1">
                          Choose Monthly, Quarterly, Half-Yearly, or Yearly access. No credit tokens—clear validity dates and SLA priority.
                        </p>
                      )}
                    </div>
                    {activeMembership && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const plan = plans.find((p) => p.id === activeMembership.planId) || plans[0];
                            if (plan) openPlanCheckout(plan, 'renewal');
                          }}
                          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] text-white"
                        >
                          Renew Plan
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await cancelCustomerMembership(activeMembership.id);
                              setBanner({ type: 'ok', text: 'Membership cancelled.' });
                              await loadAll();
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to cancel membership.',
                              });
                            }
                          }}
                          className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#EF4444]/40 text-[#EF4444] hover:bg-[#EF4444]/10"
                        >
                          Cancel Plan
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-lg font-bold mb-4">Membership Plans (Monthly to Yearly)</h3>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {plans.filter((p) => p.active).map((plan) => {
                        const isCurrent = activeMembership?.planId === plan.id;
                        const actionType = !activeMembership
                          ? 'purchase'
                          : isCurrent
                          ? 'renewal'
                          : plan.priceInr > (activeMembership.pricePaidInr || 0)
                          ? 'upgrade'
                          : 'downgrade';
                        return (
                          <div
                            key={plan.id}
                            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5 flex flex-col justify-between space-y-4"
                          >
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-bold">{plan.name}</span>
                                <span className="font-mono text-[#00D9FF]">{plan.durationDays}d</span>
                              </div>
                              <p className="text-2xl font-extrabold font-mono tabular-nums">
                                {formatInr(plan.priceInr)}
                              </p>
                              <p className="text-xs text-slate-500">{plan.description}</p>
                              <p className="text-xs font-mono text-[#246BFE] dark:text-[#00D9FF]">
                                {plan.supportPriority} SLA · Up to {plan.revisionLimit} revisions
                              </p>
                              {plan.includedServices && plan.includedServices.length > 0 && (
                                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                                  {plan.includedServices.map((b) => (
                                    <li key={b} className="flex items-start gap-1.5">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#16C784] shrink-0 mt-0.5" />
                                      <span>{b}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => openPlanCheckout(plan, actionType)}
                              className="w-full py-2 px-3 rounded-lg bg-[#246BFE] hover:bg-blue-500 text-white text-xs font-semibold capitalize"
                            >
                              {isCurrent ? 'Renew Plan' : `${actionType} to ${plan.name}`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-3">
                    <h3 className="text-base font-bold">Membership History</h3>
                    {memberships.length === 0 ? (
                      <p className="text-xs text-slate-500">No membership history yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2 pr-4">Plan</th>
                              <th className="py-2 pr-4">Type</th>
                              <th className="py-2 pr-4">Status</th>
                              <th className="py-2 pr-4">Paid</th>
                              <th className="py-2 pr-4">Start</th>
                              <th className="py-2">Expiry</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {memberships.map((m) => (
                              <tr key={m.id}>
                                <td className="py-2.5 pr-4 font-semibold">{m.planName}</td>
                                <td className="py-2.5 pr-4 capitalize">{m.actionType || 'purchase'}</td>
                                <td className="py-2.5 pr-4 capitalize font-semibold">{m.status}</td>
                                <td className="py-2.5 pr-4 font-mono tabular-nums">{formatInr(m.pricePaidInr)}</td>
                                <td className="py-2.5 pr-4">{formatDateTime(m.startDate)}</td>
                                <td className="py-2.5">{formatDateTime(m.expiryDate)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB: EXPLORE SERVICES & SERVICE REQUEST WORKFLOW */}
              {tab === 'services' && (
                <div className="space-y-6">
                  {orderingService ? (
                    <form
                      onSubmit={handleSubmitOrder}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-5 max-w-2xl"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="text-xs text-[#246BFE] dark:text-[#00D9FF] font-semibold">
                            {orderingService.categoryName}
                          </p>
                          <h2 className="text-xl font-bold">{orderingService.name}</h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOrderingService(null)}
                          className="text-xs text-slate-500 hover:underline shrink-0"
                        >
                          Back to Services
                        </button>
                      </div>

                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {orderingService.description}
                      </p>

                      {/* Price Review Box */}
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080B12] p-4 space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Service Price (Base)</span>
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                            {formatInr(orderingService.priceInr)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Estimated Delivery &amp; Revisions</span>
                          <span className="font-mono">
                            {orderingService.deliveryDays} days · {orderingService.revisionLimit} revisions
                          </span>
                        </div>
                        {orderingService.requiredInfo && (
                          <p className="pt-2 border-t border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                            Brief guide: {orderingService.requiredInfo}
                          </p>
                        )}
                      </div>

                      <div className="space-y-2">
                        <label className="text-xs font-semibold">Contact Phone / WhatsApp Number *</label>
                        <input
                          type="tel"
                          required
                          value={orderPhone}
                          onChange={(e) => setOrderPhone(e.target.value)}
                          placeholder="+91 98765 43210"
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>

                      <div className="space-y-2">
                        <label className="text-xs font-semibold">Service Requirements &amp; Instructions *</label>
                        <textarea
                          required
                          rows={4}
                          value={orderRequirements}
                          onChange={(e) => setOrderRequirements(e.target.value)}
                          placeholder="Describe your brand, copy, target platform, style direction, and expected outcomes..."
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>

                      <div className="space-y-2">
                        <label className="text-xs font-semibold">Reference Links (Google Drive, Figma, Docs)</label>
                        <input
                          type="text"
                          value={orderRefLinks}
                          onChange={(e) => setOrderRefLinks(e.target.value)}
                          placeholder="https://..."
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>

                      {/* File Upload / Reference Link Attachment */}
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                        <p className="text-xs font-semibold">Reference File Attachments</p>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                            <FileUp className="w-4 h-4" />
                            <span>Upload File (Max 10MB)</span>
                            <input
                              type="file"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleFileAttach(f, 'order', orderNonce);
                              }}
                            />
                          </label>
                          <div className="flex flex-1 gap-2 min-w-[240px]">
                            <input
                              type="text"
                              value={externalFileName}
                              onChange={(e) => setExternalFileName(e.target.value)}
                              placeholder="File label"
                              className="w-28 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                            />
                            <input
                              type="url"
                              value={externalFileUrl}
                              onChange={(e) => setExternalFileUrl(e.target.value)}
                              placeholder="Or paste https:// file URL"
                              className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                            />
                            <button
                              type="button"
                              onClick={() => handleAttachExternalLink('order', orderNonce)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                        {orderFiles.length > 0 && (
                          <ul className="text-xs space-y-1 text-slate-600 dark:text-slate-300">
                            {orderFiles.map((f) => (
                              <li key={f.id}>Attached: {f.fileName}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {/* Checkout Mode Selection */}
                      <div className="space-y-2">
                        <label className="text-xs font-semibold">Confirmation Method</label>
                        <div className="grid sm:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => setOrderPaymentChoice('razorpay')}
                            className={`p-3.5 rounded-xl border text-left text-xs ${
                              orderPaymentChoice === 'razorpay'
                                ? 'border-[#246BFE] bg-[#246BFE]/10'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <p className="font-bold">Pay with Razorpay &amp; Confirm</p>
                            <p className="font-mono text-[#00D9FF] mt-0.5">
                              {formatInr(orderingService.priceInr)} + {settings.taxPercent}% GST
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setOrderPaymentChoice('pending')}
                            className={`p-3.5 rounded-xl border text-left text-xs ${
                              orderPaymentChoice === 'pending'
                                ? 'border-[#246BFE] bg-[#246BFE]/10'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <p className="font-bold">Request Custom Quotation</p>
                            <p className="text-slate-500 mt-0.5">Unpaid draft until admin quotes</p>
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={submittingOrder || isSuspended}
                        className="w-full py-3 px-4 rounded-xl bg-[#246BFE] hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold"
                      >
                        {submittingOrder
                          ? 'Submitting Request...'
                          : orderPaymentChoice === 'razorpay'
                          ? `Proceed to Razorpay Checkout (${formatInr(orderingService.priceInr)})`
                          : 'Submit Unpaid Quote Request'}
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setSvcCatFilter('all')}
                            className={`px-3.5 py-2 text-xs font-semibold rounded-lg ${
                              svcCatFilter === 'all'
                                ? 'bg-[#246BFE] text-white'
                                : 'border border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            All ({activeServices.length})
                          </button>
                          {categories.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setSvcCatFilter(c.id)}
                              className={`px-3.5 py-2 text-xs font-semibold rounded-lg ${
                                svcCatFilter === c.id
                                  ? 'bg-[#246BFE] text-white'
                                  : 'border border-slate-200 dark:border-slate-800'
                              }`}
                            >
                              {c.name}
                            </button>
                          ))}
                        </div>
                        <input
                          type="search"
                          value={svcSearch}
                          onChange={(e) => setSvcSearch(e.target.value)}
                          placeholder="Search services..."
                          className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827]"
                        />
                      </div>

                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        {activeServices
                          .filter(
                            (s) =>
                              (svcCatFilter === 'all' || s.categoryId === svcCatFilter) &&
                              (!svcSearch.trim() ||
                                s.name.toLowerCase().includes(svcSearch.toLowerCase()) ||
                                s.description.toLowerCase().includes(svcSearch.toLowerCase()))
                          )
                          .map((svc) => (
                            <div
                              key={svc.id}
                              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] overflow-hidden flex flex-col justify-between"
                            >
                              {svc.thumbnailUrl && isSafeHttpUrl(svc.thumbnailUrl) && (
                                <img
                                  src={svc.thumbnailUrl}
                                  alt={svc.name}
                                  className="w-full h-36 object-cover border-b border-slate-200 dark:border-slate-800"
                                />
                              )}
                              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                                <div className="space-y-2">
                                  <p className="text-xs text-[#246BFE] dark:text-[#00D9FF] font-medium">
                                    {svc.categoryName} · {svc.deliveryDays}d · {svc.revisionLimit} revisions
                                  </p>
                                  <h3 className="text-base font-bold">{svc.name}</h3>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {svc.description}
                                  </p>
                                </div>
                                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                                  <div>
                                    <p className="text-base font-extrabold font-mono tabular-nums">
                                      {formatInr(svc.priceInr)}
                                    </p>
                                    <p className="text-[11px] font-mono text-[#16C784]">INR Verified</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOrderingService(svc);
                                      setOrderNonce(makeId('nonce'));
                                      setOrderFiles([]);
                                      setOrderPaymentChoice('razorpay');
                                    }}
                                    className="px-3.5 py-2 rounded-lg bg-[#246BFE] hover:bg-blue-500 text-white text-xs font-semibold"
                                  >
                                    Request Service
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB: MY SERVICE REQUESTS */}
              {tab === 'requests' && (
                <div className="space-y-6">
                  {selectedOrder ? (
                    renderOrderDetail(selectedOrder)
                  ) : (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h2 className="text-lg font-bold">My Service Requests ({orders.length})</h2>
                          <p className="text-xs text-slate-500">
                            Track request confirmation, payment status, instructions, and live fulfillment updates.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTab('services')}
                          className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] text-white"
                        >
                          New Request
                        </button>
                      </div>
                      {orders.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6">No service requests submitted yet.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                              <tr>
                                <th className="py-2 pr-4">Request ID</th>
                                <th className="py-2 pr-4">Service</th>
                                <th className="py-2 pr-4">Payment</th>
                                <th className="py-2 pr-4">Status</th>
                                <th className="py-2 pr-4">Amount</th>
                                <th className="py-2 pr-4">Date</th>
                                <th className="py-2 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                              {orders.map((ord) => (
                                <tr key={ord.id}>
                                  <td className="py-3 pr-4 font-mono">{ord.orderNumber}</td>
                                  <td className="py-3 pr-4 font-semibold">{ord.serviceName}</td>
                                  <td className="py-3 pr-4 capitalize">
                                    <span
                                      className={
                                        ord.paymentStatus === 'paid'
                                          ? 'text-[#16C784] font-semibold'
                                          : 'text-amber-500 font-semibold'
                                      }
                                    >
                                      {ord.paymentStatus || 'pending'}
                                    </span>
                                  </td>
                                  <td className="py-3 pr-4">{ord.status}</td>
                                  <td className="py-3 pr-4 font-mono tabular-nums">
                                    {formatInr(ord.amountPaidInr || ord.quotationInr || 0)}
                                  </td>
                                  <td className="py-3 pr-4">{formatDateTime(ord.createdAt)}</td>
                                  <td className="py-3 text-right">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedOrder(ord)}
                                      className="text-[#246BFE] dark:text-[#00D9FF] font-semibold hover:underline"
                                    >
                                      Track
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: MY ORDERS */}
              {tab === 'orders' && (
                <div className="space-y-6">
                  {selectedOrder ? (
                    renderOrderDetail(selectedOrder)
                  ) : (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h2 className="text-lg font-bold">Confirmed Orders ({paidOrders.length})</h2>
                          <p className="text-xs text-slate-500">
                            Payment-verified orders actively queued or delivered by NEXSCAN PRO.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTab('services')}
                          className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] text-white"
                        >
                          Order Service
                        </button>
                      </div>
                      {paidOrders.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6">
                          No confirmed paid orders yet. Completed Razorpay checkouts appear here immediately.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                              <tr>
                                <th className="py-2 pr-4">Order ID</th>
                                <th className="py-2 pr-4">Service</th>
                                <th className="py-2 pr-4">Status</th>
                                <th className="py-2 pr-4">Paid</th>
                                <th className="py-2 pr-4">Date</th>
                                <th className="py-2 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                              {paidOrders.map((ord) => (
                                <tr key={ord.id}>
                                  <td className="py-3 pr-4 font-mono">{ord.orderNumber}</td>
                                  <td className="py-3 pr-4 font-semibold">{ord.serviceName}</td>
                                  <td className="py-3 pr-4 text-[#00D9FF] font-semibold">{ord.status}</td>
                                  <td className="py-3 pr-4 font-mono tabular-nums">
                                    {formatInr(ord.amountPaidInr || 0)}
                                  </td>
                                  <td className="py-3 pr-4">{formatDateTime(ord.createdAt)}</td>
                                  <td className="py-3 text-right">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedOrder(ord)}
                                      className="text-[#246BFE] dark:text-[#00D9FF] font-semibold hover:underline"
                                    >
                                      Open
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: PAYMENT HISTORY */}
              {tab === 'payments' && (
                <div className="space-y-6">
                  <div className="grid sm:grid-cols-3 gap-4">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                      <p className="text-xs text-slate-500">Total Verified Spend</p>
                      <p className="text-3xl font-extrabold font-mono tabular-nums text-[#16C784] mt-1">
                        {formatInr(totalSpentInr)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                      <p className="text-xs text-slate-500">Transactions</p>
                      <p className="text-3xl font-extrabold font-mono tabular-nums mt-1">
                        {transactions.length}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                      <p className="text-xs text-slate-500">Refund Requests</p>
                      <p className="text-3xl font-extrabold font-mono tabular-nums mt-1">
                        {refunds.length}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                    <h2 className="text-base font-bold">Payment History &amp; Receipts</h2>
                    {transactions.length === 0 ? (
                      <p className="text-xs text-slate-500">No payment transactions yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2 pr-4">Receipt #</th>
                              <th className="py-2 pr-4">Purpose</th>
                              <th className="py-2 pr-4">Gateway</th>
                              <th className="py-2 pr-4">Status</th>
                              <th className="py-2 pr-4">Date</th>
                              <th className="py-2 pr-4 text-right">Amount</th>
                              <th className="py-2 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {transactions.map((tx) => (
                              <tr key={tx.id}>
                                <td className="py-2.5 pr-4 font-mono">{tx.receiptNumber}</td>
                                <td className="py-2.5 pr-4 capitalize">{tx.purpose}</td>
                                <td className="py-2.5 pr-4 capitalize">{tx.gateway}</td>
                                <td className="py-2.5 pr-4 capitalize">{tx.status}</td>
                                <td className="py-2.5 pr-4">{formatDateTime(tx.createdAt)}</td>
                                <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold">
                                  {formatInr(tx.amountInr)}
                                </td>
                                <td className="py-2.5 text-right space-x-3">
                                  <button
                                    type="button"
                                    onClick={() => setReceiptTxn(tx)}
                                    className="text-[#246BFE] dark:text-[#00D9FF] font-semibold"
                                  >
                                    Receipt
                                  </button>
                                  {tx.status === 'verified' &&
                                    tx.amountInr > 0 &&
                                    !refunds.some(
                                      (r) =>
                                        r.transactionId === tx.id &&
                                        ['requested', 'approved', 'processed'].includes(r.status)
                                    ) && (
                                      <button
                                        type="button"
                                        onClick={() => setRefundTxn(tx)}
                                        className="text-amber-500 font-semibold"
                                      >
                                        Refund
                                      </button>
                                    )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {refunds.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                        <p className="font-semibold">Refund Requests</p>
                        {refunds.map((r) => (
                          <p key={r.id} className="text-slate-500">
                            {r.transactionId} · {formatInr(r.amountInr)} · Status: {r.status}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB: WEBSITE & APP PROJECTS */}
              {tab === 'projects' && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-lg font-bold">Website &amp; App Projects</h2>
                      <p className="text-xs text-slate-500">
                        Submit custom briefs, review formal quotations, track milestones, and receive final builds.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowProjectForm((v) => !v)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] text-white inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Submit Project Brief</span>
                    </button>
                  </div>

                  {showProjectForm && (
                    <form
                      onSubmit={handleCreateProject}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4 max-w-2xl"
                    >
                      <h3 className="text-base font-bold">New Custom Development Brief</h3>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={projTitle}
                          onChange={(e) => setProjTitle(e.target.value)}
                          placeholder="Project title"
                          className="px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                        <select
                          value={projType}
                          onChange={(e) => setProjType(e.target.value)}
                          className="px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        >
                          <option>Landing Page Development</option>
                          <option>Business Website</option>
                          <option>E-Commerce Website</option>
                          <option>Portfolio Website</option>
                          <option>Android Application Development</option>
                          <option>Custom Software Project</option>
                        </select>
                      </div>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <select
                          value={projBudget}
                          onChange={(e) => setProjBudget(e.target.value)}
                          className="px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        >
                          <option>₹5,000 - ₹10,000</option>
                          <option>₹10,000 - ₹25,000</option>
                          <option>₹25,000 - ₹75,000</option>
                          <option>₹75,000+</option>
                        </select>
                        <input
                          type="text"
                          value={projLinks}
                          onChange={(e) => setProjLinks(e.target.value)}
                          placeholder="Reference URLs (Figma, inspiration sites)"
                          className="px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>
                      <textarea
                        required
                        rows={4}
                        value={projDesc}
                        onChange={(e) => setProjDesc(e.target.value)}
                        placeholder="Describe features, pages/screens, integrations, and timeline..."
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      />
                      <button
                        type="submit"
                        className="px-5 py-2.5 rounded-xl bg-[#246BFE] text-white text-xs font-semibold"
                      >
                        Submit Brief for Quotation
                      </button>
                    </form>
                  )}

                  {projects.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-8 text-center text-xs text-slate-500">
                      No custom website or app projects submitted yet.
                    </div>
                  ) : (
                    <div className="grid md:grid-cols-2 gap-5">
                      {projects.map((prj) => (
                        <div
                          key={prj.id}
                          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-xs font-mono text-slate-500">
                                {prj.projectNumber} · {prj.projectType}
                              </p>
                              <h3 className="text-base font-bold mt-0.5">{prj.title}</h3>
                            </div>
                            <span className="text-xs font-semibold text-[#246BFE] dark:text-[#00D9FF]">
                              {prj.status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3">
                            {prj.description}
                          </p>
                          <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                            <div>
                              <span className="text-slate-500">Quotation:</span>{' '}
                              <span className="font-mono font-semibold">
                                {prj.quotationInr ? formatInr(prj.quotationInr) : 'Pending Quote'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500">Deadline:</span>{' '}
                              <span>{prj.deadline || 'TBD'}</span>
                            </div>
                          </div>

                          {(prj.milestones || []).length > 0 && (
                            <div className="space-y-1.5 pt-2">
                              <p className="text-xs font-semibold text-slate-500">Milestones</p>
                              {prj.milestones?.map((m) => (
                                <div key={m.id} className="flex justify-between text-xs">
                                  <span>{m.title}</span>
                                  <span className="font-mono text-slate-500">{m.status}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {(prj.finalDeliveryUrls || []).length > 0 && (
                            <div className="space-y-1">
                              <p className="text-xs font-semibold text-[#16C784]">Final Delivery Files</p>
                              {prj.finalDeliveryUrls?.map((u, i) =>
                                isSafeHttpUrl(u) ? (
                                  <a
                                    key={u}
                                    href={u}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block text-xs text-[#246BFE] dark:text-[#00D9FF] hover:underline"
                                  >
                                    Delivery Link #{i + 1}
                                  </a>
                                ) : (
                                  <span key={u} className="block text-xs text-slate-500">
                                    Delivery #{i + 1}: {u}
                                  </span>
                                )
                              )}
                            </div>
                          )}

                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-500">Project Files</span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const list = await fetchFilesForContext(uid, prj.id);
                                    setProjFilesMap((prev) => ({ ...prev, [prj.id]: list }));
                                  }}
                                  className="text-[11px] text-[#246BFE] dark:text-[#00D9FF] hover:underline"
                                >
                                  View Files
                                </button>
                                <label className="text-[11px] font-semibold text-[#246BFE] dark:text-[#00D9FF] cursor-pointer hover:underline">
                                  Upload File
                                  <input
                                    type="file"
                                    className="hidden"
                                    onChange={async (e) => {
                                      const f = e.target.files?.[0];
                                      if (!f) return;
                                      try {
                                        const asset = await uploadAttachment({
                                          ownerId: uid,
                                          contextType: 'project',
                                          contextId: prj.id,
                                          file: f,
                                        });
                                        setProjFilesMap((prev) => ({
                                          ...prev,
                                          [prj.id]: [...(prev[prj.id] || []), asset],
                                        }));
                                        setBanner({ type: 'ok', text: `Uploaded ${asset.fileName}` });
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Upload failed.',
                                        });
                                      }
                                    }}
                                  />
                                </label>
                              </div>
                            </div>
                            {(projFilesMap[prj.id] || []).length > 0 && (
                              <ul className="space-y-1">
                                {(projFilesMap[prj.id] || []).map((f) => (
                                  <li key={f.id}>
                                    <a
                                      href={isSafeHttpUrl(f.downloadUrl) ? f.downloadUrl : '#'}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-xs text-[#246BFE] dark:text-[#00D9FF] hover:underline"
                                    >
                                      {f.fileName}
                                    </a>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          {prj.status === 'Quotation Sent' && (prj.quotationInr || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCheckoutState({
                                  payload: {
                                    title: `Project ${prj.projectNumber}`,
                                    subtitle: prj.title,
                                    purpose: 'project',
                                    referenceId: prj.id,
                                    baseAmountInr: prj.quotationInr || 0,
                                    userEmail: firebaseUser?.email || '',
                                    userName: userProfile?.displayName || 'Member',
                                    userPhone: userProfile?.phone || '',
                                  },
                                  onComplete: async (res) => {
                                    if (res.gateway === 'credits') return;
                                    await customerPayProjectQuotation({
                                      project: prj,
                                      gateway: res.gateway,
                                      amountPaidInr: res.amountPaidInr,
                                      razorpayOrderId: res.razorpayOrderId || '',
                                      razorpayPaymentId: res.razorpayPaymentId || '',
                                      verificationToken: res.verificationToken || '',
                                    });
                                    setCheckoutState(null);
                                    setBanner({
                                      type: 'ok',
                                      text:
                                        res.gateway === 'manual'
                                          ? 'Manual payment submitted for admin verification.'
                                          : 'Project quotation paid and confirmed.',
                                    });
                                    await loadAll();
                                  },
                                });
                              }}
                              className="w-full py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                            >
                              Accept &amp; Pay Quotation ({formatInr(prj.quotationInr || 0)})
                            </button>
                          )}

                          {!['Submitted', 'Under Review', 'Completed', 'Cancelled'].includes(prj.status) && (
                            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={projRevisionNotes[prj.id] || ''}
                                  onChange={(e) =>
                                    setProjRevisionNotes((prev) => ({ ...prev, [prj.id]: e.target.value }))
                                  }
                                  placeholder="Project revision / feedback..."
                                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const note = (projRevisionNotes[prj.id] || '').trim();
                                    if (!note) return;
                                    try {
                                      await customerRequestProjectRevision(prj, note);
                                      setProjRevisionNotes((prev) => ({ ...prev, [prj.id]: '' }));
                                      setBanner({ type: 'ok', text: 'Project revision requested.' });
                                      await loadAll();
                                    } catch (err) {
                                      setBanner({
                                        type: 'err',
                                        text: err instanceof Error ? err.message : 'Unable to request revision.',
                                      });
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-500 text-xs font-semibold whitespace-nowrap"
                                >
                                  Revision
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await customerConfirmProjectComplete(prj.id);
                                    setBanner({ type: 'ok', text: 'Project marked as completed.' });
                                    await loadAll();
                                  } catch (err) {
                                    setBanner({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Unable to confirm completion.',
                                    });
                                  }
                                }}
                                className="w-full py-2 rounded-lg bg-[#16C784] text-white text-xs font-semibold"
                              >
                                Confirm Project Completion
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: SOCIAL STUDIO */}
              {tab === 'social' && (
                <div className="space-y-6">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-4 text-xs text-slate-600 dark:text-slate-300">
                    Social media deliverables (post designs, captions, content calendars, and performance reports) are prepared by NEXSCAN PRO for your review and approval.
                  </div>

                  <div className="grid lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={handleSubmitSocial}
                      className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4 h-fit"
                    >
                      <h2 className="text-base font-bold">Request Social Content</h2>
                      <select
                        value={socPlatform}
                        onChange={(e) => setSocPlatform(e.target.value as SocialRequest['platform'])}
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      >
                        <option>Instagram</option>
                        <option>LinkedIn</option>
                        <option>YouTube</option>
                        <option>X</option>
                        <option>Facebook</option>
                      </select>
                      <select
                        value={socType}
                        onChange={(e) => setSocType(e.target.value as SocialRequest['requestType'])}
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      >
                        <option>Post Design</option>
                        <option>Caption Writing</option>
                        <option>Content Calendar</option>
                        <option>Profile Optimization</option>
                        <option>Monthly Package</option>
                        <option>Performance Report</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={socTitle}
                        onChange={(e) => setSocTitle(e.target.value)}
                        placeholder="Campaign / post title"
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      />
                      <input
                        type="date"
                        value={socDate}
                        onChange={(e) => setSocDate(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      />
                      <textarea
                        required
                        rows={3}
                        value={socBrief}
                        onChange={(e) => setSocBrief(e.target.value)}
                        placeholder="Topic, key message, CTA, and target audience..."
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      />
                      <button
                        type="submit"
                        className="w-full py-2.5 rounded-xl bg-[#246BFE] text-white text-xs font-semibold"
                      >
                        Submit Content Request
                      </button>
                    </form>

                    <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      <h2 className="text-base font-bold">Content Calendar &amp; Approval Queue</h2>
                      {socialRequests.length === 0 ? (
                        <p className="text-xs text-slate-500">No social media requests yet.</p>
                      ) : (
                        <div className="space-y-4">
                          {socialRequests.map((item) => (
                            <div
                              key={item.id}
                              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold">
                                  {item.platform} · {item.requestType}
                                </span>
                                <span className="text-[#246BFE] dark:text-[#00D9FF] font-semibold">
                                  {item.status}
                                </span>
                              </div>
                              <p className="text-sm font-bold">{item.title}</p>
                              <p className="text-xs text-slate-500">{item.brief}</p>
                              {item.scheduledDate && (
                                <p className="text-xs font-mono text-slate-500">
                                  Target Date: {item.scheduledDate}
                                </p>
                              )}
                              {item.captionDraft && (
                                <p className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-[#080B12] border border-slate-200 dark:border-slate-800">
                                  Caption Draft: {item.captionDraft}
                                </p>
                              )}
                              {item.assetUrl && isSafeHttpUrl(item.assetUrl) && (
                                <a
                                  href={item.assetUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-block text-xs text-[#246BFE] dark:text-[#00D9FF] hover:underline"
                                >
                                  View Delivered Design / Report
                                </a>
                              )}
                              {item.status === 'Awaiting Approval' && (
                                <div className="flex gap-2 pt-2">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await customerApproveSocialItem(item.id, 'Approved');
                                        await loadAll();
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Unable to approve item.',
                                        });
                                      }
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-[#16C784] text-white text-xs font-semibold"
                                  >
                                    Approve Content
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await customerApproveSocialItem(item.id, 'Changes Requested');
                                        await loadAll();
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Unable to request changes.',
                                        });
                                      }
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-500 text-xs font-semibold"
                                  >
                                    Request Changes
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: NOTIFICATIONS */}
              {tab === 'notifications' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4 max-w-3xl">
                  <h2 className="text-lg font-bold">Notifications</h2>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-slate-500">You are all caught up.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {notifications.map((n) => (
                        <div key={n.id} className="py-3 flex items-start justify-between gap-4">
                          <div>
                            <p className={`text-sm font-semibold ${n.read ? 'text-slate-500' : ''}`}>
                              {n.title}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">{n.body}</p>
                          </div>
                          {!n.read && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await markNotificationRead(n.id);
                                  await loadAll();
                                } catch (err) {
                                  setBanner({
                                    type: 'err',
                                    text: err instanceof Error ? err.message : 'Unable to update notification.',
                                  });
                                }
                              }}
                              className="text-xs text-[#246BFE] dark:text-[#00D9FF] font-semibold shrink-0"
                            >
                              Mark Read
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: SUPPORT TICKETS & WHATSAPP CRM LOG */}
              {tab === 'support' && (
                <div className="grid lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold">Support Tickets</h2>
                      <button
                        type="button"
                        onClick={() => setShowTicketForm((v) => !v)}
                        className="px-3 py-1.5 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                      >
                        New Ticket
                      </button>
                    </div>

                    {showTicketForm && (
                      <form
                        onSubmit={handleCreateTicket}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5 space-y-3"
                      >
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={tktCategory}
                            onChange={(e) => setTktCategory(e.target.value)}
                            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                          >
                            <option>Order Support</option>
                            <option>Billing &amp; Payments</option>
                            <option>Membership Subscription</option>
                            <option>Technical Issue</option>
                          </select>
                          <select
                            value={tktPriority}
                            onChange={(e) => setTktPriority(e.target.value as SupportTicket['priority'])}
                            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                          >
                            <option>Low</option>
                            <option>Medium</option>
                            <option>High</option>
                            <option>Urgent</option>
                          </select>
                        </div>
                        <input
                          type="text"
                          required
                          value={tktSubject}
                          onChange={(e) => setTktSubject(e.target.value)}
                          placeholder="Ticket subject"
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                        <textarea
                          required
                          rows={3}
                          value={tktDesc}
                          onChange={(e) => setTktDesc(e.target.value)}
                          placeholder="Describe your question or issue..."
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                        <button
                          type="submit"
                          className="w-full py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                        >
                          Submit Ticket
                        </button>
                      </form>
                    )}

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] divide-y divide-slate-200 dark:divide-slate-800">
                      {tickets.length === 0 ? (
                        <p className="p-5 text-xs text-slate-500">No support tickets yet.</p>
                      ) : (
                        tickets.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSelectedTicket(t)}
                            className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                              selectedTicket?.id === t.id ? 'bg-[#246BFE]/10' : ''
                            }`}
                          >
                            <div className="flex justify-between text-xs text-slate-500">
                              <span className="font-mono">{t.ticketNumber}</span>
                              <span>{t.status}</span>
                            </div>
                            <p className="text-sm font-semibold mt-1 truncate">{t.subject}</p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {t.category} · Priority: {t.priority}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-7 space-y-4">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      {selectedTicket ? (
                        <>
                          <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-mono text-slate-500">
                                {selectedTicket.ticketNumber} · {selectedTicket.status}
                              </p>
                              <h3 className="text-base font-bold">{selectedTicket.subject}</h3>
                            </div>
                            {selectedTicket.status !== 'Closed' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await customerCloseTicket(selectedTicket.id);
                                    setSelectedTicket({ ...selectedTicket, status: 'Closed' });
                                    setBanner({ type: 'ok', text: 'Support ticket closed.' });
                                    await loadAll();
                                  } catch (err) {
                                    setBanner({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Unable to close ticket.',
                                    });
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                              >
                                Close Ticket
                              </button>
                            )}
                          </div>
                          <div className="space-y-3 max-h-72 overflow-y-auto">
                            {messages
                              .filter((m) => m.threadId === selectedTicket.id)
                              .map((m) => (
                                <div
                                  key={m.id}
                                  className={`p-3 rounded-xl text-xs ${
                                    m.senderRole === 'customer'
                                      ? 'bg-[#246BFE]/10 border border-[#246BFE]/25 ml-6'
                                      : 'bg-slate-100 dark:bg-[#080B12] border border-slate-200 dark:border-slate-800 mr-6'
                                  }`}
                                >
                                  <p className="font-semibold mb-1">
                                    {m.senderName} ({m.senderRole})
                                  </p>
                                  <p>{m.body}</p>
                                </div>
                              ))}
                          </div>
                          {selectedTicket.status !== 'Closed' && (
                            <form onSubmit={handleSendTicketReply} className="flex gap-2">
                              <input
                                type="text"
                                value={replyText}
                                onChange={(e) => setReplyText(e.target.value)}
                                placeholder="Write a reply..."
                                className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                              />
                              <button
                                type="submit"
                                className="px-4 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Send</span>
                              </button>
                            </form>
                          )}
                        </>
                      ) : (
                        <p className="text-xs text-slate-500 py-8 text-center">
                          Select a support ticket to view conversation history and reply.
                        </p>
                      )}
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-3">
                      <h3 className="text-sm font-bold flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-[#16C784]" />
                        <span>WhatsApp Communication History</span>
                      </h3>
                      {messages.filter((m) => m.channel === 'whatsapp').length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No WhatsApp messages logged yet. Opt-in consent is{' '}
                          {userProfile?.whatsappConsent ? 'enabled' : 'disabled'} in your profile.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {messages
                            .filter((m) => m.channel === 'whatsapp')
                            .map((m) => (
                              <div key={m.id} className="text-xs p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                                <div className="flex justify-between text-slate-500">
                                  <span>{m.templateName || 'Direct Update'}</span>
                                  <span>{m.deliveryStatus}</span>
                                </div>
                                <p className="mt-1">{m.body}</p>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: PROFILE & CHANGE PASSWORD */}
              {tab === 'profile' && (
                <div className="grid lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={handleSaveProfile}
                    className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-5"
                  >
                    <div className="flex items-center gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                      {profPhoto && isSafeHttpUrl(profPhoto) ? (
                        <img
                          src={profPhoto}
                          alt={profName}
                          className="w-16 h-16 rounded-2xl object-cover border border-[#246BFE]/40 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-2xl bg-[#246BFE]/20 border border-[#246BFE]/40 flex items-center justify-center text-lg font-bold text-[#246BFE] dark:text-[#00D9FF] shrink-0">
                          {initialsFrom(profName, firebaseUser?.email || undefined)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h2 className="text-lg font-bold truncate">{profName || 'Customer Profile'}</h2>
                        <p className="text-xs text-slate-500 truncate">{firebaseUser?.email}</p>
                        <p className="text-xs text-[#246BFE] dark:text-[#00D9FF] font-mono mt-0.5">
                          Account Created: {accountCreatedAt ? formatDateTime(accountCreatedAt) : 'Active'}
                        </p>
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-medium text-slate-500">Full Name</label>
                        <input
                          type="text"
                          required
                          value={profName}
                          onChange={(e) => setProfName(e.target.value)}
                          className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-500">
                          Email ({firebaseUser?.emailVerified ? 'Verified' : 'Unverified'})
                        </label>
                        <input
                          type="text"
                          disabled
                          value={firebaseUser?.email || ''}
                          className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#080B12]/60 text-slate-500"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-500">Phone / WhatsApp (+91...)</label>
                        <input
                          type="tel"
                          value={profPhone}
                          onChange={(e) => setProfPhone(e.target.value)}
                          className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-500">Company / Brand Name</label>
                        <input
                          type="text"
                          value={profCompany}
                          onChange={(e) => setProfCompany(e.target.value)}
                          className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-500">Profile Photo URL</label>
                        <input
                          type="url"
                          value={profPhoto}
                          onChange={(e) => setProfPhoto(e.target.value)}
                          className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-500">Website URL</label>
                        <input
                          type="url"
                          value={profWeb}
                          onChange={(e) => setProfWeb(e.target.value)}
                          className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-500">Instagram Handle</label>
                        <input
                          type="text"
                          value={profIg}
                          onChange={(e) => setProfIg(e.target.value)}
                          placeholder="@brand"
                          className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-500">LinkedIn / YouTube</label>
                        <input
                          type="text"
                          value={profLi}
                          onChange={(e) => setProfLi(e.target.value)}
                          placeholder="https://linkedin.com/in/..."
                          className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                        />
                      </div>
                    </div>
                    <label className="flex items-center gap-2.5 text-xs pt-1">
                      <input
                        type="checkbox"
                        checked={profWhatsapp}
                        onChange={(e) => setProfWhatsapp(e.target.checked)}
                        className="rounded"
                      />
                      <span>I consent to receive service updates and expiry reminders via WhatsApp Business API.</span>
                    </label>
                    <button
                      type="submit"
                      className="px-5 py-2.5 rounded-xl bg-[#246BFE] hover:bg-blue-500 text-white text-xs font-semibold"
                    >
                      Save Profile
                    </button>
                  </form>

                  {/* Change Password + Session Controls */}
                  <div className="lg:col-span-5 space-y-6">
                    <form
                      onSubmit={handleChangePassword}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4"
                    >
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-[#00D9FF]" />
                        <h3 className="text-base font-bold">Change Password</h3>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Update your password for email sign-in. Google Sign-In users manage passwords in Google Account security.
                      </p>
                      <input
                        type="password"
                        required
                        value={currentPwd}
                        onChange={(e) => setCurrentPwd(e.target.value)}
                        placeholder="Current password"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={newPwd}
                        onChange={(e) => setNewPwd(e.target.value)}
                        placeholder="New password (min 6 characters)"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={confirmPwd}
                        onChange={(e) => setConfirmPwd(e.target.value)}
                        placeholder="Confirm new password"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      />
                      <button
                        type="submit"
                        disabled={pwdBusy}
                        className="w-full py-2.5 rounded-xl bg-[#246BFE] hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-semibold"
                      >
                        {pwdBusy ? 'Updating Password...' : 'Update Password'}
                      </button>
                    </form>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-3">
                      <h3 className="text-sm font-bold">Session Security</h3>
                      <p className="text-xs text-slate-500">
                        Signing out clears your Firebase auth session immediately on this device.
                      </p>
                      <button
                        type="button"
                        onClick={logout}
                        className="w-full py-2.5 rounded-xl border border-[#EF4444]/40 text-[#EF4444] hover:bg-[#EF4444]/10 text-xs font-semibold inline-flex items-center justify-center gap-2"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Logout from {settings.siteName || 'NEXSCAN PRO'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (5 quick actions) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#101827]/95 backdrop-blur-md grid grid-cols-5 items-center">
        {(
          [
            ['overview', 'Home', Home],
            ['services', 'Services', ShoppingBag],
            ['requests', 'Requests', ClipboardList],
            ['payments', 'Payments', CreditCard],
            ['profile', 'Profile', UserIcon],
          ] as [CustomerTab, string, React.ComponentType<{ className?: string }>][]
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setSelectedOrder(null);
              setTab(id);
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              tab === id ? 'text-[#246BFE] dark:text-[#00D9FF]' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Icon className="w-5 h-5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Receipt Modal */}
      {receiptTxn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <BrandMark settings={settings} compact />
              <span className="text-xs font-mono text-[#16C784] font-semibold">VERIFIED RECEIPT</span>
            </div>
            <h3 className="text-lg font-bold">Payment Receipt</h3>
            <div className="space-y-2 text-xs font-mono border-y border-slate-200 dark:border-slate-800 py-4">
              <p>Receipt #: {receiptTxn.receiptNumber}</p>
              <p>Transaction ID: {receiptTxn.id}</p>
              <p>Customer: {receiptTxn.userName || receiptTxn.userEmail}</p>
              <p>Purpose: {receiptTxn.purpose}</p>
              <p>Gateway: {receiptTxn.gateway}</p>
              <p>Status: {receiptTxn.status}</p>
              <p>Amount: {formatInr(receiptTxn.amountInr)}</p>
              {receiptTxn.razorpayPaymentId && <p>Gateway Ref: {receiptTxn.razorpayPaymentId}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setReceiptTxn(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Refund Request Modal */}
      {refundTxn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
            <h3 className="text-lg font-bold">Request Refund</h3>
            <p className="text-xs text-slate-500">
              Receipt {refundTxn.receiptNumber} · {formatInr(refundTxn.amountInr)}
            </p>
            <textarea
              rows={3}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Explain why you are requesting a refund..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTxn(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!refundReason.trim()) return;
                  try {
                    await submitRefundRequest({
                      userId: uid,
                      userEmail: firebaseUser?.email || '',
                      transaction: refundTxn,
                      reason: refundReason,
                    });
                    setRefundTxn(null);
                    setRefundReason('');
                    setBanner({ type: 'ok', text: 'Refund request submitted for admin review.' });
                    await loadAll();
                  } catch (err) {
                    setBanner({
                      type: 'err',
                      text: err instanceof Error ? err.message : 'Unable to submit refund request.',
                    });
                  }
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] text-white"
              >
                Submit Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Razorpay Checkout Modal */}
      {checkoutState && (
        <RazorpayCheckoutModal
          payload={checkoutState.payload}
          settings={settings}
          onClose={() => setCheckoutState(null)}
          onSuccess={checkoutState.onComplete}
        />
      )}
    </div>
  );
}
