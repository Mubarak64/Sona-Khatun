import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Copy,
  CreditCard,
  Database,
  Download,
  Eye,
  FolderKanban,
  HelpCircle,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { BrandMark } from './BrandMark';
import {
  adminCreatePostgresBackup,
  adminDownloadPostgresBackup,
  adminDownloadProjectZip,
  adminFetchPostgresStats,
  adminRestorePostgresBackup,
  adminSyncAllToPostgres,
  dispatchNotification,
  getAdminSecurityStatus,
  getIntegrationStatus,
  sendEmailNotification,
  sendWhatsAppMessage,
  setAdminPaymentMode,
  setupAdminPin,
  verifyAdminPin,
} from '../lib/api';
import { formatDateTime, formatInr, makeId } from '../lib/firebase';
import {
  adminActivateOrExtendMembership,
  adminDeletePlan,
  adminDeleteService,
  adminFetchAdmins,
  adminFetchAllNotifications,
  adminFetchAuditLogs,
  adminFetchCoupons,
  adminFetchFilesForContext,
  adminFetchFullExportSnapshot,
  adminFetchMemberships,
  adminFetchMessages,
  adminFetchNotificationLogs,
  adminFetchOrders,
  adminFetchProjects,
  adminFetchRefunds,
  adminFetchSocialRequests,
  adminFetchStaff,
  adminFetchTickets,
  adminFetchTransactions,
  adminFetchUsers,
  adminProcessRefund,
  adminSaveCategory,
  adminSaveCoupon,
  adminSavePlan,
  adminSaveService,
  adminSaveStaff,
  adminUpdateOrder,
  adminUpdateProject,
  adminUpdateSocialRequest,
  adminUpdateTicket,
  adminUpdateUserStatus,
  adminVerifyManualTransaction,
  createNotification,
  initializeDefaultCatalog,
  logAudit,
  logNotificationDispatch,
  saveSiteSettings,
  sendThreadMessage,
} from '../lib/store';
import {
  STAFF_ROLE_PERMISSIONS,
  type AdminMember,
  type AuditLog,
  type BillingCycle,
  type Coupon,
  type FileAsset,
  type IntegrationStatus,
  type Membership,
  type MembershipPlan,
  type Message,
  type Notification as AppNotification,
  type NotificationLog,
  type OrderStatus,
  type PostgresStats,
  type ProjectMilestone,
  type ProjectStatus,
  type RefundRequest,
  type ServiceCategory,
  type ServiceItem,
  type ServiceOrder,
  type SiteSettings,
  type SocialRequest,
  type StaffMember,
  type StaffRole,
  type SupportPriority,
  type SupportTicket,
  type TicketStatus,
  type Transaction,
  type UserProfile,
  type WebAppProject,
} from '../types/domain';

function toJsDate(val: unknown): Date {
  if (!val) return new Date(0);
  if (val instanceof Date) return val;
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? new Date(0) : d;
  }
  if (typeof val === 'object' && val !== null) {
    const rec = val as { toDate?: () => Date; seconds?: number };
    if (typeof rec.toDate === 'function') return rec.toDate();
    if (typeof rec.seconds === 'number') return new Date(rec.seconds * 1000);
  }
  return new Date(0);
}

function isSafeHttpUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getInitials(name?: string, email?: string): string {
  const src = (name || email || 'NX').trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export type AdminModule =
  | 'overview'
  | 'customers'
  | 'services'
  | 'plans'
  | 'memberships'
  | 'requests'
  | 'orders'
  | 'payments'
  | 'transactions'
  | 'whatsapp'
  | 'email_logs'
  | 'support'
  | 'reports'
  | 'website_settings'
  | 'branding_settings'
  | 'profile'
  | 'projects'
  | 'social'
  | 'categories'
  | 'coupons'
  | 'team'
  | 'notifications'
  | 'backups'
  | 'audit_logs';

type RequestFilterTab =
  | 'all'
  | 'pending_payment'
  | 'paid'
  | 'new'
  | 'in_progress'
  | 'waiting_customer'
  | 'completed'
  | 'cancelled'
  | 'refunded';

function PaginationBar({
  total,
  page,
  pageSize,
  onPageChange,
}: {
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (p: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-400">
      <span>
        Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
        >
          Prev
        </button>
        <span className="px-2 font-mono">
          {page}/{totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}

const REQUEST_FILTER_TABS: { id: RequestFilterTab; label: string }[] = [
  { id: 'all', label: 'All Requests' },
  { id: 'pending_payment', label: 'Pending Payment' },
  { id: 'paid', label: 'Paid Requests' },
  { id: 'new', label: 'New Requests' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'waiting_customer', label: 'Waiting for Customer' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'refunded', label: 'Refunded' },
];

export function AdminDashboard({
  settings,
  plans,
  categories,
  services,
  theme,
  toggleTheme,
  onReloadCatalog,
  onGoCustomer,
  onGoPublic,
}: {
  settings: SiteSettings;
  plans: MembershipPlan[];
  categories: ServiceCategory[];
  services: ServiceItem[];
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  onReloadCatalog: () => Promise<void>;
  onGoCustomer: () => void;
  onGoPublic: () => void;
}) {
  const {
    firebaseUser,
    userProfile,
    isAdmin,
    roleLabel,
    permissions,
    changeUserPassword,
    logout,
  } = useAuth();
  const actorUid = firebaseUser?.uid || '';
  const actorEmail = firebaseUser?.email || '';

  const [mod, setMod] = useState<AdminModule>('overview');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Admin datasets
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [projects, setProjects] = useState<WebAppProject[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [refunds, setRefunds] = useState<RefundRequest[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [adminList, setAdminList] = useState<AdminMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [socialList, setSocialList] = useState<SocialRequest[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [notificationLogs, setNotificationLogs] = useState<NotificationLog[]>([]);
  const [allNotifications, setAllNotifications] = useState<AppNotification[]>([]);
  const [intStatus, setIntStatus] = useState<IntegrationStatus | null>(null);
  const [secStatus, setSecStatus] = useState<{ pinConfigured: boolean; envOverride: boolean } | null>(null);
  const [pgStats, setPgStats] = useState<PostgresStats | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);

  // Filters, Pagination & Selections
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerStatusFilter, setCustomerStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [customerPage, setCustomerPage] = useState(1);
  const [inspectCustomer, setInspectCustomer] = useState<UserProfile | null>(null);

  const [serviceSearch, setServiceSearch] = useState('');
  const [serviceCatFilter, setServiceCatFilter] = useState('all');
  const [confirmDeleteServiceId, setConfirmDeleteServiceId] = useState<string | null>(null);
  const [confirmDeletePlanId, setConfirmDeletePlanId] = useState<string | null>(null);

  const [memFilter, setMemFilter] = useState<'all' | 'active' | 'expired' | 'pending' | 'cancelled'>('all');
  const [memPage, setMemPage] = useState(1);

  const [requestTab, setRequestTab] = useState<RequestFilterTab>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [requestPage, setRequestPage] = useState(1);
  const [ordersOnlySearch, setOrdersOnlySearch] = useState('');

  const [paymentSearch, setPaymentSearch] = useState('');
  const [txnSearch, setTxnSearch] = useState('');
  const [txnStatusFilter, setTxnStatusFilter] = useState<string>('all');
  const [txnPage, setTxnPage] = useState(1);

  const [waSearch, setWaSearch] = useState('');
  const [emailSearch, setEmailSearch] = useState('');
  const [auditPage, setAuditPage] = useState(1);

  const [activeOrderFiles, setActiveOrderFiles] = useState<FileAsset[]>([]);
  const [activeProjectFiles, setActiveProjectFiles] = useState<FileAsset[]>([]);
  const [refundNotesMap, setRefundNotesMap] = useState<Record<string, string>>({});

  // Reports date filter
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');

  // Plan editor state (time-based ONLY, zero credits)
  const [editPlan, setEditPlan] = useState<MembershipPlan | null>(null);
  const [planBenefitsText, setPlanBenefitsText] = useState('');

  // Service editor state
  const [editService, setEditService] = useState<ServiceItem | null>(null);

  // Category editor state
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // Service Request / Order fulfillment state
  const [activeOrder, setActiveOrder] = useState<ServiceOrder | null>(null);
  const [ordStatus, setOrdStatus] = useState<OrderStatus>('In Progress');
  const [ordPaymentStatus, setOrdPaymentStatus] = useState<'pending' | 'paid' | 'failed' | 'refunded'>('paid');
  const [ordQuote, setOrdQuote] = useState('');
  const [ordStaffName, setOrdStaffName] = useState('');
  const [ordDelivNotes, setOrdDelivNotes] = useState('');
  const [ordDelivUrl, setOrdDelivUrl] = useState('');
  const [ordInternalNotes, setOrdInternalNotes] = useState('');

  // Project management state
  const [activeProject, setActiveProject] = useState<WebAppProject | null>(null);
  const [prjStatus, setPrjStatus] = useState<ProjectStatus>('Quotation Sent');
  const [prjQuote, setPrjQuote] = useState('');
  const [prjDeadline, setPrjDeadline] = useState('');
  const [prjStaff, setPrjStaff] = useState('');
  const [prjMilestoneTitle, setPrjMilestoneTitle] = useState('');
  const [prjMilestonesEdit, setPrjMilestonesEdit] = useState<ProjectMilestone[]>([]);
  const [prjFinalUrl, setPrjFinalUrl] = useState('');

  // Manual membership activation / extension
  const [memUserUid, setMemUserUid] = useState('');
  const [memPlanId, setMemPlanId] = useState(plans[0]?.id || 'monthly');
  const [memDays, setMemDays] = useState('30');
  const [memActionType, setMemActionType] = useState<'admin_activation' | 'admin_extension'>('admin_activation');

  // WhatsApp & Email CRM
  const [waUserUid, setWaUserUid] = useState('');
  const [waTemplate, setWaTemplate] = useState('order_update');
  const [waBody, setWaBody] = useState('');
  const [emailUserUid, setEmailUserUid] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  // Support Ticket 3-pane CRM
  const [ticketFilter, setTicketFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [activeTicket, setActiveTicket] = useState<SupportTicket | null>(null);
  const [ticketReply, setTicketReply] = useState('');
  const [ticketStatusEdit, setTicketStatusEdit] = useState<TicketStatus>('In Progress');

  // Coupon form
  const [cpnCode, setCpnCode] = useState('');
  const [cpnType, setCpnType] = useState<'percent' | 'fixed'>('percent');
  const [cpnValue, setCpnValue] = useState('10');
  const [cpnMin, setCpnMin] = useState('199');
  const [cpnMaxUses, setCpnMaxUses] = useState('100');

  // Team staff form
  const [stfUid, setStfUid] = useState('');
  const [stfEmail, setStfEmail] = useState('');
  const [stfName, setStfName] = useState('');
  const [stfRole, setStfRole] = useState<StaffRole>('Service Staff');

  // Notification broadcast
  const [ntfUid, setNtfUid] = useState('');
  const [ntfTitle, setNtfTitle] = useState('');
  const [ntfBody, setNtfBody] = useState('');

  // Site & Branding settings editor
  const [siteForm, setSiteForm] = useState<SiteSettings>(settings);

  // Admin Profile & Password Change + Security PIN
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinVerified, setPinVerified] = useState(false);

  // Social delivery editor
  const [socEditId, setSocEditId] = useState('');
  const [socCaption, setSocCaption] = useState('');
  const [socAssetUrl, setSocAssetUrl] = useState('');
  const [socStatusEdit, setSocStatusEdit] = useState<SocialRequest['status']>('Awaiting Approval');

  useEffect(() => {
    setSiteForm(settings);
  }, [settings]);

  useEffect(() => {
    if (!activeOrder) {
      setActiveOrderFiles([]);
      return;
    }
    const keys = [activeOrder.id, activeOrder.requestNonce].filter(Boolean) as string[];
    Promise.all(keys.map((k) => adminFetchFilesForContext(k)))
      .then((groups) => {
        const merged = Array.from(new Map(groups.flat().map((f) => [f.id, f])).values());
        setActiveOrderFiles(merged);
      })
      .catch(() => setActiveOrderFiles([]));
  }, [activeOrder]);

  useEffect(() => {
    if (!activeProject) {
      setActiveProjectFiles([]);
      return;
    }
    adminFetchFilesForContext(activeProject.id)
      .then(setActiveProjectFiles)
      .catch(() => setActiveProjectFiles([]));
  }, [activeProject]);

  const canAccess = useCallback(
    (permKey: string) => isAdmin || permissions.includes(permKey),
    [isAdmin, permissions]
  );

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [
        u,
        m,
        o,
        p,
        tx,
        rf,
        tkt,
        cpn,
        stf,
        adm,
        aud,
        soc,
        msg,
        nLogs,
        allNtfs,
        intSt,
        secSt,
        pgSt,
      ] = await Promise.all([
        adminFetchUsers().catch(() => []),
        adminFetchMemberships().catch(() => []),
        adminFetchOrders().catch(() => []),
        adminFetchProjects().catch(() => []),
        adminFetchTransactions().catch(() => []),
        adminFetchRefunds().catch(() => []),
        adminFetchTickets().catch(() => []),
        adminFetchCoupons().catch(() => []),
        adminFetchStaff().catch(() => []),
        isAdmin ? adminFetchAdmins().catch(() => []) : Promise.resolve([]),
        isAdmin ? adminFetchAuditLogs().catch(() => []) : Promise.resolve([]),
        adminFetchSocialRequests().catch(() => []),
        adminFetchMessages().catch(() => []),
        adminFetchNotificationLogs().catch(() => []),
        adminFetchAllNotifications().catch(() => []),
        getIntegrationStatus().catch(() => null),
        isAdmin ? getAdminSecurityStatus().catch(() => null) : Promise.resolve(null),
        isAdmin ? adminFetchPostgresStats().catch(() => null) : Promise.resolve(null),
      ]);
      setUsers(u);
      setMemberships(m);
      setOrders(o.sort((a, b) => toJsDate(b.createdAt).getTime() - toJsDate(a.createdAt).getTime()));
      setProjects(p);
      setTransactions(tx.sort((a, b) => toJsDate(b.createdAt).getTime() - toJsDate(a.createdAt).getTime()));
      setRefunds(rf);
      setTickets(tkt);
      setCoupons(cpn);
      setStaffList(stf);
      setAdminList(adm);
      setAuditLogs(aud.sort((a, b) => toJsDate(b.createdAt).getTime() - toJsDate(a.createdAt).getTime()));
      setSocialList(soc);
      setMessages(msg);
      setNotificationLogs(nLogs.sort((a, b) => toJsDate(b.createdAt).getTime() - toJsDate(a.createdAt).getTime()));
      setAllNotifications(allNtfs.sort((a, b) => toJsDate(b.createdAt).getTime() - toJsDate(a.createdAt).getTime()));
      setIntStatus(intSt);
      setSecStatus(secSt);
      setPgStats(pgSt);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load admin workspace.',
      });
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // --- Computed 10 PRD KPIs ---
  const activeMembers = memberships.filter((m) => m.status === 'active').length;
  const expiredMembers = memberships.filter((m) => m.status === 'expired').length;
  const verifiedTxns = useMemo(() => transactions.filter((t) => t.status === 'verified'), [transactions]);
  const totalRevenue = useMemo(
    () => verifiedTxns.reduce((acc, t) => acc + (t.amountInr || 0), 0),
    [verifiedTxns]
  );
  const serviceRevenue = useMemo(
    () =>
      verifiedTxns
        .filter((t) => t.purpose === 'order' || t.purpose === 'project')
        .reduce((acc, t) => acc + (t.amountInr || 0), 0),
    [verifiedTxns]
  );
  const membershipRevenue = useMemo(
    () =>
      verifiedTxns
        .filter((t) => t.purpose === 'membership')
        .reduce((acc, t) => acc + (t.amountInr || 0), 0),
    [verifiedTxns]
  );
  const pendingRequestsCount = orders.filter(
    (o) => !['Completed', 'Cancelled', 'Refunded'].includes(o.status)
  ).length;
  const completedRequestsCount = orders.filter((o) => o.status === 'Completed').length;
  const failedPaymentsCount = transactions.filter((t) => t.status === 'failed').length;
  const recentActivitiesCount = auditLogs.length + orders.length;

  const monthlyRevenueData = useMemo(() => {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const map = new Map<string, { month: string; revenue: number; requests: number }>();
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      map.set(key, {
        month: `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`,
        revenue: 0,
        requests: 0,
      });
    }
    verifiedTxns.forEach((t) => {
      const d = toJsDate(t.createdAt);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const cur = map.get(key);
      if (cur) cur.revenue += t.amountInr || 0;
    });
    orders.forEach((o) => {
      const d = toJsDate(o.createdAt);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const cur = map.get(key);
      if (cur) cur.requests += 1;
    });
    return Array.from(map.values());
  }, [verifiedTxns, orders]);

  const revenueSplitData = useMemo(
    () => [
      { name: 'Digital Services', value: serviceRevenue || 0, color: '#246BFE' },
      { name: 'Memberships', value: membershipRevenue || 0, color: '#00D9FF' },
    ],
    [serviceRevenue, membershipRevenue]
  );

  // Reports filtered by date range
  const filteredReportOrders = useMemo(() => {
    const fromMs = reportFrom ? new Date(reportFrom).getTime() : 0;
    const toMs = reportTo ? new Date(`${reportTo}T23:59:59`).getTime() : Infinity;
    return orders.filter((o) => {
      const ms = toJsDate(o.createdAt).getTime();
      return ms >= fromMs && ms <= toMs;
    });
  }, [orders, reportFrom, reportTo]);

  const filteredReportTxns = useMemo(() => {
    const fromMs = reportFrom ? new Date(reportFrom).getTime() : 0;
    const toMs = reportTo ? new Date(`${reportTo}T23:59:59`).getTime() : Infinity;
    return transactions.filter((t) => {
      const ms = toJsDate(t.createdAt).getTime();
      return ms >= fromMs && ms <= toMs;
    });
  }, [transactions, reportFrom, reportTo]);

  const exportOrdersCsv = () => {
    const header = 'RequestID,CustomerName,CustomerEmail,CustomerPhone,Service,Status,PaymentStatus,AmountINR,RequestDate\n';
    const rows = filteredReportOrders
      .map(
        (o) =>
          `"${o.orderNumber}","${o.userName || ''}","${o.userEmail || ''}","${o.customerPhone || ''}","${o.serviceName}","${o.status}","${o.paymentStatus || 'pending'}",${o.amountPaidInr || o.quotationInr || 0},"${formatDateTime(o.createdAt)}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexscan-pro-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Filtered datasets
  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return users.filter((u) => {
      const statusOk = customerStatusFilter === 'all' || u.status === customerStatusFilter;
      const searchOk =
        !q ||
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q);
      return statusOk && searchOk;
    });
  }, [users, customerSearch, customerStatusFilter]);

  const filteredRequests = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      const searchOk =
        !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.serviceName.toLowerCase().includes(q) ||
        (o.userEmail || '').toLowerCase().includes(q) ||
        (o.userName || '').toLowerCase().includes(q) ||
        (o.customerPhone || '').toLowerCase().includes(q);
      if (!searchOk) return false;
      const pStat = o.paymentStatus || (o.amountPaidInr ? 'paid' : 'pending');
      switch (requestTab) {
        case 'pending_payment':
          return pStat === 'pending' || o.status === 'Awaiting Payment';
        case 'paid':
          return pStat === 'paid';
        case 'new':
          return ['Confirmed', 'Submitted', 'Under Review', 'Quotation Sent'].includes(o.status);
        case 'in_progress':
          return ['Assigned', 'In Progress', 'Revision Requested'].includes(o.status);
        case 'waiting_customer':
          return o.status === 'Waiting for Customer';
        case 'completed':
          return o.status === 'Completed';
        case 'cancelled':
          return o.status === 'Cancelled';
        case 'refunded':
          return o.status === 'Refunded' || pStat === 'refunded';
        default:
          return true;
      }
    });
  }, [orders, orderSearch, requestTab]);

  const filteredTransactions = useMemo(() => {
    const q = txnSearch.trim().toLowerCase();
    return transactions.filter((t) => {
      const stOk = txnStatusFilter === 'all' || t.status === txnStatusFilter;
      const qOk =
        !q ||
        t.receiptNumber.toLowerCase().includes(q) ||
        (t.userEmail || '').toLowerCase().includes(q) ||
        (t.userName || '').toLowerCase().includes(q) ||
        (t.razorpayPaymentId || '').toLowerCase().includes(q);
      return stOk && qOk;
    });
  }, [transactions, txnSearch, txnStatusFilter]);

  const whatsappLogs = useMemo(() => {
    const q = waSearch.trim().toLowerCase();
    return notificationLogs.filter(
      (l) =>
        l.channel === 'whatsapp' &&
        (!q || l.recipient.toLowerCase().includes(q) || l.body.toLowerCase().includes(q) || (l.recipientName || '').toLowerCase().includes(q))
    );
  }, [notificationLogs, waSearch]);

  const emailLogs = useMemo(() => {
    const q = emailSearch.trim().toLowerCase();
    return notificationLogs.filter(
      (l) =>
        l.channel === 'email' &&
        (!q || l.recipient.toLowerCase().includes(q) || (l.subject || '').toLowerCase().includes(q) || (l.recipientName || '').toLowerCase().includes(q))
    );
  }, [notificationLogs, emailSearch]);

  const primaryModules: { id: AdminModule; label: string; perm: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'overview', label: 'Dashboard', perm: 'orders', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'customers', label: 'Customers', perm: 'customers', icon: <Users className="w-4 h-4" />, badge: users.length },
    { id: 'services', label: 'Services', perm: 'services', icon: <ShoppingBag className="w-4 h-4" />, badge: services.length },
    { id: 'plans', label: 'Membership Plans', perm: 'plans', icon: <Layers className="w-4 h-4" /> },
    { id: 'memberships', label: 'Membership Subscribers', perm: 'memberships', icon: <Sparkles className="w-4 h-4" />, badge: activeMembers },
    { id: 'requests', label: 'Service Requests', perm: 'orders', icon: <ClipboardList className="w-4 h-4" />, badge: pendingRequestsCount },
    { id: 'orders', label: 'Orders', perm: 'orders', icon: <CheckCircle2 className="w-4 h-4" /> },
    { id: 'payments', label: 'Payments', perm: 'payments', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'transactions', label: 'Transactions', perm: 'payments', icon: <Activity className="w-4 h-4" /> },
    { id: 'whatsapp', label: 'WhatsApp Notifications', perm: 'whatsapp', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'email_logs', label: 'Email Notifications', perm: 'email', icon: <Mail className="w-4 h-4" /> },
    {
      id: 'support',
      label: 'Support Tickets',
      perm: 'support',
      icon: <HelpCircle className="w-4 h-4" />,
      badge: tickets.filter((t) => !['Resolved', 'Closed'].includes(t.status)).length,
    },
    { id: 'reports', label: 'Reports', perm: 'reports', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'website_settings', label: 'Website Settings', perm: 'settings', icon: <SettingsIcon className="w-4 h-4" /> },
    { id: 'branding_settings', label: 'Branding Settings', perm: 'settings', icon: <Palette className="w-4 h-4" /> },
    { id: 'profile', label: 'Admin Profile', perm: 'orders', icon: <UserCircle2 className="w-4 h-4" /> },
  ];

  const operationsModules: { id: AdminModule; label: string; perm: string; icon: React.ReactNode }[] = [
    { id: 'projects', label: 'Web & App Projects', perm: 'projects', icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'social', label: 'Social Studio', perm: 'orders', icon: <Calendar className="w-4 h-4" /> },
    { id: 'categories', label: 'Categories', perm: 'categories', icon: <Layers className="w-4 h-4" /> },
    { id: 'coupons', label: 'Coupons', perm: 'coupons', icon: <Tag className="w-4 h-4" /> },
    { id: 'team', label: 'Team & Roles', perm: 'team', icon: <UserCheck className="w-4 h-4" /> },
    { id: 'notifications', label: 'In-App Broadcast', perm: 'notifications', icon: <Bell className="w-4 h-4" /> },
    { id: 'backups', label: 'Backups & ZIP', perm: 'settings', icon: <Database className="w-4 h-4" /> },
    { id: 'audit_logs', label: 'Audit Logs', perm: 'audit_logs', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  const visiblePrimary = primaryModules.filter((m) => m.id === 'overview' || m.id === 'profile' || canAccess(m.perm));
  const visibleOps = operationsModules.filter((m) => canAccess(m.perm));
  const allVisible = [...visiblePrimary, ...visibleOps];

  const openOrderInspector = (o: ServiceOrder) => {
    setActiveOrder(o);
    setOrdStatus(o.status);
    setOrdPaymentStatus(o.paymentStatus || (o.amountPaidInr ? 'paid' : 'pending'));
    setOrdQuote(String(o.quotationInr || 0));
    setOrdStaffName(o.assignedStaffName || '');
    setOrdDelivNotes(o.deliverableNotes || '');
    setOrdDelivUrl((o.deliverableUrls || [])[0] || '');
    setOrdInternalNotes(o.internalNotes || '');
  };

  const handlePaymentModeSwitch = async (nextMode: 'test' | 'live') => {
    try {
      const updatedSettings: SiteSettings = { ...siteForm, paymentMode: nextMode };
      setSiteForm(updatedSettings);
      await saveSiteSettings(updatedSettings);
      const serverRes = await setAdminPaymentMode(nextMode);
      await logAudit({
        actorUid,
        actorEmail,
        actorRole: roleLabel,
        action: 'SWITCH_PAYMENT_MODE',
        targetCollection: 'settings',
        targetId: 'site',
        summary: `Switched Razorpay gateway mode preference to ${nextMode.toUpperCase()}`,
      });
      await onReloadCatalog();
      await loadWorkspace();
      setBanner({
        type: serverRes.error ? 'err' : 'ok',
        text: serverRes.error
          ? serverRes.error
          : `Razorpay payment mode set to ${nextMode.toUpperCase()} (${serverRes.configured ? 'Credentials active' : 'Configure keys in server env'}).`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to switch payment mode.',
      });
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-[#080B12] dark:text-white font-['DM_Sans']">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-68 lg:flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#101827] shrink-0">
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80">
          <BrandMark settings={settings} compact subtitle={`${roleLabel} CRM`} />
        </div>

        <nav className="flex-1 p-3 space-y-4 overflow-y-auto">
          <div className="space-y-0.5">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Platform CRM
            </p>
            {visiblePrimary.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMod(m.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  mod === m.id
                    ? 'bg-[#246BFE] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {m.icon}
                  <span className="truncate">{m.label}</span>
                </span>
                {typeof m.badge === 'number' && m.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                      mod === m.id ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {m.badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {visibleOps.length > 0 && (
            <div className="space-y-0.5">
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Operations &amp; Security
              </p>
              {visibleOps.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMod(m.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    mod === m.id
                      ? 'bg-[#246BFE] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  {m.icon}
                  <span className="truncate">{m.label}</span>
                </button>
              ))}
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800/80 space-y-1.5">
          <button
            type="button"
            onClick={onGoCustomer}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Customer Portal</span>
          </button>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[#EF4444] hover:bg-[#EF4444]/10"
          >
            <LogOut className="w-4 h-4" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 min-h-16 py-2 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-[#080B12]/95 backdrop-blur-md flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <select
              value={mod}
              onChange={(e) => setMod(e.target.value as AdminModule)}
              aria-label="Select CRM module"
              className="lg:hidden px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101827] max-w-[175px]"
            >
              {allVisible.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <div className="hidden lg:block">
              <h1 className="text-sm font-bold font-['Plus_Jakarta_Sans']">
                {allVisible.find((m) => m.id === mod)?.label || 'Dashboard'}
              </h1>
              <p className="text-[11px] text-slate-400">
                NEXSCAN PRO Super Admin CRM · {actorEmail}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`hidden sm:inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                intStatus?.razorpay.mode === 'live' && !intStatus.razorpay.liveKeyBlocked
                  ? 'border-[#16C784]/40 bg-[#16C784]/10 text-[#16C784]'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-400'
              }`}
            >
              {intStatus?.razorpay.mode === 'live' && !intStatus.razorpay.liveKeyBlocked
                ? 'Razorpay LIVE'
                : 'TEST MODE ONLY'}
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await initializeDefaultCatalog(actorUid, actorEmail);
                    await onReloadCatalog();
                    await loadWorkspace();
                    setBanner({
                      type: 'ok',
                      text: 'Default plans, 14 services, categories, settings & Super Admin record initialized.',
                    });
                  } catch (err) {
                    setBanner({
                      type: 'err',
                      text: err instanceof Error ? err.message : 'Failed to initialize catalog.',
                    });
                  }
                }}
                className="hidden md:inline-flex px-2.5 py-1.5 rounded-lg border border-[#246BFE]/40 text-[#00D9FF] text-xs font-semibold hover:bg-[#246BFE]/10"
              >
                Init Catalog
              </button>
            )}
            <button
              type="button"
              onClick={loadWorkspace}
              aria-label="Refresh workspace"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-800/40"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-800/40"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onGoPublic}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-semibold"
            >
              Site
            </button>
            <button
              type="button"
              onClick={logout}
              className="lg:hidden px-2.5 py-1.5 rounded-lg border border-[#EF4444]/40 text-[#EF4444] text-xs font-semibold inline-flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {banner && (
            <div
              className={`rounded-xl border p-3.5 text-xs flex items-center justify-between gap-3 ${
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
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {/* 1. OVERVIEW DASHBOARD (10 KPIs + Analytics Charts + Recent Activities) */}
              {mod === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {[
                      { label: 'Total Customers', value: users.length, tone: 'text-white' },
                      { label: 'Active Members', value: activeMembers, tone: 'text-[#16C784]' },
                      { label: 'Expired Memberships', value: expiredMembers, tone: 'text-amber-400' },
                      { label: 'Total Revenue', value: formatInr(totalRevenue), tone: 'text-[#16C784]' },
                      { label: 'Service Revenue', value: formatInr(serviceRevenue), tone: 'text-[#00D9FF]' },
                      { label: 'Membership Revenue', value: formatInr(membershipRevenue), tone: 'text-[#246BFE]' },
                      { label: 'Pending Requests', value: pendingRequestsCount, tone: 'text-amber-400' },
                      { label: 'Completed Requests', value: completedRequestsCount, tone: 'text-[#16C784]' },
                      { label: 'Failed Payments', value: failedPaymentsCount, tone: 'text-[#EF4444]' },
                      { label: 'Recent Activities', value: recentActivitiesCount, tone: 'text-slate-200' },
                    ].map((kpi) => (
                      <div
                        key={kpi.label}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-4"
                      >
                        <p className="text-[11px] font-semibold text-slate-400">{kpi.label}</p>
                        <p className={`text-xl font-extrabold font-['JetBrains_Mono'] tabular-nums mt-1.5 ${kpi.tone}`}>
                          {kpi.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="grid lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                            Revenue &amp; Request Growth (6 Months)
                          </h2>
                          <p className="text-xs text-slate-400">
                            Verified Razorpay &amp; approved manual receipts
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={exportOrdersCsv}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export CSV</span>
                        </button>
                      </div>
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={monthlyRevenueData}>
                            <defs>
                              <linearGradient id="nxpRevGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#246BFE" stopOpacity={0.35} />
                                <stop offset="95%" stopColor="#00D9FF" stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                            <XAxis dataKey="month" stroke="#94A3B8" fontSize={11} />
                            <YAxis stroke="#94A3B8" fontSize={11} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#101827',
                                borderColor: '#334155',
                                borderRadius: 10,
                                fontSize: 12,
                              }}
                            />
                            <Area
                              type="monotone"
                              dataKey="revenue"
                              stroke="#00D9FF"
                              strokeWidth={2.5}
                              fill="url(#nxpRevGrad)"
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      <h2 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                        Revenue Breakdown
                      </h2>
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={revenueSplitData}
                              dataKey="value"
                              nameKey="name"
                              innerRadius={45}
                              outerRadius={70}
                              paddingAngle={4}
                            >
                              {revenueSplitData.map((entry) => (
                                <Cell key={entry.name} fill={entry.color} />
                              ))}
                            </Pie>
                            <Tooltip
                              formatter={(val) => formatInr(Number(val ?? 0))}
                              contentStyle={{
                                backgroundColor: '#101827',
                                borderColor: '#334155',
                                borderRadius: 10,
                                fontSize: 12,
                              }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="space-y-2 text-xs">
                        {revenueSplitData.map((row) => (
                          <div key={row.name} className="flex items-center justify-between">
                            <span className="flex items-center gap-2 text-slate-300">
                              <span
                                className="w-2.5 h-2.5 rounded-sm"
                                style={{ backgroundColor: row.color }}
                              />
                              {row.name}
                            </span>
                            <span className="font-mono font-bold">{formatInr(row.value)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Latest Service Requests + Recent Activities */}
                  <div className="grid lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold font-['Plus_Jakarta_Sans']">
                          Latest Service Requests
                        </h3>
                        <button
                          type="button"
                          onClick={() => setMod('requests')}
                          className="text-xs font-semibold text-[#00D9FF]"
                        >
                          Manage All Requests
                        </button>
                      </div>
                      <div className="divide-y divide-slate-800/70 text-xs">
                        {orders.slice(0, 5).map((o) => (
                          <div key={o.id} className="py-3 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-semibold truncate">
                                {o.orderNumber} · {o.serviceName}
                              </p>
                              <p className="text-slate-400 truncate">
                                {o.userName || o.userEmail} · {o.customerPhone || 'No phone'}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="font-mono font-bold text-[#16C784]">
                                {formatInr(o.amountPaidInr || o.quotationInr || 0)}
                              </p>
                              <p className="text-[11px] text-[#00D9FF]">{o.status}</p>
                            </div>
                          </div>
                        ))}
                        {orders.length === 0 && (
                          <p className="py-4 text-slate-400">No service requests recorded yet.</p>
                        )}
                      </div>
                    </div>

                    <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4">
                      <h3 className="text-sm font-bold font-['Plus_Jakarta_Sans']">
                        Recent CRM Activities
                      </h3>
                      <div className="divide-y divide-slate-800/70 text-xs">
                        {auditLogs.slice(0, 6).map((log) => (
                          <div key={log.id} className="py-2.5 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-200 truncate">{log.action}</p>
                              <p className="text-slate-400 truncate">{log.summary}</p>
                            </div>
                            <span className="text-[10px] text-slate-500 shrink-0">
                              {formatDateTime(log.createdAt)}
                            </span>
                          </div>
                        ))}
                        {auditLogs.length === 0 && (
                          <p className="py-4 text-slate-400">System actions will appear here.</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 2. CUSTOMERS & 360 DETAIL MODAL */}
              {mod === 'customers' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      {(['all', 'active', 'suspended'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            setCustomerStatusFilter(st);
                            setCustomerPage(1);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                            customerStatusFilter === st
                              ? 'bg-[#246BFE] text-white'
                              : 'border border-slate-700 text-slate-300'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="search"
                        value={customerSearch}
                        onChange={(e) => {
                          setCustomerSearch(e.target.value);
                          setCustomerPage(1);
                        }}
                        placeholder="Search name, email or phone..."
                        className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#101827] w-64"
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-4">Customer</th>
                          <th className="py-2 pr-4">Phone</th>
                          <th className="py-2 pr-4">Membership</th>
                          <th className="py-2 pr-4">Joined</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {filteredCustomers
                          .slice((customerPage - 1) * 10, customerPage * 10)
                          .map((u) => {
                            const activeMem = memberships.find(
                              (m) => m.userId === u.uid && m.status === 'active'
                            );
                            return (
                              <tr key={u.uid}>
                                <td className="py-3 pr-4">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-full bg-[#246BFE]/20 border border-[#246BFE]/40 flex items-center justify-center text-[11px] font-bold text-[#00D9FF] shrink-0">
                                      {getInitials(u.displayName, u.email)}
                                    </div>
                                    <div>
                                      <p className="font-semibold">{u.displayName}</p>
                                      <p className="text-slate-400">{u.email}</p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 pr-4 font-mono">{u.phone || '—'}</td>
                                <td className="py-3 pr-4">
                                  {activeMem ? (
                                    <span className="text-[#16C784] font-semibold">
                                      {activeMem.planName}
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">None</span>
                                  )}
                                </td>
                                <td className="py-3 pr-4 text-slate-400">
                                  {u.createdAt ? formatDateTime(u.createdAt) : 'Active'}
                                </td>
                                <td className="py-3 pr-4">
                                  <span
                                    className={`font-semibold capitalize ${
                                      u.status === 'active' ? 'text-[#16C784]' : 'text-[#EF4444]'
                                    }`}
                                  >
                                    {u.status}
                                  </span>
                                </td>
                                <td className="py-3 text-right space-x-3">
                                  <button
                                    type="button"
                                    onClick={() => setInspectCustomer(u)}
                                    className="text-[#00D9FF] font-semibold inline-flex items-center gap-1"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>360 View</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const next = u.status === 'active' ? 'suspended' : 'active';
                                      try {
                                        await adminUpdateUserStatus(u.uid, next);
                                        await logAudit({
                                          actorUid,
                                          actorEmail,
                                          actorRole: roleLabel,
                                          action: 'UPDATE_USER_STATUS',
                                          targetCollection: 'users',
                                          targetId: u.uid,
                                          summary: `Set ${u.email} status to ${next}`,
                                        });
                                        await loadWorkspace();
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Unable to update status.',
                                        });
                                      }
                                    }}
                                    className="text-slate-300 hover:text-white font-semibold"
                                  >
                                    {u.status === 'active' ? 'Suspend' : 'Activate'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                    <PaginationBar
                      total={filteredCustomers.length}
                      page={customerPage}
                      pageSize={10}
                      onPageChange={setCustomerPage}
                    />
                  </div>
                </div>
              )}

              {/* 3. SERVICES CATALOG (Retains all 14 services + INR pricing + thumbnails) */}
              {mod === 'services' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="search"
                          value={serviceSearch}
                          onChange={(e) => setServiceSearch(e.target.value)}
                          placeholder="Search 14+ services..."
                          className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-700 bg-[#101827] w-56"
                        />
                      </div>
                      <select
                        value={serviceCatFilter}
                        onChange={(e) => setServiceCatFilter(e.target.value)}
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-700 bg-[#101827]"
                      >
                        <option value="all">All Categories</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditService({
                          id: makeId('svc'),
                          name: '',
                          description: '',
                          categoryId: categories[0]?.id || 'cat_design',
                          categoryName: categories[0]?.name || 'Graphic & Brand Design',
                          thumbnailUrl: '',
                          priceInr: 499,
                          creditCost: 0,
                          deliveryDays: 3,
                          fulfillmentMode: 'online_digital',
                          requiredInfo: '',
                          revisionLimit: 2,
                          active: true,
                        })
                      }
                      className="px-3.5 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add Digital Service</span>
                    </button>
                  </div>

                  {editService && (
                    <div className="rounded-2xl border border-[#246BFE]/40 bg-[#101827] p-6 space-y-4">
                      <h3 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                        {services.some((s) => s.id === editService.id) ? 'Edit Service' : 'Create Digital Service'}
                      </h3>
                      <div className="grid sm:grid-cols-3 gap-3 text-xs">
                        <input
                          type="text"
                          value={editService.name}
                          onChange={(e) => setEditService({ ...editService, name: e.target.value })}
                          placeholder="Service Name"
                          className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                        <select
                          value={editService.categoryId}
                          onChange={(e) => {
                            const cat = categories.find((c) => c.id === e.target.value);
                            setEditService({
                              ...editService,
                              categoryId: e.target.value,
                              categoryName: cat?.name || editService.categoryName,
                            });
                          }}
                          className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="url"
                          value={editService.thumbnailUrl || ''}
                          onChange={(e) => setEditService({ ...editService, thumbnailUrl: e.target.value })}
                          placeholder="Image / Thumbnail URL (https://...)"
                          className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                        <div>
                          <label className="text-[11px] text-slate-400">Price (INR)</label>
                          <input
                            type="number"
                            value={editService.priceInr}
                            onChange={(e) => setEditService({ ...editService, priceInr: Number(e.target.value) })}
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400">Estimated Delivery (Days)</label>
                          <input
                            type="number"
                            value={editService.deliveryDays}
                            onChange={(e) =>
                              setEditService({ ...editService, deliveryDays: Number(e.target.value) })
                            }
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400">Revision Limit</label>
                          <input
                            type="number"
                            value={editService.revisionLimit}
                            onChange={(e) =>
                              setEditService({ ...editService, revisionLimit: Number(e.target.value) })
                            }
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                          />
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        value={editService.description}
                        onChange={(e) => setEditService({ ...editService, description: e.target.value })}
                        placeholder="Service Description"
                        className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12] text-xs"
                      />
                      <textarea
                        rows={2}
                        value={editService.requiredInfo || ''}
                        onChange={(e) => setEditService({ ...editService, requiredInfo: e.target.value })}
                        placeholder="Service Instructions / Required Customer Information"
                        className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12] text-xs"
                      />
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={editService.active}
                          onChange={(e) => setEditService({ ...editService, active: e.target.checked })}
                        />
                        <span>Service Active in Catalog</span>
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!editService.name.trim()) return;
                            try {
                              await adminSaveService({ ...editService, creditCost: 0 });
                              setEditService(null);
                              await onReloadCatalog();
                              await loadWorkspace();
                              setBanner({ type: 'ok', text: 'Service catalog item saved.' });
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to save service.',
                              });
                            }
                          }}
                          className="px-4 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                        >
                          Save Service
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditService(null)}
                          className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-4">Service</th>
                          <th className="py-2 pr-4">Category</th>
                          <th className="py-2 pr-4">Price (INR)</th>
                          <th className="py-2 pr-4">Est. Delivery</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {services
                          .filter((s) => {
                            const catOk = serviceCatFilter === 'all' || s.categoryId === serviceCatFilter;
                            const q = serviceSearch.trim().toLowerCase();
                            const qOk =
                              !q || s.name.toLowerCase().includes(q) || s.categoryName.toLowerCase().includes(q);
                            return catOk && qOk;
                          })
                          .map((s) => (
                            <tr key={s.id}>
                              <td className="py-3 pr-4">
                                <div className="flex items-center gap-2.5">
                                  {isSafeHttpUrl(s.thumbnailUrl) ? (
                                    <img
                                      src={s.thumbnailUrl}
                                      alt={s.name}
                                      className="w-9 h-9 rounded-lg object-cover border border-slate-700 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-9 h-9 rounded-lg bg-[#246BFE]/15 border border-[#246BFE]/30 flex items-center justify-center text-[10px] font-bold text-[#00D9FF] shrink-0">
                                      {getInitials(s.name)}
                                    </div>
                                  )}
                                  <div className="min-w-0 max-w-xs">
                                    <p className="font-semibold truncate">{s.name}</p>
                                    <p className="text-slate-400 truncate">{s.description}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 pr-4 text-slate-300">{s.categoryName}</td>
                              <td className="py-3 pr-4 font-mono font-bold text-[#16C784]">
                                {formatInr(s.priceInr)}
                              </td>
                              <td className="py-3 pr-4">{s.deliveryDays} days</td>
                              <td className="py-3 pr-4">
                                <span className={s.active ? 'text-[#16C784]' : 'text-slate-500'}>
                                  {s.active ? 'Active' : 'Inactive'}
                                </span>
                              </td>
                              <td className="py-3 text-right space-x-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setEditService(s)}
                                  className="text-[#00D9FF] font-semibold"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminSaveService({ ...s, active: !s.active });
                                    await onReloadCatalog();
                                  }}
                                  className="text-slate-300 font-semibold"
                                >
                                  {s.active ? 'Deactivate' : 'Activate'}
                                </button>
                                {confirmDeleteServiceId === s.id ? (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await adminDeleteService(s.id);
                                      setConfirmDeleteServiceId(null);
                                      await onReloadCatalog();
                                      setBanner({ type: 'ok', text: `Deleted service ${s.name}.` });
                                    }}
                                    className="text-[#EF4444] font-bold"
                                  >
                                    Confirm Delete
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteServiceId(s.id)}
                                    className="text-[#EF4444]/80 hover:text-[#EF4444] font-semibold"
                                  >
                                    Delete
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 4. MEMBERSHIP PLANS (Time-based ONLY, zero credits) */}
              {mod === 'plans' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold font-['Plus_Jakarta_Sans']">
                        Time-Based Membership Plans
                      </h2>
                      <p className="text-xs text-slate-400">
                        Subscription plans operate strictly by time duration. Service credits are disabled.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditPlan({
                          id: makeId('pln'),
                          name: '',
                          description: '',
                          billingCycle: 'monthly',
                          durationDays: 30,
                          priceInr: 499,
                          creditsIncluded: 0,
                          includedServices: [],
                          usageLimit: 'Time-based access',
                          revisionLimit: 2,
                          supportPriority: 'Priority',
                          active: true,
                          sortOrder: plans.length + 1,
                        });
                        setPlanBenefitsText('');
                      }}
                      className="px-3.5 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Plan</span>
                    </button>
                  </div>

                  {editPlan && (
                    <div className="rounded-2xl border border-[#246BFE]/40 bg-[#101827] p-6 space-y-4">
                      <h3 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                        {plans.some((p) => p.id === editPlan.id) ? 'Edit Membership Plan' : 'Create Membership Plan'}
                      </h3>
                      <div className="grid sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label className="text-slate-400">Plan Name</label>
                          <input
                            type="text"
                            value={editPlan.name}
                            onChange={(e) => setEditPlan({ ...editPlan, name: e.target.value })}
                            placeholder="e.g. Monthly Membership"
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                          />
                        </div>
                        <div>
                          <label className="text-slate-400">Billing Cycle</label>
                          <select
                            value={editPlan.billingCycle}
                            onChange={(e) =>
                              setEditPlan({ ...editPlan, billingCycle: e.target.value as BillingCycle })
                            }
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                          >
                            <option value="monthly">Monthly</option>
                            <option value="quarterly">Quarterly</option>
                            <option value="half_yearly">Half-Yearly</option>
                            <option value="yearly">Yearly</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-slate-400">Duration (Days)</label>
                          <input
                            type="number"
                            min={1}
                            value={editPlan.durationDays}
                            onChange={(e) => setEditPlan({ ...editPlan, durationDays: Number(e.target.value) })}
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                          />
                        </div>
                        <div>
                          <label className="text-slate-400">Price (INR)</label>
                          <input
                            type="number"
                            min={0}
                            value={editPlan.priceInr}
                            onChange={(e) => setEditPlan({ ...editPlan, priceInr: Number(e.target.value) })}
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                          />
                        </div>
                        <div>
                          <label className="text-slate-400">Support Priority</label>
                          <select
                            value={editPlan.supportPriority}
                            onChange={(e) =>
                              setEditPlan({ ...editPlan, supportPriority: e.target.value as SupportPriority })
                            }
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                          >
                            <option value="Standard">Standard</option>
                            <option value="Priority">Priority</option>
                            <option value="Dedicated">Dedicated</option>
                            <option value="VIP Concierge">VIP Concierge</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-slate-400">Revision Limit</label>
                          <input
                            type="number"
                            min={0}
                            value={editPlan.revisionLimit}
                            onChange={(e) => setEditPlan({ ...editPlan, revisionLimit: Number(e.target.value) })}
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                          />
                        </div>
                      </div>
                      <input
                        type="text"
                        value={editPlan.description}
                        onChange={(e) => setEditPlan({ ...editPlan, description: e.target.value })}
                        placeholder="Short plan description"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <div>
                        <label className="text-xs text-slate-400">
                          Configurable Benefits (one per line)
                        </label>
                        <textarea
                          rows={3}
                          value={planBenefitsText}
                          onChange={(e) => setPlanBenefitsText(e.target.value)}
                          placeholder="Priority Service Request Queue&#10;Dedicated Account Manager&#10;WhatsApp Order Alerts"
                          className="w-full mt-1 px-3 py-2 text-xs rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={editPlan.active}
                          onChange={(e) => setEditPlan({ ...editPlan, active: e.target.checked })}
                        />
                        <span>Plan Active for Purchase</span>
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!editPlan.name.trim()) return;
                            try {
                              const parsedBenefits = planBenefitsText
                                .split('\n')
                                .map((l) => l.trim())
                                .filter(Boolean);
                              await adminSavePlan({
                                ...editPlan,
                                creditsIncluded: 0,
                                includedServices: parsedBenefits,
                              });
                              await logAudit({
                                actorUid,
                                actorEmail,
                                actorRole: roleLabel,
                                action: 'SAVE_PLAN',
                                targetCollection: 'plans',
                                targetId: editPlan.id,
                                summary: `Saved time-based plan ${editPlan.name} (${editPlan.durationDays}d / ₹${editPlan.priceInr})`,
                              });
                              setEditPlan(null);
                              await onReloadCatalog();
                              setBanner({ type: 'ok', text: `Saved plan ${editPlan.name}.` });
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to save plan.',
                              });
                            }
                          }}
                          className="px-4 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                        >
                          Save Plan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditPlan(null)}
                          className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {plans.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-2xl border border-slate-800 bg-[#101827] p-5 flex flex-col justify-between space-y-4"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <h3 className="font-bold text-sm font-['Plus_Jakarta_Sans']">{p.name}</h3>
                            <span
                              className={`text-[11px] font-semibold ${
                                p.active ? 'text-[#16C784]' : 'text-slate-500'
                              }`}
                            >
                              {p.active ? 'Active' : 'Disabled'}
                            </span>
                          </div>
                          <p className="text-2xl font-extrabold font-['JetBrains_Mono'] text-[#00D9FF]">
                            {formatInr(p.priceInr)}
                          </p>
                          <p className="text-xs text-slate-400">
                            {p.durationDays} Days · {p.supportPriority} Support
                          </p>
                          <p className="text-xs text-slate-300">{p.description}</p>
                        </div>
                        <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-800 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setEditPlan(p);
                              setPlanBenefitsText((p.includedServices || []).join('\n'));
                            }}
                            className="text-[#00D9FF] font-semibold"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await adminSavePlan({ ...p, active: !p.active });
                              await onReloadCatalog();
                            }}
                            className="text-slate-300 font-semibold"
                          >
                            {p.active ? 'Disable' : 'Enable'}
                          </button>
                          {confirmDeletePlanId === p.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await adminDeletePlan(p.id);
                                setConfirmDeletePlanId(null);
                                await onReloadCatalog();
                                setBanner({ type: 'ok', text: `Deleted plan ${p.name}.` });
                              }}
                              className="text-[#EF4444] font-bold inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" /> Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePlanId(p.id)}
                              className="text-[#EF4444]/80 hover:text-[#EF4444] font-semibold"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 5. MEMBERSHIP SUBSCRIBERS */}
              {mod === 'memberships' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4">
                    <h2 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                      Activate or Extend Time-Based Membership
                    </h2>
                    <div className="grid sm:grid-cols-5 gap-3 text-xs">
                      <select
                        value={memUserUid}
                        onChange={(e) => setMemUserUid(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        <option value="">Select customer...</option>
                        {users.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} ({u.email})
                          </option>
                        ))}
                      </select>
                      <select
                        value={memPlanId}
                        onChange={(e) => {
                          const selected = plans.find((p) => p.id === e.target.value);
                          setMemPlanId(e.target.value);
                          if (selected) setMemDays(String(selected.durationDays));
                        }}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.durationDays}d)
                          </option>
                        ))}
                      </select>
                      <select
                        value={memActionType}
                        onChange={(e) =>
                          setMemActionType(e.target.value as 'admin_activation' | 'admin_extension')
                        }
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        <option value="admin_activation">New Activation</option>
                        <option value="admin_extension">Extend Validity</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={memDays}
                        onChange={(e) => setMemDays(e.target.value)}
                        placeholder="Duration days"
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const targetUser = users.find((u) => u.uid === memUserUid);
                          const targetPlan = plans.find((p) => p.id === memPlanId);
                          if (!targetUser || !targetPlan) return;
                          try {
                            await adminActivateOrExtendMembership({
                              userId: targetUser.uid,
                              userEmail: targetUser.email,
                              userName: targetUser.displayName,
                              plan: targetPlan,
                              days: Number(memDays) || targetPlan.durationDays,
                              actionType: memActionType,
                              actorUid,
                            });
                            await logAudit({
                              actorUid,
                              actorEmail,
                              actorRole: roleLabel,
                              action: memActionType.toUpperCase(),
                              targetCollection: 'memberships',
                              targetId: targetUser.uid,
                              summary: `${targetPlan.name} (${memDays}d) for ${targetUser.email}`,
                            });
                            await loadWorkspace();
                            setBanner({ type: 'ok', text: `Membership updated for ${targetUser.email}.` });
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to update membership.',
                            });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-[#246BFE] text-white font-semibold"
                      >
                        Apply Subscription
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4 overflow-x-auto">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                        Subscribers ({memberships.length})
                      </h3>
                      <div className="flex flex-wrap gap-1.5 text-xs">
                        {(['all', 'active', 'expired', 'pending', 'cancelled'] as const).map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => {
                              setMemFilter(f);
                              setMemPage(1);
                            }}
                            className={`px-3 py-1 rounded-lg capitalize font-semibold ${
                              memFilter === f ? 'bg-[#246BFE] text-white' : 'border border-slate-700 text-slate-300'
                            }`}
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-4">Subscriber</th>
                          <th className="py-2 pr-4">Plan</th>
                          <th className="py-2 pr-4">Paid</th>
                          <th className="py-2 pr-4">Start Date</th>
                          <th className="py-2 pr-4">Expiry Date</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {memberships
                          .filter((m) => memFilter === 'all' || m.status === memFilter)
                          .slice((memPage - 1) * 10, memPage * 10)
                          .map((m) => (
                            <tr key={m.id}>
                              <td className="py-3 pr-4">
                                <p className="font-semibold">{m.userName || m.userEmail}</p>
                                <p className="text-slate-400">{m.userEmail}</p>
                              </td>
                              <td className="py-3 pr-4 font-semibold text-[#00D9FF]">{m.planName}</td>
                              <td className="py-3 pr-4 font-mono">{formatInr(m.pricePaidInr)}</td>
                              <td className="py-3 pr-4 text-slate-400">
                                {new Date(m.startDate).toLocaleDateString()}
                              </td>
                              <td className="py-3 pr-4 text-slate-400">
                                {new Date(m.expiryDate).toLocaleDateString()}
                              </td>
                              <td className="py-3">
                                <span
                                  className={`font-semibold capitalize ${
                                    m.status === 'active'
                                      ? 'text-[#16C784]'
                                      : m.status === 'expired'
                                      ? 'text-amber-400'
                                      : 'text-[#EF4444]'
                                  }`}
                                >
                                  {m.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    <PaginationBar
                      total={memberships.filter((m) => memFilter === 'all' || m.status === memFilter).length}
                      page={memPage}
                      pageSize={10}
                      onPageChange={setMemPage}
                    />
                  </div>
                </div>
              )}

              {/* 6. SERVICE REQUESTS (9 PRD Filters + Internal Notes + Full Inspector) */}
              {mod === 'requests' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-1.5">
                      {REQUEST_FILTER_TABS.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setRequestTab(t.id);
                            setRequestPage(1);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                            requestTab === t.id
                              ? 'bg-[#246BFE] text-white'
                              : 'border border-slate-700 text-slate-300 hover:bg-slate-800/70'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="search"
                        value={orderSearch}
                        onChange={(e) => {
                          setOrderSearch(e.target.value);
                          setRequestPage(1);
                        }}
                        placeholder="Search request ID, phone, email..."
                        className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-700 bg-[#101827] w-64"
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-4">Request ID</th>
                          <th className="py-2 pr-4">Customer</th>
                          <th className="py-2 pr-4">Phone</th>
                          <th className="py-2 pr-4">Service &amp; Instructions</th>
                          <th className="py-2 pr-4">Amount</th>
                          <th className="py-2 pr-4">Payment</th>
                          <th className="py-2 pr-4">Request Date</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 text-right">Manage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {filteredRequests
                          .slice((requestPage - 1) * 10, requestPage * 10)
                          .map((o) => {
                            const pStat = o.paymentStatus || (o.amountPaidInr ? 'paid' : 'pending');
                            return (
                              <tr key={o.id}>
                                <td className="py-3 pr-4 font-mono font-bold text-[#00D9FF]">
                                  {o.orderNumber}
                                </td>
                                <td className="py-3 pr-4">
                                  <p className="font-semibold">{o.userName || 'Customer'}</p>
                                  <p className="text-slate-400">{o.userEmail}</p>
                                </td>
                                <td className="py-3 pr-4 font-mono">{o.customerPhone || '—'}</td>
                                <td className="py-3 pr-4 max-w-xs">
                                  <p className="font-semibold">{o.serviceName}</p>
                                  <p className="text-slate-400 truncate">{o.requirements}</p>
                                </td>
                                <td className="py-3 pr-4 font-mono font-bold">
                                  {formatInr(o.amountPaidInr || o.quotationInr || 0)}
                                </td>
                                <td className="py-3 pr-4">
                                  <span
                                    className={`font-semibold uppercase text-[11px] ${
                                      pStat === 'paid'
                                        ? 'text-[#16C784]'
                                        : pStat === 'failed' || pStat === 'refunded'
                                        ? 'text-[#EF4444]'
                                        : 'text-amber-400'
                                    }`}
                                  >
                                    {pStat}
                                  </span>
                                </td>
                                <td className="py-3 pr-4 text-slate-400 whitespace-nowrap">
                                  {formatDateTime(o.createdAt)}
                                </td>
                                <td className="py-3 pr-4">
                                  <span className="font-semibold text-[#00D9FF]">{o.status}</span>
                                  {o.assignedStaffName && (
                                    <p className="text-[11px] text-slate-400">{o.assignedStaffName}</p>
                                  )}
                                </td>
                                <td className="py-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => openOrderInspector(o)}
                                    className="px-2.5 py-1 rounded-lg bg-[#246BFE]/15 border border-[#246BFE]/40 text-[#00D9FF] font-semibold"
                                  >
                                    Inspect
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                    {filteredRequests.length === 0 && (
                      <p className="text-xs text-slate-400 py-4 text-center">
                        No service requests match the active filter.
                      </p>
                    )}
                    <PaginationBar
                      total={filteredRequests.length}
                      page={requestPage}
                      pageSize={10}
                      onPageChange={setRequestPage}
                    />
                  </div>
                </div>
              )}

              {/* 7. CONFIRMED ORDERS MODULE */}
              {mod === 'orders' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold font-['Plus_Jakarta_Sans']">
                        Paid &amp; Fulfillment Orders
                      </h2>
                      <p className="text-xs text-slate-400">
                        Only verified paid orders and active fulfillment jobs are confirmed here.
                      </p>
                    </div>
                    <input
                      type="search"
                      value={ordersOnlySearch}
                      onChange={(e) => setOrdersOnlySearch(e.target.value)}
                      placeholder="Filter order ID or customer..."
                      className="px-3 py-1.5 text-xs rounded-lg border border-slate-700 bg-[#101827] w-60"
                    />
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-4">Order ID</th>
                          <th className="py-2 pr-4">Customer</th>
                          <th className="py-2 pr-4">Service</th>
                          <th className="py-2 pr-4">Amount Paid</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {orders
                          .filter((o) => {
                            const paid = o.paymentStatus === 'paid' || (o.amountPaidInr || 0) > 0;
                            if (!paid) return false;
                            const q = ordersOnlySearch.trim().toLowerCase();
                            return (
                              !q ||
                              o.orderNumber.toLowerCase().includes(q) ||
                              (o.userEmail || '').toLowerCase().includes(q) ||
                              o.serviceName.toLowerCase().includes(q)
                            );
                          })
                          .map((o) => (
                            <tr key={o.id}>
                              <td className="py-3 pr-4 font-mono font-bold text-[#00D9FF]">
                                {o.orderNumber}
                              </td>
                              <td className="py-3 pr-4">
                                <p className="font-semibold">{o.userName || o.userEmail}</p>
                                <p className="text-slate-400">{o.customerPhone || o.userEmail}</p>
                              </td>
                              <td className="py-3 pr-4">{o.serviceName}</td>
                              <td className="py-3 pr-4 font-mono font-bold text-[#16C784]">
                                {formatInr(o.amountPaidInr || 0)}
                              </td>
                              <td className="py-3 pr-4 font-semibold">{o.status}</td>
                              <td className="py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => openOrderInspector(o)}
                                  className="text-[#00D9FF] font-semibold"
                                >
                                  Fulfill / Edit
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 8. PAYMENTS & RAZORPAY MODE + REFUNDS */}
              {mod === 'payments' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h2 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                          Razorpay Gateway Mode &amp; Webhook Health
                        </h2>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Current Checkout Mode:{' '}
                          <span className="font-bold text-amber-400">
                            {intStatus?.razorpay.mode === 'live' && !intStatus.razorpay.liveKeyBlocked
                              ? 'LIVE MODE'
                              : 'TEST MODE ONLY'}
                          </span>{' '}
                          · Key ID:{' '}
                          <span className="font-mono text-slate-200">
                            {intStatus?.razorpay.keyId || 'Not configured'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handlePaymentModeSwitch('test')}
                          className={`px-3.5 py-2 rounded-lg text-xs font-semibold border ${
                            (siteForm.paymentMode || 'test') === 'test'
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                              : 'border-slate-700 text-slate-300'
                          }`}
                        >
                          TEST MODE ONLY
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePaymentModeSwitch('live')}
                          className={`px-3.5 py-2 rounded-lg text-xs font-semibold border ${
                            siteForm.paymentMode === 'live'
                              ? 'bg-[#16C784]/20 border-[#16C784] text-[#16C784]'
                              : 'border-slate-700 text-slate-300'
                          }`}
                        >
                          LIVE MODE
                        </button>
                      </div>
                    </div>
                    {intStatus?.razorpay.liveKeyBlocked && (
                      <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-300 flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Server notice: Live keys are configured or requested, ensure `RAZORPAY_LIVE_KEY_ID` and `RAZORPAY_LIVE_KEY_SECRET` + `RAZORPAY_WEBHOOK_SECRET` are set in environment variables and LIVE mode is enabled.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Pending Manual Verification + Refunds */}
                  <div className="grid lg:grid-cols-2 gap-6">
                    <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold">Manual Verification Queue</h3>
                        <input
                          type="search"
                          value={paymentSearch}
                          onChange={(e) => setPaymentSearch(e.target.value)}
                          placeholder="Search UTR / email..."
                          className="px-2.5 py-1 text-xs rounded-lg border border-slate-700 bg-[#080B12] w-44"
                        />
                      </div>
                      <div className="divide-y divide-slate-800 text-xs">
                        {transactions
                          .filter(
                            (t) =>
                              t.status === 'pending_manual' &&
                              (!paymentSearch.trim() ||
                                (t.userEmail || '').toLowerCase().includes(paymentSearch.toLowerCase()) ||
                                (t.razorpayPaymentId || '').toLowerCase().includes(paymentSearch.toLowerCase()))
                          )
                          .map((t) => (
                            <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                              <div>
                                <p className="font-semibold">
                                  {t.userEmail} · {formatInr(t.amountInr)}
                                </p>
                                <p className="text-slate-400 font-mono">
                                  Ref: {t.razorpayPaymentId || t.receiptNumber} · {t.purpose}
                                </p>
                              </div>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminVerifyManualTransaction(t, true, actorUid);
                                    await loadWorkspace();
                                    setBanner({ type: 'ok', text: `Approved manual receipt ${t.receiptNumber}.` });
                                  }}
                                  className="px-2.5 py-1 rounded bg-[#16C784] text-[#080B12] font-bold"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminVerifyManualTransaction(t, false, actorUid);
                                    await loadWorkspace();
                                  }}
                                  className="px-2.5 py-1 rounded bg-[#EF4444] text-white font-bold"
                                >
                                  Reject
                                </button>
                              </div>
                            </div>
                          ))}
                        {transactions.filter((t) => t.status === 'pending_manual').length === 0 && (
                          <p className="py-4 text-slate-400">No pending manual payments.</p>
                        )}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4">
                      <h3 className="text-sm font-bold">Refund Requests ({refunds.length})</h3>
                      <div className="divide-y divide-slate-800 text-xs">
                        {refunds.map((rf) => (
                          <div key={rf.id} className="py-3 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold">
                                {rf.userEmail || rf.userId} · {formatInr(rf.amountInr)}
                              </span>
                              <span className="uppercase font-mono text-[#00D9FF]">{rf.status}</span>
                            </div>
                            <p className="text-slate-400">{rf.reason}</p>
                            {rf.status === 'requested' && (
                              <div className="flex flex-wrap gap-2">
                                <input
                                  type="text"
                                  value={refundNotesMap[rf.id] || ''}
                                  onChange={(e) =>
                                    setRefundNotesMap({ ...refundNotesMap, [rf.id]: e.target.value })
                                  }
                                  placeholder="Admin note..."
                                  className="flex-1 px-2.5 py-1 rounded border border-slate-700 bg-[#080B12]"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminProcessRefund(
                                      rf,
                                      'processed',
                                      refundNotesMap[rf.id] || 'Processed by admin',
                                      actorUid,
                                      0
                                    );
                                    await loadWorkspace();
                                  }}
                                  className="px-3 py-1 rounded bg-[#16C784] text-[#080B12] font-bold"
                                >
                                  Process Refund
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminProcessRefund(
                                      rf,
                                      'rejected',
                                      refundNotesMap[rf.id] || 'Rejected',
                                      actorUid,
                                      0
                                    );
                                    await loadWorkspace();
                                  }}
                                  className="px-3 py-1 rounded bg-[#EF4444] text-white font-bold"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                        {refunds.length === 0 && (
                          <p className="py-4 text-slate-400">No refund requests submitted.</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 9. TRANSACTIONS LEDGER */}
              {mod === 'transactions' && (
                <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4 overflow-x-auto">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                      All Payment Transactions ({filteredTransactions.length})
                    </h2>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <select
                        value={txnStatusFilter}
                        onChange={(e) => {
                          setTxnStatusFilter(e.target.value);
                          setTxnPage(1);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        <option value="all">All Statuses</option>
                        <option value="verified">Verified</option>
                        <option value="pending_manual">Pending Manual</option>
                        <option value="failed">Failed</option>
                        <option value="refunded">Refunded</option>
                      </select>
                      <input
                        type="search"
                        value={txnSearch}
                        onChange={(e) => {
                          setTxnSearch(e.target.value);
                          setTxnPage(1);
                        }}
                        placeholder="Search receipt, payment ID..."
                        className="px-3 py-1.5 rounded-lg border border-slate-700 bg-[#080B12] w-56"
                      />
                    </div>
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="py-2 pr-4">Receipt</th>
                        <th className="py-2 pr-4">Customer</th>
                        <th className="py-2 pr-4">Purpose</th>
                        <th className="py-2 pr-4">Gateway</th>
                        <th className="py-2 pr-4">Payment ID</th>
                        <th className="py-2 pr-4">Amount</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {filteredTransactions
                        .slice((txnPage - 1) * 12, txnPage * 12)
                        .map((t) => (
                          <tr key={t.id}>
                            <td className="py-2.5 pr-4 font-mono font-bold text-[#00D9FF]">
                              {t.receiptNumber}
                            </td>
                            <td className="py-2.5 pr-4">{t.userEmail || t.userName}</td>
                            <td className="py-2.5 pr-4 capitalize">{t.purpose}</td>
                            <td className="py-2.5 pr-4 uppercase">{t.gateway}</td>
                            <td className="py-2.5 pr-4 font-mono text-slate-400">
                              {t.razorpayPaymentId || '—'}
                            </td>
                            <td className="py-2.5 pr-4 font-mono font-bold">{formatInr(t.amountInr)}</td>
                            <td className="py-2.5 pr-4">
                              <span
                                className={`font-semibold uppercase text-[11px] ${
                                  t.status === 'verified'
                                    ? 'text-[#16C784]'
                                    : t.status === 'failed' || t.status === 'refunded'
                                    ? 'text-[#EF4444]'
                                    : 'text-amber-400'
                                }`}
                              >
                                {t.status}
                              </span>
                            </td>
                            <td className="py-2.5 text-slate-400">{formatDateTime(t.createdAt)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  <PaginationBar
                    total={filteredTransactions.length}
                    page={txnPage}
                    pageSize={12}
                    onPageChange={setTxnPage}
                  />
                </div>
              )}

              {/* 10. WHATSAPP NOTIFICATIONS & LOGS */}
              {mod === 'whatsapp' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                          WhatsApp Cloud API Dispatch
                        </h2>
                        <p className="text-xs text-slate-400">
                          Status:{' '}
                          <span
                            className={
                              intStatus?.whatsapp.configured ? 'text-[#16C784] font-semibold' : 'text-amber-400 font-semibold'
                            }
                          >
                            {intStatus?.whatsapp.status || 'Checking...'}
                          </span>{' '}
                          · Business Alert Target:{' '}
                          <span className="font-mono text-slate-200">
                            {siteForm.businessAlertWhatsapp || siteForm.whatsappNumber || 'Not configured'}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3 text-xs">
                      <select
                        value={waUserUid}
                        onChange={(e) => setWaUserUid(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        <option value="">Select opted-in customer...</option>
                        {users.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} ({u.phone || 'No phone'}) {u.whatsappConsent ? '· Opted In' : ''}
                          </option>
                        ))}
                      </select>
                      <select
                        value={waTemplate}
                        onChange={(e) => setWaTemplate(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        <option value="order_update">Service Request Status Update</option>
                        <option value="payment_success">Payment Confirmation</option>
                        <option value="membership_active">Membership Activated</option>
                        <option value="membership_expiry_reminder">Membership Expiry Reminder</option>
                        <option value="support_reply">Support Follow-up</option>
                      </select>
                    </div>
                    <textarea
                      rows={3}
                      value={waBody}
                      onChange={(e) => setWaBody(e.target.value)}
                      placeholder="Enter WhatsApp notification message..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-700 bg-[#080B12]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const target = users.find((u) => u.uid === waUserUid);
                        if (!target || !target.phone || !waBody.trim()) {
                          setBanner({
                            type: 'err',
                            text: 'Select a customer with a phone number and enter a message.',
                          });
                          return;
                        }
                        try {
                          const res = await sendWhatsAppMessage({
                            to: target.phone,
                            templateName: waTemplate,
                            body: waBody,
                            consentConfirmed: Boolean(target.whatsappConsent),
                          });
                          await logNotificationDispatch({
                            channel: 'whatsapp',
                            recipient: target.phone,
                            recipientName: target.displayName,
                            recipientRole: 'customer',
                            templateName: waTemplate,
                            body: waBody,
                            status: res.sent ? 'Sent' : res.configured === false ? 'Not Configured' : 'Failed',
                            errorMessage: res.error || '',
                          });
                          await loadWorkspace();
                          setBanner({
                            type: res.sent ? 'ok' : 'err',
                            text: res.sent
                              ? `WhatsApp notification sent to ${target.phone}.`
                              : res.error || 'WhatsApp API not configured.',
                          });
                        } catch (err) {
                          setBanner({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Unable to dispatch WhatsApp message.',
                          });
                        }
                      }}
                      className="px-4 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                    >
                      Send WhatsApp Message
                    </button>
                  </div>

                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4 overflow-x-auto">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold">
                        WhatsApp Delivery Logs ({whatsappLogs.length})
                      </h3>
                      <input
                        type="search"
                        value={waSearch}
                        onChange={(e) => setWaSearch(e.target.value)}
                        placeholder="Search recipient or body..."
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-700 bg-[#080B12] w-56"
                      />
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-4">Recipient</th>
                          <th className="py-2 pr-4">Template</th>
                          <th className="py-2 pr-4">Message</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {whatsappLogs.map((l) => (
                          <tr key={l.id}>
                            <td className="py-2.5 pr-4 font-mono">
                              <p>{l.recipient}</p>
                              <p className="text-slate-400 font-sans">{l.recipientName}</p>
                            </td>
                            <td className="py-2.5 pr-4">{l.templateName || 'custom'}</td>
                            <td className="py-2.5 pr-4 max-w-md truncate">{l.body}</td>
                            <td className="py-2.5 pr-4">
                              <span
                                className={`font-semibold ${
                                  l.status === 'Sent'
                                    ? 'text-[#16C784]'
                                    : l.status === 'Not Configured'
                                    ? 'text-amber-400'
                                    : 'text-[#EF4444]'
                                }`}
                              >
                                {l.status}
                              </span>
                            </td>
                            <td className="py-2.5 text-slate-400">{formatDateTime(l.createdAt)}</td>
                          </tr>
                        ))}
                        {whatsappLogs.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-slate-400">
                              No WhatsApp notification logs recorded yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 11. EMAIL NOTIFICATIONS & LOGS */}
              {mod === 'email_logs' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4">
                    <div>
                      <h2 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                        Transactional Email Dispatch (Resend)
                      </h2>
                      <p className="text-xs text-slate-400">
                        Status:{' '}
                        <span
                          className={
                            intStatus?.email.configured ? 'text-[#16C784] font-semibold' : 'text-amber-400 font-semibold'
                          }
                        >
                          {intStatus?.email.status || 'Checking...'}
                        </span>{' '}
                        · Business Alert Email:{' '}
                        <span className="font-mono text-slate-200">
                          {siteForm.businessAlertEmail || siteForm.contactEmail || 'support@nexscanpro.com'}
                        </span>
                      </p>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3 text-xs">
                      <select
                        value={emailUserUid}
                        onChange={(e) => setEmailUserUid(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        <option value="">Select customer...</option>
                        {users.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} ({u.email})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        placeholder="Email subject line"
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      placeholder="Email body content..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-700 bg-[#080B12]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const target = users.find((u) => u.uid === emailUserUid);
                        if (!target || !emailSubject.trim() || !emailBody.trim()) {
                          setBanner({ type: 'err', text: 'Select a customer and enter subject and message.' });
                          return;
                        }
                        try {
                          const res = await sendEmailNotification({
                            to: target.email,
                            subject: emailSubject,
                            text: emailBody,
                          });
                          await logNotificationDispatch({
                            channel: 'email',
                            recipient: target.email,
                            recipientName: target.displayName,
                            recipientRole: 'customer',
                            subject: emailSubject,
                            body: emailBody,
                            status: res.sent ? 'Sent' : res.configured === false ? 'Not Configured' : 'Failed',
                            errorMessage: res.error || '',
                          });
                          await loadWorkspace();
                          setBanner({
                            type: res.sent ? 'ok' : 'err',
                            text: res.sent
                              ? `Email sent to ${target.email}.`
                              : res.error || 'Resend email API not configured.',
                          });
                        } catch (err) {
                          setBanner({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Unable to send email.',
                          });
                        }
                      }}
                      className="px-4 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                    >
                      Send Transactional Email
                    </button>
                  </div>

                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4 overflow-x-auto">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold">Email Delivery Logs ({emailLogs.length})</h3>
                      <input
                        type="search"
                        value={emailSearch}
                        onChange={(e) => setEmailSearch(e.target.value)}
                        placeholder="Search recipient or subject..."
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-700 bg-[#080B12] w-56"
                      />
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-4">Recipient</th>
                          <th className="py-2 pr-4">Subject</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {emailLogs.map((l) => (
                          <tr key={l.id}>
                            <td className="py-2.5 pr-4">{l.recipient}</td>
                            <td className="py-2.5 pr-4 max-w-md truncate">{l.subject || l.body}</td>
                            <td className="py-2.5 pr-4">
                              <span
                                className={`font-semibold ${
                                  l.status === 'Sent'
                                    ? 'text-[#16C784]'
                                    : l.status === 'Not Configured'
                                    ? 'text-amber-400'
                                    : 'text-[#EF4444]'
                                }`}
                              >
                                {l.status}
                              </span>
                            </td>
                            <td className="py-2.5 text-slate-400">{formatDateTime(l.createdAt)}</td>
                          </tr>
                        ))}
                        {emailLogs.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-4 text-center text-slate-400">
                              No email notification logs recorded yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 12. SUPPORT TICKETS — 3-PANE CRM INBOX */}
              {mod === 'support' && (
                <div className="grid lg:grid-cols-12 gap-4 min-h-[560px]">
                  {/* Left Pane: Queue */}
                  <div className="lg:col-span-4 rounded-2xl border border-slate-800 bg-[#101827] flex flex-col overflow-hidden">
                    <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2">
                      <h2 className="text-sm font-bold">Conversations ({tickets.length})</h2>
                      <div className="flex gap-1 text-[11px]">
                        {(['all', 'open', 'resolved'] as const).map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setTicketFilter(f)}
                            className={`px-2 py-1 rounded capitalize font-semibold ${
                              ticketFilter === f ? 'bg-[#246BFE] text-white' : 'text-slate-400'
                            }`}
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex-1 divide-y divide-slate-800/70 overflow-y-auto">
                      {tickets
                        .filter((t) => {
                          if (ticketFilter === 'open') return !['Resolved', 'Closed'].includes(t.status);
                          if (ticketFilter === 'resolved') return ['Resolved', 'Closed'].includes(t.status);
                          return true;
                        })
                        .map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setActiveTicket(t);
                              setTicketStatusEdit(t.status);
                            }}
                            className={`w-full text-left p-4 space-y-1 transition-colors ${
                              activeTicket?.id === t.id ? 'bg-[#246BFE]/15' : 'hover:bg-slate-800/50'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-mono text-[#00D9FF]">{t.ticketNumber}</span>
                              <span className="text-slate-400">{t.status}</span>
                            </div>
                            <p className="text-xs font-bold truncate">{t.subject}</p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {t.userName || t.userEmail} · {t.priority}
                            </p>
                          </button>
                        ))}
                      {tickets.length === 0 && (
                        <p className="p-6 text-xs text-slate-400">No support tickets yet.</p>
                      )}
                    </div>
                  </div>

                  {/* Center Pane: Thread & Reply */}
                  <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-[#101827] flex flex-col overflow-hidden">
                    {activeTicket ? (
                      <>
                        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{activeTicket.subject}</p>
                            <p className="text-[11px] text-slate-400">{activeTicket.category}</p>
                          </div>
                          <select
                            value={ticketStatusEdit}
                            onChange={(e) => setTicketStatusEdit(e.target.value as TicketStatus)}
                            className="px-2.5 py-1 text-xs rounded-lg border border-slate-700 bg-[#080B12]"
                          >
                            {(['Open', 'In Progress', 'Waiting for Customer', 'Resolved', 'Closed'] as TicketStatus[]).map(
                              (st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              )
                            )}
                          </select>
                        </div>
                        <div className="flex-1 p-4 space-y-3 overflow-y-auto text-xs">
                          <div className="p-3 rounded-xl bg-[#080B12] border border-slate-800">
                            <p className="font-semibold text-[#00D9FF] mb-1">Initial Ticket Details</p>
                            <p className="text-slate-300 whitespace-pre-wrap">{activeTicket.description}</p>
                          </div>
                          {messages
                            .filter((m) => m.threadId === activeTicket.id)
                            .sort((a, b) => toJsDate(a.createdAt).getTime() - toJsDate(b.createdAt).getTime())
                            .map((m) => (
                              <div
                                key={m.id}
                                className={`p-3 rounded-xl border ${
                                  m.senderRole === 'customer'
                                    ? 'bg-[#080B12] border-slate-800 mr-8'
                                    : 'bg-[#246BFE]/15 border-[#246BFE]/40 ml-8'
                                }`}
                              >
                                <p className="text-[11px] font-semibold text-slate-400 mb-1">
                                  {m.senderName} ({m.senderRole})
                                </p>
                                <p className="text-slate-100 whitespace-pre-wrap">{m.body}</p>
                              </div>
                            ))}
                        </div>
                        <div className="p-4 border-t border-slate-800 space-y-2">
                          <textarea
                            rows={2}
                            value={ticketReply}
                            onChange={(e) => setTicketReply(e.target.value)}
                            placeholder="Write reply to customer..."
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-700 bg-[#080B12]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await adminUpdateTicket(activeTicket.id, { status: ticketStatusEdit });
                                if (ticketReply.trim()) {
                                  await sendThreadMessage({
                                    threadType: 'ticket',
                                    threadId: activeTicket.id,
                                    userId: activeTicket.userId,
                                    senderUid: actorUid,
                                    senderName: roleLabel,
                                    senderRole: 'admin',
                                    body: ticketReply,
                                    channel: 'portal',
                                  });
                                  await createNotification({
                                    recipientUid: activeTicket.userId,
                                    recipientRole: 'customer',
                                    title: `Support Reply: ${activeTicket.ticketNumber}`,
                                    body: ticketReply.slice(0, 140),
                                    category: 'support',
                                  });
                                }
                                setTicketReply('');
                                await loadWorkspace();
                                setBanner({ type: 'ok', text: 'Ticket updated and reply sent.' });
                              } catch (err) {
                                setBanner({
                                  type: 'err',
                                  text: err instanceof Error ? err.message : 'Unable to send reply.',
                                });
                              }
                            }}
                            className="w-full py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                          >
                            Update Status &amp; Send Reply
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="flex-1 flex items-center justify-center p-6 text-xs text-slate-400">
                        Select a support conversation from the queue to respond.
                      </div>
                    )}
                  </div>

                  {/* Right Pane: Customer Context Inspector */}
                  <div className="lg:col-span-3 rounded-2xl border border-slate-800 bg-[#101827] p-4 space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Customer Context
                    </h3>
                    {activeTicket ? (
                      (() => {
                        const cust = users.find((u) => u.uid === activeTicket.userId);
                        const custMem = memberships.find(
                          (m) => m.userId === activeTicket.userId && m.status === 'active'
                        );
                        const custOrders = orders.filter((o) => o.userId === activeTicket.userId);
                        return (
                          <div className="space-y-3 text-xs">
                            <div className="flex items-center gap-2.5">
                              <div className="w-10 h-10 rounded-full bg-[#246BFE]/20 border border-[#246BFE]/40 flex items-center justify-center font-bold text-[#00D9FF]">
                                {getInitials(cust?.displayName || activeTicket.userName, activeTicket.userEmail)}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold truncate">
                                  {cust?.displayName || activeTicket.userName || 'Customer'}
                                </p>
                                <p className="text-slate-400 truncate">
                                  {cust?.email || activeTicket.userEmail}
                                </p>
                              </div>
                            </div>
                            <div className="p-3 rounded-xl bg-[#080B12] border border-slate-800 space-y-1.5">
                              <p>
                                Phone: <span className="font-mono">{cust?.phone || 'Not provided'}</span>
                              </p>
                              <p>
                                Membership:{' '}
                                <span className="text-[#16C784] font-semibold">
                                  {custMem ? custMem.planName : 'None'}
                                </span>
                              </p>
                              <p>Total Service Requests: {custOrders.length}</p>
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <p className="text-xs text-slate-400">No customer selected.</p>
                    )}
                  </div>
                </div>
              )}

              {/* 13. REPORTS & CSV EXPORT */}
              {mod === 'reports' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 flex flex-wrap items-end justify-between gap-4">
                    <div className="flex flex-wrap gap-3 text-xs">
                      <div>
                        <label className="text-slate-400">From Date</label>
                        <input
                          type="date"
                          value={reportFrom}
                          onChange={(e) => setReportFrom(e.target.value)}
                          className="block mt-1 px-3 py-1.5 rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                      </div>
                      <div>
                        <label className="text-slate-400">To Date</label>
                        <input
                          type="date"
                          value={reportTo}
                          onChange={(e) => setReportTo(e.target.value)}
                          className="block mt-1 px-3 py-1.5 rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={exportOrdersCsv}
                      className="px-4 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold inline-flex items-center gap-2"
                    >
                      <Download className="w-4 h-4" />
                      <span>Export Filtered CSV</span>
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-4 gap-4">
                    <div className="rounded-xl border border-slate-800 bg-[#101827] p-5">
                      <p className="text-xs text-slate-400">Filtered Revenue</p>
                      <p className="text-xl font-extrabold font-mono text-[#16C784] mt-1">
                        {formatInr(
                          filteredReportTxns
                            .filter((t) => t.status === 'verified')
                            .reduce((s, t) => s + (t.amountInr || 0), 0)
                        )}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-[#101827] p-5">
                      <p className="text-xs text-slate-400">Service Requests</p>
                      <p className="text-xl font-extrabold font-mono mt-1">{filteredReportOrders.length}</p>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-[#101827] p-5">
                      <p className="text-xs text-slate-400">Paid Rate</p>
                      <p className="text-xl font-extrabold font-mono text-[#00D9FF] mt-1">
                        {filteredReportOrders.length > 0
                          ? `${Math.round(
                              (filteredReportOrders.filter((o) => o.paymentStatus === 'paid').length /
                                filteredReportOrders.length) *
                                100
                            )}%`
                          : '0%'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-[#101827] p-5">
                      <p className="text-xs text-slate-400">Failed / Refunded Txns</p>
                      <p className="text-xl font-extrabold font-mono text-[#EF4444] mt-1">
                        {filteredReportTxns.filter((t) => t.status === 'failed' || t.status === 'refunded').length}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* 14. WEBSITE SETTINGS (CMS Copy, Featured Services, How It Works, Testimonials, FAQ, Policies) */}
              {mod === 'website_settings' && (
                <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-6 max-w-5xl">
                  <h2 className="text-lg font-bold font-['Plus_Jakarta_Sans']">
                    Public Website Sections &amp; CMS Content
                  </h2>
                  <div className="space-y-4 text-xs">
                    <div>
                      <label className="text-slate-400 font-semibold">Hero Headline</label>
                      <input
                        type="text"
                        value={siteForm.heroTitle || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, heroTitle: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Hero Subtitle</label>
                      <textarea
                        rows={2}
                        value={siteForm.heroSubtitle || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, heroSubtitle: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">About Section Copy</label>
                      <textarea
                        rows={3}
                        value={siteForm.aboutContent || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, aboutContent: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                  </div>

                  {/* Featured Services Toggle */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Featured Homepage Services (Select up to 6)
                    </h3>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                      {services.map((s) => {
                        const checked = (siteForm.featuredServiceIds || []).includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-800 bg-[#080B12]"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const cur = siteForm.featuredServiceIds || [];
                                const next = e.target.checked
                                  ? [...cur, s.id].slice(0, 6)
                                  : cur.filter((id) => id !== s.id);
                                setSiteForm({ ...siteForm, featuredServiceIds: next });
                              }}
                            />
                            <span className="truncate">{s.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* How It Works Editor */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        How It Works Steps
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          setSiteForm({
                            ...siteForm,
                            howItWorksSteps: [
                              ...(siteForm.howItWorksSteps || []),
                              {
                                step: `0${(siteForm.howItWorksSteps || []).length + 1}`,
                                title: 'New Step',
                                description: '',
                              },
                            ],
                          })
                        }
                        className="text-xs text-[#00D9FF] font-semibold"
                      >
                        + Add Step
                      </button>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3 text-xs">
                      {(siteForm.howItWorksSteps || []).map((st, idx) => (
                        <div key={idx} className="p-3 rounded-xl border border-slate-800 bg-[#080B12] space-y-2">
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={st.step}
                              onChange={(e) => {
                                const next = [...(siteForm.howItWorksSteps || [])];
                                next[idx] = { ...st, step: e.target.value };
                                setSiteForm({ ...siteForm, howItWorksSteps: next });
                              }}
                              className="w-16 px-2 py-1 rounded border border-slate-700 bg-[#101827]"
                            />
                            <input
                              type="text"
                              value={st.title}
                              onChange={(e) => {
                                const next = [...(siteForm.howItWorksSteps || [])];
                                next[idx] = { ...st, title: e.target.value };
                                setSiteForm({ ...siteForm, howItWorksSteps: next });
                              }}
                              className="flex-1 px-2 py-1 rounded border border-slate-700 bg-[#101827]"
                            />
                          </div>
                          <textarea
                            rows={2}
                            value={st.description}
                            onChange={(e) => {
                              const next = [...(siteForm.howItWorksSteps || [])];
                              next[idx] = { ...st, description: e.target.value };
                              setSiteForm({ ...siteForm, howItWorksSteps: next });
                            }}
                            className="w-full px-2 py-1 rounded border border-slate-700 bg-[#101827]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Testimonials Editor */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Customer Testimonials
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          setSiteForm({
                            ...siteForm,
                            testimonials: [
                              ...(siteForm.testimonials || []),
                              { name: 'Client Name', role: 'Founder', quote: '', rating: 5 },
                            ],
                          })
                        }
                        className="text-xs text-[#00D9FF] font-semibold"
                      >
                        + Add Testimonial
                      </button>
                    </div>
                    <div className="space-y-2 text-xs">
                      {(siteForm.testimonials || []).map((t, idx) => (
                        <div key={idx} className="p-3 rounded-xl border border-slate-800 bg-[#080B12] grid sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={t.name}
                            onChange={(e) => {
                              const next = [...(siteForm.testimonials || [])];
                              next[idx] = { ...t, name: e.target.value };
                              setSiteForm({ ...siteForm, testimonials: next });
                            }}
                            placeholder="Customer name"
                            className="px-2 py-1.5 rounded border border-slate-700 bg-[#101827]"
                          />
                          <input
                            type="text"
                            value={t.role}
                            onChange={(e) => {
                              const next = [...(siteForm.testimonials || [])];
                              next[idx] = { ...t, role: e.target.value };
                              setSiteForm({ ...siteForm, testimonials: next });
                            }}
                            placeholder="Company / Role"
                            className="px-2 py-1.5 rounded border border-slate-700 bg-[#101827]"
                          />
                          <input
                            type="text"
                            value={t.quote}
                            onChange={(e) => {
                              const next = [...(siteForm.testimonials || [])];
                              next[idx] = { ...t, quote: e.target.value };
                              setSiteForm({ ...siteForm, testimonials: next });
                            }}
                            placeholder="Quote"
                            className="px-2 py-1.5 rounded border border-slate-700 bg-[#101827]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* FAQ Editor */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        FAQ Items
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          setSiteForm({
                            ...siteForm,
                            faqItems: [
                              ...(siteForm.faqItems || []),
                              { question: 'New question?', answer: '' },
                            ],
                          })
                        }
                        className="text-xs text-[#00D9FF] font-semibold"
                      >
                        + Add FAQ
                      </button>
                    </div>
                    <div className="space-y-2 text-xs">
                      {(siteForm.faqItems || []).map((f, idx) => (
                        <div key={idx} className="p-3 rounded-xl border border-slate-800 bg-[#080B12] space-y-2">
                          <input
                            type="text"
                            value={f.question}
                            onChange={(e) => {
                              const next = [...(siteForm.faqItems || [])];
                              next[idx] = { ...f, question: e.target.value };
                              setSiteForm({ ...siteForm, faqItems: next });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-700 bg-[#101827]"
                          />
                          <textarea
                            rows={2}
                            value={f.answer}
                            onChange={(e) => {
                              const next = [...(siteForm.faqItems || [])];
                              next[idx] = { ...f, answer: e.target.value };
                              setSiteForm({ ...siteForm, faqItems: next });
                            }}
                            className="w-full px-2 py-1.5 rounded border border-slate-700 bg-[#101827]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Legal Policies */}
                  <div className="grid sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="text-slate-400 font-semibold">Terms &amp; Conditions</label>
                      <textarea
                        rows={3}
                        value={siteForm.termsContent || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, termsContent: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Privacy Policy</label>
                      <textarea
                        rows={3}
                        value={siteForm.privacyContent || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, privacyContent: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Refund Policy</label>
                      <textarea
                        rows={3}
                        value={siteForm.refundContent || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, refundContent: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await saveSiteSettings(siteForm);
                        await logAudit({
                          actorUid,
                          actorEmail,
                          actorRole: roleLabel,
                          action: 'UPDATE_WEBSITE_CMS',
                          targetCollection: 'settings',
                          targetId: 'site',
                          summary: 'Updated hero, featured services, how-it-works, testimonials, FAQ & policies.',
                        });
                        await onReloadCatalog();
                        setBanner({ type: 'ok', text: 'Website CMS settings saved.' });
                      } catch (err) {
                        setBanner({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Unable to save website settings.',
                        });
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#246BFE] text-white text-xs font-semibold"
                  >
                    Save Website Settings
                  </button>
                </div>
              )}

              {/* 15. BRANDING SETTINGS */}
              {mod === 'branding_settings' && (
                <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-5 max-w-4xl">
                  <h2 className="text-lg font-bold font-['Plus_Jakarta_Sans']">
                    NEXSCAN PRO Branding, Colors, Business Alerts &amp; Templates
                  </h2>
                  <div className="grid sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="text-slate-400 font-semibold">Brand Name</label>
                      <input
                        type="text"
                        value={siteForm.siteName}
                        onChange={(e) => setSiteForm({ ...siteForm, siteName: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Tagline</label>
                      <input
                        type="text"
                        value={siteForm.tagline || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, tagline: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Custom Logo URL (Optional)</label>
                      <input
                        type="url"
                        value={siteForm.logoUrl || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, logoUrl: e.target.value })}
                        placeholder="https://..."
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Favicon URL</label>
                      <input
                        type="url"
                        value={siteForm.faviconUrl || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, faviconUrl: e.target.value })}
                        placeholder="https://..."
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Primary Color</label>
                      <div className="flex gap-2 mt-1">
                        <input
                          type="color"
                          value={siteForm.primaryColor || '#246BFE'}
                          onChange={(e) => setSiteForm({ ...siteForm, primaryColor: e.target.value })}
                          className="h-9 w-12 rounded border border-slate-700 bg-[#080B12]"
                        />
                        <input
                          type="text"
                          value={siteForm.primaryColor || '#246BFE'}
                          onChange={(e) => setSiteForm({ ...siteForm, primaryColor: e.target.value })}
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12] font-mono"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Accent Color</label>
                      <div className="flex gap-2 mt-1">
                        <input
                          type="color"
                          value={siteForm.accentColor || '#00D9FF'}
                          onChange={(e) => setSiteForm({ ...siteForm, accentColor: e.target.value })}
                          className="h-9 w-12 rounded border border-slate-700 bg-[#080B12]"
                        />
                        <input
                          type="text"
                          value={siteForm.accentColor || '#00D9FF'}
                          onChange={(e) => setSiteForm({ ...siteForm, accentColor: e.target.value })}
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12] font-mono"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Public Contact Email</label>
                      <input
                        type="email"
                        value={siteForm.contactEmail || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, contactEmail: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">Support Phone</label>
                      <input
                        type="text"
                        value={siteForm.supportPhone || ''}
                        onChange={(e) =>
                          setSiteForm({ ...siteForm, supportPhone: e.target.value, whatsappNumber: e.target.value })
                        }
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">
                        Business Alert WhatsApp (Receives New Order Alerts)
                      </label>
                      <input
                        type="text"
                        value={siteForm.businessAlertWhatsapp || ''}
                        onChange={(e) =>
                          setSiteForm({ ...siteForm, businessAlertWhatsapp: e.target.value })
                        }
                        placeholder="+919876543210"
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">
                        Business Alert Email (Receives Inquiries &amp; Orders)
                      </label>
                      <input
                        type="email"
                        value={siteForm.businessAlertEmail || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, businessAlertEmail: e.target.value })}
                        placeholder="support@nexscanpro.com"
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 font-semibold">GST / Tax (%)</label>
                      <input
                        type="number"
                        value={siteForm.taxPercent}
                        onChange={(e) => setSiteForm({ ...siteForm, taxPercent: Number(e.target.value) })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                    </div>
                    <div className="flex items-end">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(siteForm.allowManualPayment)}
                          onChange={(e) =>
                            setSiteForm({ ...siteForm, allowManualPayment: e.target.checked })
                          }
                        />
                        <span>Allow Manual UTR Verification Fallback</span>
                      </label>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await saveSiteSettings(siteForm);
                        await logAudit({
                          actorUid,
                          actorEmail,
                          actorRole: roleLabel,
                          action: 'UPDATE_BRANDING_SETTINGS',
                          targetCollection: 'settings',
                          targetId: 'site',
                          summary: 'Updated brand identity, colors, and business alert contacts.',
                        });
                        await onReloadCatalog();
                        setBanner({ type: 'ok', text: 'Branding & alert settings saved.' });
                      } catch (err) {
                        setBanner({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Unable to save branding settings.',
                        });
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#246BFE] text-white text-xs font-semibold"
                  >
                    Save Branding Settings
                  </button>
                </div>
              )}

              {/* 16. ADMIN PROFILE, CHANGE PASSWORD & SECURITY PIN */}
              {mod === 'profile' && (
                <div className="grid lg:grid-cols-2 gap-6">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-5">
                    <div className="flex items-center gap-4">
                      <div className="w-14 h-14 rounded-full bg-[#246BFE]/20 border border-[#246BFE]/50 flex items-center justify-center text-lg font-bold text-[#00D9FF]">
                        {getInitials(userProfile?.displayName, actorEmail)}
                      </div>
                      <div>
                        <h2 className="text-base font-bold">{userProfile?.displayName || actorEmail}</h2>
                        <p className="text-xs text-slate-400">{actorEmail}</p>
                        <p className="text-xs text-[#00D9FF] font-semibold mt-0.5">{roleLabel}</p>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-slate-800 space-y-3 text-xs">
                      <h3 className="text-sm font-bold">Change Account Password</h3>
                      <input
                        type="password"
                        value={currentPw}
                        onChange={(e) => setCurrentPw(e.target.value)}
                        placeholder="Current password"
                        className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <input
                        type="password"
                        value={newPw}
                        onChange={(e) => setNewPw(e.target.value)}
                        placeholder="New password (min 6 characters)"
                        className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <input
                        type="password"
                        value={confirmPw}
                        onChange={(e) => setConfirmPw(e.target.value)}
                        placeholder="Confirm new password"
                        className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <button
                        type="button"
                        disabled={pwBusy}
                        onClick={async () => {
                          if (!currentPw || newPw.length < 6 || newPw !== confirmPw) {
                            setBanner({
                              type: 'err',
                              text: 'Enter your current password and matching 6+ character new passwords.',
                            });
                            return;
                          }
                          setPwBusy(true);
                          try {
                            await changeUserPassword(currentPw, newPw);
                            setCurrentPw('');
                            setNewPw('');
                            setConfirmPw('');
                            setBanner({ type: 'ok', text: 'Admin password updated successfully.' });
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to change password.',
                            });
                          } finally {
                            setPwBusy(false);
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-[#246BFE] text-white font-semibold disabled:opacity-50"
                      >
                        {pwBusy ? 'Updating...' : 'Update Password'}
                      </button>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4">
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-5 h-5 text-[#00D9FF]" />
                        <h2 className="text-base font-bold">Server Admin Security PIN</h2>
                      </div>
                      <p className="text-xs text-slate-400">
                        Configure an optional secondary server-side scrypt security PIN (`ADMIN_PASSCODE`) for high-privilege verification.
                      </p>
                      <div className="p-3 rounded-xl border border-slate-800 bg-[#080B12] text-xs space-y-1">
                        <p>
                          Server PIN Configured:{' '}
                          <span className="font-semibold text-[#00D9FF]">
                            {secStatus?.pinConfigured ? 'Yes' : 'Not Configured'}
                          </span>
                        </p>
                        <p>
                          Session Verified:{' '}
                          <span className="font-semibold">
                            {pinVerified ? 'Verified' : 'Not Verified'}
                          </span>
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          value={pinInput}
                          onChange={(e) => setPinInput(e.target.value)}
                          placeholder="Enter 6+ char Admin PIN"
                          className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                        {!secStatus?.pinConfigured ? (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await setupAdminPin(pinInput);
                              setPinInput('');
                              setBanner({
                                type: res.configured ? 'ok' : 'err',
                                text: res.configured ? 'Admin PIN configured.' : res.error || 'Setup failed.',
                              });
                              await loadWorkspace();
                            }}
                            className="px-4 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                          >
                            Set PIN
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await verifyAdminPin(pinInput);
                              setPinInput('');
                              setPinVerified(res.verified);
                              setBanner({
                                type: res.verified ? 'ok' : 'err',
                                text: res.verified ? 'Admin PIN verified.' : res.error || 'Invalid PIN.',
                              });
                            }}
                            className="px-4 py-2 rounded-lg bg-[#16C784] text-[#080B12] text-xs font-bold"
                          >
                            Verify PIN
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* OPERATIONS: PROJECTS */}
              {mod === 'projects' && (
                <div className="space-y-6">
                  {activeProject && (
                    <div className="rounded-2xl border border-[#246BFE]/40 bg-[#101827] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold">
                          Manage Project {activeProject.projectNumber} · {activeProject.title}
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveProject(null)}
                          className="text-xs text-slate-400"
                        >
                          Close
                        </button>
                      </div>
                      <p className="text-xs text-slate-300">{activeProject.description}</p>
                      {activeProjectFiles.length > 0 && (
                        <div className="flex flex-wrap gap-2 text-xs">
                          {activeProjectFiles.map((f) => (
                            <span key={f.id} className="px-2 py-1 rounded bg-[#080B12] border border-slate-800">
                              {f.fileName}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="grid sm:grid-cols-4 gap-3 text-xs">
                        <select
                          value={prjStatus}
                          onChange={(e) => setPrjStatus(e.target.value as ProjectStatus)}
                          className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                        >
                          {(
                            [
                              'Submitted',
                              'Under Review',
                              'Quotation Sent',
                              'Awaiting Payment',
                              'Confirmed',
                              'In Progress',
                              'Revision Requested',
                              'Completed',
                              'Cancelled',
                            ] as ProjectStatus[]
                          ).map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          value={prjQuote}
                          onChange={(e) => setPrjQuote(e.target.value)}
                          placeholder="Quotation INR"
                          className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                        <input
                          type="text"
                          value={prjDeadline}
                          onChange={(e) => setPrjDeadline(e.target.value)}
                          placeholder="Deadline"
                          className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                        <input
                          type="text"
                          value={prjStaff}
                          onChange={(e) => setPrjStaff(e.target.value)}
                          placeholder="Lead engineer"
                          className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                      </div>
                      <div className="flex gap-2 text-xs">
                        <input
                          type="text"
                          value={prjMilestoneTitle}
                          onChange={(e) => setPrjMilestoneTitle(e.target.value)}
                          placeholder="Add milestone title..."
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!prjMilestoneTitle.trim()) return;
                            setPrjMilestonesEdit([
                              ...prjMilestonesEdit,
                              {
                                id: makeId('ms'),
                                title: prjMilestoneTitle.trim(),
                                status: 'Pending',
                                dueDate: prjDeadline || 'TBD',
                              },
                            ]);
                            setPrjMilestoneTitle('');
                          }}
                          className="px-3 py-2 rounded-lg border border-slate-700 font-semibold"
                        >
                          Add Milestone
                        </button>
                      </div>
                      <input
                        type="url"
                        value={prjFinalUrl}
                        onChange={(e) => setPrjFinalUrl(e.target.value)}
                        placeholder="Staging / Delivery URL (https://...)"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await adminUpdateProject(activeProject.id, {
                            status: prjStatus,
                            quotationInr: Number(prjQuote) || 0,
                            deadline: prjDeadline,
                            assignedStaffName: prjStaff,
                            milestones: prjMilestonesEdit,
                            finalDeliveryUrls: isSafeHttpUrl(prjFinalUrl) ? [prjFinalUrl.trim()] : [],
                          });
                          setActiveProject(null);
                          await loadWorkspace();
                          setBanner({ type: 'ok', text: 'Project updated.' });
                        }}
                        className="px-4 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
                      >
                        Save Project
                      </button>
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-4">Project</th>
                          <th className="py-2 pr-4">Customer</th>
                          <th className="py-2 pr-4">Quote</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {projects.map((p) => (
                          <tr key={p.id}>
                            <td className="py-3 pr-4">
                              <p className="font-mono font-bold text-[#00D9FF]">{p.projectNumber}</p>
                              <p className="font-semibold">{p.title}</p>
                            </td>
                            <td className="py-3 pr-4">{p.userEmail || p.userName}</td>
                            <td className="py-3 pr-4 font-mono">{formatInr(p.quotationInr || 0)}</td>
                            <td className="py-3 pr-4 font-semibold">{p.status}</td>
                            <td className="py-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveProject(p);
                                  setPrjStatus(p.status);
                                  setPrjQuote(String(p.quotationInr || 0));
                                  setPrjDeadline(p.deadline || '');
                                  setPrjStaff(p.assignedStaffName || '');
                                  setPrjMilestonesEdit(p.milestones || []);
                                  setPrjFinalUrl((p.finalDeliveryUrls || [])[0] || '');
                                }}
                                className="text-[#00D9FF] font-semibold"
                              >
                                Manage
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* OPERATIONS: SOCIAL STUDIO */}
              {mod === 'social' && (
                <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4">
                  <h2 className="text-base font-bold">Social Media Studio ({socialList.length})</h2>
                  {socEditId && (
                    <div className="p-4 rounded-xl border border-[#246BFE]/40 bg-[#080B12] space-y-3 text-xs">
                      <select
                        value={socStatusEdit}
                        onChange={(e) => setSocStatusEdit(e.target.value as SocialRequest['status'])}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#101827]"
                      >
                        {(['Requested', 'In Design', 'Awaiting Approval', 'Approved', 'Changes Requested', 'Delivered'] as SocialRequest['status'][]).map(
                          (st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          )
                        )}
                      </select>
                      <textarea
                        rows={2}
                        value={socCaption}
                        onChange={(e) => setSocCaption(e.target.value)}
                        placeholder="Caption draft"
                        className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#101827]"
                      />
                      <input
                        type="url"
                        value={socAssetUrl}
                        onChange={(e) => setSocAssetUrl(e.target.value)}
                        placeholder="Creative asset URL"
                        className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#101827]"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await adminUpdateSocialRequest(socEditId, {
                              status: socStatusEdit,
                              captionDraft: socCaption,
                              assetUrl: isSafeHttpUrl(socAssetUrl) ? socAssetUrl.trim() : '',
                            });
                            setSocEditId('');
                            await loadWorkspace();
                          }}
                          className="px-4 py-2 rounded-lg bg-[#246BFE] text-white font-semibold"
                        >
                          Save Delivery
                        </button>
                        <button
                          type="button"
                          onClick={() => setSocEditId('')}
                          className="px-4 py-2 rounded-lg border border-slate-700 font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="divide-y divide-slate-800 text-xs">
                    {socialList.map((sr) => (
                      <div key={sr.id} className="py-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="font-bold">
                            {sr.platform} · {sr.title}
                          </p>
                          <p className="text-slate-400">
                            {sr.userName} · {sr.status}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSocEditId(sr.id);
                            setSocCaption(sr.captionDraft || '');
                            setSocAssetUrl(sr.assetUrl || '');
                            setSocStatusEdit(sr.status);
                          }}
                          className="text-[#00D9FF] font-semibold"
                        >
                          Edit
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* OPERATIONS: CATEGORIES */}
              {mod === 'categories' && (
                <div className="space-y-6 max-w-3xl">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-3 text-xs">
                    <h2 className="text-base font-bold">Add Service Category</h2>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={catName}
                        onChange={(e) => setCatName(e.target.value)}
                        placeholder="Category name"
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <input
                        type="text"
                        value={catDesc}
                        onChange={(e) => setCatDesc(e.target.value)}
                        placeholder="Description"
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!catName.trim()) return;
                          await adminSaveCategory({
                            id: makeId('cat'),
                            name: catName.trim(),
                            slug: catName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-'),
                            description: catDesc.trim(),
                            sortOrder: categories.length + 1,
                            active: true,
                          });
                          setCatName('');
                          setCatDesc('');
                          await onReloadCatalog();
                        }}
                        className="px-4 py-2 rounded-lg bg-[#246BFE] text-white font-semibold"
                      >
                        Add Category
                      </button>
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] divide-y divide-slate-800 text-xs">
                    {categories.map((c) => (
                      <div key={c.id} className="p-4 flex items-center justify-between">
                        <div>
                          <p className="font-bold">{c.name}</p>
                          <p className="text-slate-400">{c.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminSaveCategory({ ...c, active: !c.active });
                            await onReloadCatalog();
                          }}
                          className="text-[#00D9FF] font-semibold"
                        >
                          {c.active ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* OPERATIONS: COUPONS */}
              {mod === 'coupons' && (
                <div className="space-y-6 max-w-4xl">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-3 text-xs">
                    <h2 className="text-base font-bold">Create Promo Coupon</h2>
                    <div className="grid sm:grid-cols-6 gap-2">
                      <input
                        type="text"
                        value={cpnCode}
                        onChange={(e) => setCpnCode(e.target.value)}
                        placeholder="CODE"
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12] uppercase"
                      />
                      <select
                        value={cpnType}
                        onChange={(e) => setCpnType(e.target.value as 'percent' | 'fixed')}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        <option value="percent">% Off</option>
                        <option value="fixed">Flat INR</option>
                      </select>
                      <input
                        type="number"
                        value={cpnValue}
                        onChange={(e) => setCpnValue(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <input
                        type="number"
                        value={cpnMin}
                        onChange={(e) => setCpnMin(e.target.value)}
                        placeholder="Min INR"
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <input
                        type="number"
                        value={cpnMaxUses}
                        onChange={(e) => setCpnMaxUses(e.target.value)}
                        placeholder="Max uses"
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!cpnCode.trim()) return;
                          await adminSaveCoupon({
                            id: makeId('cpn'),
                            code: cpnCode,
                            discountType: cpnType,
                            discountValue: Number(cpnValue) || 10,
                            minOrderInr: Number(cpnMin) || 0,
                            maxUses: Number(cpnMaxUses) || 100,
                            usedCount: 0,
                            active: true,
                          });
                          setCpnCode('');
                          await loadWorkspace();
                        }}
                        className="px-4 py-2 rounded-lg bg-[#246BFE] text-white font-semibold"
                      >
                        Create
                      </button>
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] divide-y divide-slate-800 text-xs">
                    {coupons.map((c) => (
                      <div key={c.id} className="p-4 flex items-center justify-between">
                        <span>
                          <strong className="font-mono">{c.code}</strong> ·{' '}
                          {c.discountType === 'percent' ? `${c.discountValue}%` : formatInr(c.discountValue)} off ·
                          Used {c.usedCount}/{c.maxUses}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminSaveCoupon({ ...c, active: !c.active });
                            await loadWorkspace();
                          }}
                          className="text-[#00D9FF] font-semibold"
                        >
                          {c.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* OPERATIONS: TEAM & ROLES */}
              {mod === 'team' && (
                <div className="space-y-6 max-w-4xl">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-3 text-xs">
                    <h2 className="text-base font-bold">Assign Staff / Admin Role</h2>
                    <div className="grid sm:grid-cols-4 gap-2">
                      <select
                        value={stfUid}
                        onChange={(e) => {
                          const u = users.find((x) => x.uid === e.target.value);
                          setStfUid(e.target.value);
                          if (u) {
                            setStfEmail(u.email);
                            setStfName(u.displayName);
                          }
                        }}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        <option value="">Select user...</option>
                        {users.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} ({u.email})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={stfName}
                        onChange={(e) => setStfName(e.target.value)}
                        placeholder="Name"
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      />
                      <select
                        value={stfRole}
                        onChange={(e) => setStfRole(e.target.value as StaffRole)}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                      >
                        {(['Super Admin', 'Admin', 'Manager', 'Service Staff', 'Support Staff'] as StaffRole[]).map(
                          (r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          )
                        )}
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!stfUid || !stfEmail) return;
                          await adminSaveStaff({
                            uid: stfUid,
                            email: stfEmail,
                            name: stfName || stfEmail,
                            role: stfRole,
                            permissions: STAFF_ROLE_PERMISSIONS[stfRole],
                            status: 'active',
                          });
                          await loadWorkspace();
                        }}
                        className="px-4 py-2 rounded-lg bg-[#246BFE] text-white font-semibold"
                      >
                        Save Role
                      </button>
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-2 text-xs">
                    <h3 className="text-sm font-bold mb-2">Active Admins &amp; Staff</h3>
                    {adminList.map((a) => (
                      <div key={a.uid} className="flex justify-between py-2 border-b border-slate-800">
                        <span>
                          {a.name} ({a.email})
                        </span>
                        <span className="font-semibold text-[#00D9FF]">
                          {a.role} · {a.status}
                        </span>
                      </div>
                    ))}
                    {staffList.map((s) => (
                      <div key={s.uid} className="flex justify-between py-2 border-b border-slate-800">
                        <span>
                          {s.name} ({s.email})
                        </span>
                        <span className="font-semibold">
                          {s.role} · {s.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* OPERATIONS: IN-APP BROADCAST */}
              {mod === 'notifications' && (
                <div className="grid lg:grid-cols-2 gap-6">
                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-3 text-xs">
                    <h2 className="text-base font-bold">Send In-App Customer Notification</h2>
                    <select
                      value={ntfUid}
                      onChange={(e) => setNtfUid(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                    >
                      <option value="">Select customer...</option>
                      {users.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName} ({u.email})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={ntfTitle}
                      onChange={(e) => setNtfTitle(e.target.value)}
                      placeholder="Notification title"
                      className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                    />
                    <textarea
                      rows={3}
                      value={ntfBody}
                      onChange={(e) => setNtfBody(e.target.value)}
                      placeholder="Message..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!ntfUid || !ntfTitle.trim()) return;
                        await createNotification({
                          recipientUid: ntfUid,
                          recipientRole: 'customer',
                          title: ntfTitle,
                          body: ntfBody,
                          category: 'announcement',
                        });
                        setNtfTitle('');
                        setNtfBody('');
                        await loadWorkspace();
                        setBanner({ type: 'ok', text: 'In-app notification sent.' });
                      }}
                      className="px-4 py-2 rounded-lg bg-[#246BFE] text-white font-semibold"
                    >
                      Send Notification
                    </button>
                  </div>

                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-3">
                    <h3 className="text-sm font-bold">Recent System Notifications ({allNotifications.length})</h3>
                    <div className="divide-y divide-slate-800 text-xs max-h-80 overflow-y-auto">
                      {allNotifications.slice(0, 20).map((n) => (
                        <div key={n.id} className="py-2.5">
                          <p className="font-semibold">{n.title}</p>
                          <p className="text-slate-400">{n.body}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* OPERATIONS: BACKUPS & CLOUDFLARE / ZIP EXPORT */}
              {mod === 'backups' && (
                <div className="space-y-6">
                  <div className="grid sm:grid-cols-3 gap-4">
                    <div className="rounded-2xl border border-slate-800 bg-[#101827] p-5 space-y-1">
                      <p className="text-xs text-slate-400">PostgreSQL Persistence</p>
                      <p className={`text-lg font-extrabold ${pgStats?.configured ? 'text-[#16C784]' : 'text-amber-400'}`}>
                        {pgStats?.configured ? 'Connected' : 'Not Configured'}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-800 bg-[#101827] p-5 space-y-1">
                      <p className="text-xs text-slate-400">Stored PostgreSQL Rows</p>
                      <p className="text-lg font-extrabold font-mono">
                        {Object.values(pgStats?.counts || {}).reduce((a, b) => a + b, 0)} Rows
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-800 bg-[#101827] p-5 space-y-1">
                      <p className="text-xs text-slate-400">Production ZIP</p>
                      <p className="text-lg font-extrabold text-[#00D9FF]">Secret-Free Export</p>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4">
                    <h2 className="text-base font-bold">Database Sync, Snapshots &amp; ZIP Download</h2>
                    <div className="grid sm:grid-cols-3 gap-3 text-xs">
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={async () => {
                          setBackupBusy(true);
                          try {
                            const snapshot = await adminFetchFullExportSnapshot();
                            const res = await adminSyncAllToPostgres(snapshot);
                            setBanner({
                              type: res.synced ? 'ok' : 'err',
                              text: res.synced
                                ? `Mirrored ${res.syncedCount || 0} records to PostgreSQL.`
                                : res.error || 'Sync failed.',
                            });
                            await loadWorkspace();
                          } finally {
                            setBackupBusy(false);
                          }
                        }}
                        className="px-4 py-3 rounded-xl bg-[#246BFE] text-white font-semibold flex items-center justify-center gap-2"
                      >
                        <RefreshCw className="w-4 h-4" />
                        <span>Sync Firestore to PostgreSQL</span>
                      </button>
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={async () => {
                          setBackupBusy(true);
                          try {
                            const res = await adminCreatePostgresBackup();
                            setBanner({
                              type: res.backupId ? 'ok' : 'err',
                              text: res.backupId
                                ? `Created backup ${res.backupId}.`
                                : res.error || 'Backup creation failed.',
                            });
                            await loadWorkspace();
                          } finally {
                            setBackupBusy(false);
                          }
                        }}
                        className="px-4 py-3 rounded-xl bg-[#16C784] text-[#080B12] font-bold flex items-center justify-center gap-2"
                      >
                        <Database className="w-4 h-4" />
                        <span>Create Snapshot Now</span>
                      </button>
                      <button
                        type="button"
                        disabled={zipBusy}
                        onClick={async () => {
                          setZipBusy(true);
                          try {
                            await adminDownloadProjectZip();
                            setBanner({ type: 'ok', text: 'Downloaded nexscan-pro-production.zip.' });
                          } finally {
                            setZipBusy(false);
                          }
                        }}
                        className="px-4 py-3 rounded-xl border border-[#00D9FF]/50 text-[#00D9FF] font-semibold flex items-center justify-center gap-2"
                      >
                        <Download className="w-4 h-4" />
                        <span>{zipBusy ? 'Building ZIP...' : 'Download Production ZIP'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid lg:grid-cols-2 gap-6 text-xs">
                    <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-3">
                      <h3 className="text-sm font-bold">Saved Snapshots</h3>
                      {(pgStats?.backups || []).map((b) => (
                        <div key={b.id} className="flex items-center justify-between py-2 border-b border-slate-800">
                          <div>
                            <p className="font-mono font-bold">{b.id}</p>
                            <p className="text-slate-400">
                              {b.recordCount} records · {formatDateTime(b.createdAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => adminDownloadPostgresBackup(b.id)}
                            className="px-2.5 py-1 rounded border border-slate-700 font-semibold"
                          >
                            JSON
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-3">
                      <h3 className="text-sm font-bold">Non-Destructive Restore &amp; Webhook URL</h3>
                      <input
                        type="file"
                        accept="application/json,.json"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          const parsed = JSON.parse(await file.text()) as unknown;
                          const res = await adminRestorePostgresBackup(parsed);
                          setBanner({
                            type: res.restored ? 'ok' : 'err',
                            text: res.restored
                              ? `Merged ${res.syncedCount || 0} records into PostgreSQL.`
                              : res.error || 'Restore failed.',
                          });
                          await loadWorkspace();
                        }}
                        className="block w-full file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#246BFE] file:text-white file:font-semibold"
                      />
                      <div className="flex items-center gap-2 pt-2">
                        <code className="flex-1 px-3 py-2 rounded-lg bg-[#080B12] border border-slate-800 font-mono truncate">
                          {intStatus?.urls?.webhookUrl ||
                            (typeof window !== 'undefined'
                              ? `${window.location.origin}/api/razorpay/webhook`
                              : '/api/razorpay/webhook')}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            const target =
                              intStatus?.urls?.webhookUrl ||
                              (typeof window !== 'undefined'
                                ? `${window.location.origin}/api/razorpay/webhook`
                                : '');
                            if (target && navigator.clipboard) {
                              navigator.clipboard.writeText(target).catch(() => {});
                              setBanner({ type: 'ok', text: 'Webhook URL copied.' });
                            }
                          }}
                          className="p-2 rounded-lg border border-slate-700"
                          aria-label="Copy webhook URL"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* OPERATIONS: AUDIT LOGS */}
              {mod === 'audit_logs' && (
                <div className="rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4 overflow-x-auto">
                  <h2 className="text-base font-bold">Immutable Security Audit Logs ({auditLogs.length})</h2>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="py-2 pr-4">Timestamp</th>
                        <th className="py-2 pr-4">Actor</th>
                        <th className="py-2 pr-4">Action</th>
                        <th className="py-2">Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {auditLogs.slice((auditPage - 1) * 15, auditPage * 15).map((log) => (
                        <tr key={log.id}>
                          <td className="py-2.5 pr-4 text-slate-400">{formatDateTime(log.createdAt)}</td>
                          <td className="py-2.5 pr-4">{log.actorEmail}</td>
                          <td className="py-2.5 pr-4 font-mono text-[#00D9FF]">{log.action}</td>
                          <td className="py-2.5">{log.summary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <PaginationBar
                    total={auditLogs.length}
                    page={auditPage}
                    pageSize={15}
                    onPageChange={setAuditPage}
                  />
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* SERVICE REQUEST / ORDER DETAIL INSPECTOR MODAL */}
      {activeOrder && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="max-w-2xl w-full rounded-2xl border border-slate-700 bg-[#101827] p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold font-['Plus_Jakarta_Sans']">
                  Request {activeOrder.orderNumber} · {activeOrder.serviceName}
                </h3>
                <p className="text-xs text-slate-400">
                  {activeOrder.userName} ({activeOrder.userEmail}) · Phone:{' '}
                  {activeOrder.customerPhone || 'Not provided'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveOrder(null)}
                className="p-1.5 rounded-lg border border-slate-700 text-slate-300"
                aria-label="Close request inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-[#080B12] border border-slate-800 text-xs space-y-2">
              <p className="font-semibold text-[#00D9FF]">Customer Instructions</p>
              <p className="text-slate-200 whitespace-pre-wrap">{activeOrder.requirements}</p>
              {isSafeHttpUrl(activeOrder.referenceLinks) && (
                <p className="text-slate-400">
                  Reference Link:{' '}
                  <a
                    href={activeOrder.referenceLinks}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#00D9FF] underline"
                  >
                    {activeOrder.referenceLinks}
                  </a>
                </p>
              )}
              {activeOrderFiles.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {activeOrderFiles.map((f) => (
                    <a
                      key={f.id}
                      href={isSafeHttpUrl(f.downloadUrl) ? f.downloadUrl : '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1 rounded border border-slate-700 text-[#00D9FF]"
                    >
                      {f.fileName}
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-400">Request Status</label>
                <select
                  value={ordStatus}
                  onChange={(e) => setOrdStatus(e.target.value as OrderStatus)}
                  className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                >
                  {(
                    [
                      'Submitted',
                      'Under Review',
                      'Quotation Sent',
                      'Awaiting Payment',
                      'Confirmed',
                      'Assigned',
                      'In Progress',
                      'Waiting for Customer',
                      'Revision Requested',
                      'Completed',
                      'Cancelled',
                      'Refunded',
                    ] as OrderStatus[]
                  ).map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">Payment Status</label>
                <select
                  value={ordPaymentStatus}
                  onChange={(e) =>
                    setOrdPaymentStatus(e.target.value as 'pending' | 'paid' | 'failed' | 'refunded')
                  }
                  className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                >
                  <option value="pending">Pending</option>
                  <option value="paid">Paid</option>
                  <option value="failed">Failed</option>
                  <option value="refunded">Refunded</option>
                </select>
              </div>
              <div>
                <label className="text-slate-400">Quotation / Price (INR)</label>
                <input
                  type="number"
                  value={ordQuote}
                  onChange={(e) => setOrdQuote(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                />
              </div>
              <div>
                <label className="text-slate-400">Assigned Staff</label>
                <input
                  type="text"
                  value={ordStaffName}
                  onChange={(e) => setOrdStaffName(e.target.value)}
                  placeholder="Assignee name"
                  className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                />
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400">Admin Internal Notes (Private)</label>
                <textarea
                  rows={2}
                  value={ordInternalNotes}
                  onChange={(e) => setOrdInternalNotes(e.target.value)}
                  placeholder="Internal notes visible only to NEXSCAN PRO staff..."
                  className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                />
              </div>
              <div>
                <label className="text-slate-400">Customer Deliverable Notes</label>
                <textarea
                  rows={2}
                  value={ordDelivNotes}
                  onChange={(e) => setOrdDelivNotes(e.target.value)}
                  placeholder="Delivery summary shared with customer..."
                  className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                />
              </div>
              <div>
                <label className="text-slate-400">Deliverable File / Preview URL (https://...)</label>
                <input
                  type="url"
                  value={ordDelivUrl}
                  onChange={(e) => setOrdDelivUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-700 bg-[#080B12]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveOrder(null)}
                className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const nextDeliverables = isSafeHttpUrl(ordDelivUrl) ? [ordDelivUrl.trim()] : [];
                    await adminUpdateOrder(activeOrder.id, {
                      status: ordStatus,
                      paymentStatus: ordPaymentStatus,
                      quotationInr: Number(ordQuote) || activeOrder.quotationInr || 0,
                      assignedStaffName: ordStaffName.trim(),
                      internalNotes: ordInternalNotes.trim(),
                      deliverableNotes: ordDelivNotes.trim(),
                      deliverableUrls: nextDeliverables,
                    });
                    await createNotification({
                      recipientUid: activeOrder.userId,
                      recipientRole: 'customer',
                      title: `Request ${activeOrder.orderNumber} Updated: ${ordStatus}`,
                      body: ordDelivNotes.trim() || `Your request for ${activeOrder.serviceName} is now ${ordStatus}.`,
                      category: 'order',
                    });
                    const cust = users.find((u) => u.uid === activeOrder.userId);
                    const msgBody = `Hi ${activeOrder.userName || 'Customer'}, your NEXSCAN PRO request ${activeOrder.orderNumber} (${activeOrder.serviceName}) status is now: ${ordStatus}. ${ordDelivNotes.trim()}`.trim();
                    const res = await dispatchNotification({
                      recipientEmail: activeOrder.userEmail || cust?.email,
                      recipientPhone: activeOrder.customerPhone || cust?.phone,
                      whatsappConsent: Boolean(cust?.whatsappConsent || activeOrder.customerPhone),
                      subject: `NEXSCAN PRO Request ${activeOrder.orderNumber}: ${ordStatus}`,
                      body: msgBody,
                      templateName: 'order_update',
                    });
                    if (res?.email && (activeOrder.userEmail || cust?.email)) {
                      await logNotificationDispatch({
                        channel: 'email',
                        recipient: activeOrder.userEmail || cust?.email || '',
                        recipientName: activeOrder.userName,
                        recipientRole: 'customer',
                        templateName: 'order_update',
                        subject: `NEXSCAN PRO Request ${activeOrder.orderNumber}: ${ordStatus}`,
                        body: msgBody,
                        status: res.email.sent ? 'Sent' : res.email.configured === false ? 'Not Configured' : 'Failed',
                        errorMessage: res.email.error || '',
                        referenceType: 'order',
                        referenceId: activeOrder.id,
                      });
                    }
                    if (res?.whatsapp && (activeOrder.customerPhone || cust?.phone)) {
                      await logNotificationDispatch({
                        channel: 'whatsapp',
                        recipient: activeOrder.customerPhone || cust?.phone || '',
                        recipientName: activeOrder.userName,
                        recipientRole: 'customer',
                        templateName: 'order_update',
                        body: msgBody,
                        status: res.whatsapp.sent ? 'Sent' : res.whatsapp.configured === false ? 'Not Configured' : 'Failed',
                        errorMessage: res.whatsapp.error || '',
                        referenceType: 'order',
                        referenceId: activeOrder.id,
                      });
                    }
                    await logAudit({
                      actorUid,
                      actorEmail,
                      actorRole: roleLabel,
                      action: 'UPDATE_SERVICE_REQUEST',
                      targetCollection: 'orders',
                      targetId: activeOrder.id,
                      summary: `Updated ${activeOrder.orderNumber} -> ${ordStatus} (${ordPaymentStatus})`,
                    });
                    setActiveOrder(null);
                    await loadWorkspace();
                    setBanner({ type: 'ok', text: `Updated ${activeOrder.orderNumber} and notified customer.` });
                  } catch (err) {
                    setBanner({
                      type: 'err',
                      text: err instanceof Error ? err.message : 'Unable to save request updates.',
                    });
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#246BFE] text-white text-xs font-semibold"
              >
                Save &amp; Notify Customer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOMER 360 DETAIL MODAL */}
      {inspectCustomer && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="max-w-2xl w-full rounded-2xl border border-slate-700 bg-[#101827] p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-[#246BFE]/20 border border-[#246BFE]/40 flex items-center justify-center font-bold text-[#00D9FF]">
                  {getInitials(inspectCustomer.displayName, inspectCustomer.email)}
                </div>
                <div>
                  <h3 className="text-base font-bold">{inspectCustomer.displayName}</h3>
                  <p className="text-xs text-slate-400">
                    {inspectCustomer.email} · {inspectCustomer.phone || 'No phone'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectCustomer(null)}
                className="p-1.5 rounded-lg border border-slate-700 text-slate-300"
                aria-label="Close customer profile"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const cMems = memberships.filter((m) => m.userId === inspectCustomer.uid);
              const cOrds = orders.filter((o) => o.userId === inspectCustomer.uid);
              const cTxns = transactions.filter((t) => t.userId === inspectCustomer.uid);
              return (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-[#080B12] border border-slate-800">
                      <p className="text-slate-400">Memberships</p>
                      <p className="text-base font-bold font-mono mt-1">{cMems.length}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#080B12] border border-slate-800">
                      <p className="text-slate-400">Service Requests</p>
                      <p className="text-base font-bold font-mono mt-1">{cOrds.length}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#080B12] border border-slate-800">
                      <p className="text-slate-400">Verified Spend</p>
                      <p className="text-base font-bold font-mono text-[#16C784] mt-1">
                        {formatInr(
                          cTxns
                            .filter((t) => t.status === 'verified')
                            .reduce((s, t) => s + (t.amountInr || 0), 0)
                        )}
                      </p>
                    </div>
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-300 mb-2">Recent Service Requests</h4>
                    <div className="divide-y divide-slate-800 bg-[#080B12] rounded-xl border border-slate-800 px-3">
                      {cOrds.slice(0, 5).map((o) => (
                        <div key={o.id} className="py-2 flex justify-between">
                          <span>
                            {o.orderNumber} · {o.serviceName}
                          </span>
                          <span className="text-[#00D9FF]">{o.status}</span>
                        </div>
                      ))}
                      {cOrds.length === 0 && (
                        <p className="py-3 text-slate-400">No service requests yet.</p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
