import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Layers,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Moon,
  Phone,
  ShieldCheck,
  Smartphone,
  Star,
  Sun,
  X,
} from 'lucide-react';
import heroShowcaseImg from '../assets/images/nexscan_hero_showcase_1797099970803.jpg';
import { useAuth } from './AuthContext';
import { BrandMark } from './BrandMark';
import { submitContactInquiry } from '../lib/api';
import { formatInr } from '../lib/firebase';
import type {
  BillingCycle,
  MembershipPlan,
  ServiceCategory,
  ServiceItem,
  ServiceReview,
  SiteSettings,
} from '../types/domain';

export type PublicPage =
  | 'home'
  | 'about'
  | 'services'
  | 'plans'
  | 'pricing'
  | 'contact'
  | 'faq'
  | 'terms'
  | 'privacy'
  | 'refund'
  | 'login'
  | 'register';

function billingUnitLabel(cycle: BillingCycle): string {
  switch (cycle) {
    case 'quarterly':
      return 'quarter';
    case 'half_yearly':
      return '6 months';
    case 'yearly':
      return 'year';
    default:
      return 'month';
  }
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

export function PublicWebsite({
  page,
  setPage,
  settings,
  plans,
  categories,
  services,
  reviews,
  theme,
  toggleTheme,
  onSelectPlan,
  onSelectService,
  onGoPortal,
}: {
  page: PublicPage;
  setPage: (p: PublicPage) => void;
  settings: SiteSettings;
  plans: MembershipPlan[];
  categories: ServiceCategory[];
  services: ServiceItem[];
  reviews: ServiceReview[];
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  onSelectPlan: (plan: MembershipPlan) => void;
  onSelectService: (svc: ServiceItem) => void;
  onGoPortal: () => void;
}) {
  const {
    firebaseUser,
    isStaff,
    signInGoogle,
    loginWithEmail,
    registerWithEmail,
    requestPasswordReset,
  } = useAuth();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [serviceQuery, setServiceQuery] = useState('');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [billingFilter, setBillingFilter] = useState<'all' | BillingCycle>('all');

  // Auth form states
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Contact form state
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactMsg, setContactMsg] = useState('');
  const [contactBusy, setContactBusy] = useState(false);
  const [contactNotice, setContactNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const navigate = (next: PublicPage) => {
    setPage(next);
    setMobileMenuOpen(false);
    setAuthError('');
    setAuthNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeServices = services.filter((s) => s.active);
  const featuredServices = (() => {
    const ids = settings.featuredServiceIds || [];
    const matched = ids
      .map((id) => activeServices.find((s) => s.id === id))
      .filter((s): s is ServiceItem => Boolean(s));
    return matched.length > 0 ? matched.slice(0, 6) : activeServices.slice(0, 6);
  })();

  const filteredServices = activeServices.filter((s) => {
    const matchesCat = selectedCat === 'all' || s.categoryId === selectedCat;
    const q = serviceQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.categoryName.toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  const activePlans = plans.filter((p) => p.active);
  const lowestPlan = activePlans[0];

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInGoogle();
      onGoPortal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Domain "${host}" is not authorized in Firebase Authentication yet. Add "${host}" under Firebase Console -> Authentication -> Settings -> Authorized domains.`
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      await loginWithEmail(authEmail, authPassword);
      onGoPortal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed.';
      if (msg.includes('operation-not-allowed')) {
        setAuthError(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password). Use "Continue with Google" below or enable Email/Password.'
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!authName.trim() || !authEmail.trim() || authPassword.length < 6) {
      setAuthError('Enter your full name, valid email, and a password of at least 6 characters.');
      return;
    }
    setAuthLoading(true);
    try {
      await registerWithEmail({
        name: authName,
        email: authEmail,
        password: authPassword,
        phone: authPhone,
      });
      setAuthNotice('Account created and verification email sent.');
      onGoPortal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      if (msg.includes('operation-not-allowed')) {
        setAuthError(
          'Email/Password registration requires enabling Email/Password sign-in in Firebase Console. You can sign in immediately with Google below.'
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setAuthError('');
    setAuthNotice('');
    if (!authEmail.trim()) {
      setAuthError('Enter your email address first to receive a password reset link.');
      return;
    }
    try {
      await requestPasswordReset(authEmail);
      setAuthNotice('Password reset link sent to your email address.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not send reset email.');
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !contactEmail.includes('@') || !contactMsg.trim()) {
      setContactNotice({ type: 'err', text: 'Enter your name, valid email address, and message.' });
      return;
    }
    setContactBusy(true);
    setContactNotice(null);
    try {
      const resp = await submitContactInquiry({
        name: contactName.trim(),
        email: contactEmail.trim(),
        phone: contactPhone.trim(),
        message: contactMsg.trim(),
        businessEmail: settings.businessAlertEmail || settings.contactEmail,
        businessWhatsapp: settings.businessAlertWhatsapp || settings.whatsappNumber,
      });
      if (resp.error) {
        setContactNotice({ type: 'err', text: resp.error });
      } else {
        const emailNote = resp.email?.sent
          ? 'Email dispatched to our support desk.'
          : 'Inquiry saved; configure Resend/WhatsApp server credentials for instant automated alerts.';
        setContactNotice({
          type: 'ok',
          text: `Thank you, ${contactName.trim()}. ${emailNote}`,
        });
        setContactName('');
        setContactEmail('');
        setContactPhone('');
        setContactMsg('');
      }
    } catch (err) {
      setContactNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to send inquiry right now.',
      });
    } finally {
      setContactBusy(false);
    }
  };

  const socialItems = [
    { label: 'Instagram', url: settings.socialLinks?.instagram },
    { label: 'LinkedIn', url: settings.socialLinks?.linkedin },
    { label: 'YouTube', url: settings.socialLinks?.youtube },
    { label: 'X', url: settings.socialLinks?.x },
  ].filter((s) => isSafeHttpUrl(s.url));

  const renderPlanCard = (plan: MembershipPlan) => {
    const highlighted = plan.billingCycle === 'quarterly' || plan.id === 'quarterly';
    return (
      <div
        key={plan.id}
        className={`rounded-2xl border p-6 flex flex-col justify-between space-y-6 transition-colors ${
          highlighted
            ? 'border-[#246BFE] dark:border-[#00D9FF]/60 bg-white dark:bg-[#101827]'
            : 'border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#101827]'
        }`}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-bold tracking-tight text-slate-900 dark:text-white text-sm">
              {plan.name}
            </span>
            <span className="font-mono text-[#246BFE] dark:text-[#00D9FF]">{plan.durationDays}d</span>
          </div>
          <div>
            <span className="text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatInr(plan.priceInr)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {' '}
              / {billingUnitLabel(plan.billingCycle)}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {plan.description}
          </p>
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Duration</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {plan.durationDays} Days
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Revisions</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                Up to {plan.revisionLimit}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Support SLA</span>
              <span className="font-semibold text-[#246BFE] dark:text-[#00D9FF]">
                {plan.supportPriority}
              </span>
            </div>
          </div>
          {plan.includedServices && plan.includedServices.length > 0 && (
            <ul className="space-y-2 pt-2 text-xs text-slate-600 dark:text-slate-300">
              {plan.includedServices.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-[#16C784] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          onClick={() => onSelectPlan(plan)}
          className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold transition-colors ${
            highlighted
              ? 'bg-[#246BFE] hover:bg-blue-500 text-white'
              : 'border border-slate-300 dark:border-slate-700 hover:bg-[#246BFE] hover:text-white hover:border-[#246BFE] text-slate-900 dark:text-white'
          }`}
        >
          Subscribe to {plan.name}
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#080B12] dark:text-white">
      {/* Top Bar Contract: 3 clean zones separated cleanly */}
      <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#080B12]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: BrandMark */}
          <button type="button" onClick={() => navigate('home')} className="shrink-0">
            <BrandMark settings={settings} compact />
          </button>

          {/* Zone 2: 5 clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            {(
              [
                ['services', 'Services'],
                ['plans', 'Plans'],
                ['pricing', 'Pricing'],
                ['about', 'About'],
                ['contact', 'Contact'],
              ] as [PublicPage, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => navigate(key)}
                className={`whitespace-nowrap shrink-0 hover:text-slate-900 dark:hover:text-white transition-colors ${
                  page === key ? 'text-[#246BFE] dark:text-[#00D9FF] font-semibold' : ''
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Primary CTA + Mobile Trigger */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => (firebaseUser ? onGoPortal() : navigate('login'))}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] hover:bg-blue-500 text-white whitespace-nowrap shrink-0 transition-colors"
            >
              {firebaseUser ? (isStaff ? 'Admin Workspace' : 'Member Portal') : 'Member Login'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] px-4 py-4 space-y-1.5">
            {(
              [
                ['home', 'Home'],
                ['services', 'Services'],
                ['plans', 'Membership Plans'],
                ['pricing', 'Pricing'],
                ['about', 'About Us'],
                ['faq', 'FAQ'],
                ['contact', 'Contact Us'],
                ['login', 'Member Login'],
                ['register', 'Create Account'],
              ] as [PublicPage, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => navigate(key)}
                className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="flex-1">
        {page === 'home' && (
          <>
            {/* Hero Section */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-16 lg:pt-18 lg:pb-20">
              <div className="grid lg:grid-cols-12 gap-10 items-center">
                <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                  <p className="text-xs sm:text-sm font-semibold tracking-wide text-[#246BFE] dark:text-[#00D9FF]">
                    {settings.tagline || 'Professional Digital Services CRM & Membership Platform'}
                  </p>
                  <h1
                    className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.1] font-['Plus_Jakarta_Sans']"
                    style={{ textWrap: 'balance' }}
                  >
                    {settings.heroTitle}
                  </h1>
                  <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
                    {settings.heroSubtitle}
                  </p>
                  <div className="flex flex-wrap items-center gap-3.5 pt-2">
                    <button
                      type="button"
                      onClick={() => navigate('services')}
                      className="px-6 py-3 rounded-xl bg-[#246BFE] hover:bg-blue-500 text-white font-semibold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      Explore Services
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('plans')}
                      className="px-6 py-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-[#101827] text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      Membership Plans
                    </button>
                  </div>
                </div>

                {/* Right Dark Multi-Device Product Showcase */}
                <div className="lg:col-span-6">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#080B12] overflow-hidden shadow-2xl">
                    <img
                      src={heroShowcaseImg}
                      alt="NEXSCAN PRO Dark CRM Dashboard Preview"
                      className="w-full aspect-video object-cover"
                    />
                    <div className="p-4 sm:p-5 bg-white dark:bg-[#101827] border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-3 text-center">
                      <div>
                        <p className="text-lg font-extrabold font-mono tabular-nums text-[#246BFE] dark:text-[#00D9FF]">
                          {activeServices.length}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Digital Services</p>
                      </div>
                      <div>
                        <p className="text-lg font-extrabold font-mono tabular-nums text-[#16C784]">
                          Razorpay
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Server-Verified</p>
                      </div>
                      <div>
                        <p className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                          WhatsApp
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Cloud CRM Alerts</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 4-column Platform KPI Summary Strip */}
              <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Time-Based Access</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-slate-900 dark:text-white">
                    {lowestPlan ? `${formatInr(lowestPlan.priceInr)}/mo` : '₹499/mo'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Monthly to Yearly duration plans
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Catalog Pricing</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-slate-900 dark:text-white">
                    INR Native
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Starting from ₹249 per deliverable
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Payment Security</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#16C784]">
                    HMAC-256
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Backend signature verification
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Request Alerts</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#246BFE] dark:text-[#00D9FF]">
                    Real-Time
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    WhatsApp Business &amp; Resend Email
                  </p>
                </div>
              </div>
            </section>

            {/* Featured Services */}
            <section className="border-t border-slate-200 dark:border-slate-800/80 py-16">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
                      Featured Digital Services
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                      Transparent INR deliverables with upfront turnarounds and verified Razorpay request confirmation.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('services')}
                    className="text-sm font-semibold text-[#246BFE] dark:text-[#00D9FF] hover:underline whitespace-nowrap"
                  >
                    View all {activeServices.length} services
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {featuredServices.map((svc) => (
                    <div
                      key={svc.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 flex flex-col justify-between space-y-5"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-[#246BFE] dark:text-[#00D9FF]">
                            {svc.categoryName}
                          </span>
                          <span className="font-mono tabular-nums inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {svc.deliveryDays}d
                          </span>
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">{svc.name}</h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                          {svc.description}
                        </p>
                      </div>
                      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                            {formatInr(svc.priceInr)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Up to {svc.revisionLimit} revisions
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectService(svc)}
                          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] hover:bg-blue-500 text-white whitespace-nowrap transition-colors"
                        >
                          Request Service
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Membership Plans */}
            <section className="border-t border-slate-200 dark:border-slate-800/80 py-16">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
                      Time-Based Membership Plans
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                      Pure time-based subscriptions with clear start and expiry dates—zero tokens, points, or hidden expiry traps.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('pricing')}
                    className="text-sm font-semibold text-[#246BFE] dark:text-[#00D9FF] hover:underline whitespace-nowrap"
                  >
                    Compare plan durations
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {activePlans.map(renderPlanCard)}
                </div>
              </div>
            </section>

            {/* How It Works */}
            <section className="border-t border-slate-200 dark:border-slate-800/80 py-16">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
                <div className="max-w-2xl">
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
                    How {settings.siteName || 'NEXSCAN PRO'} Works
                  </h2>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-2">
                    Every membership, service order, Razorpay payment, and delivery update stays synchronized inside your portal.
                  </p>
                </div>
                <div className="grid md:grid-cols-3 gap-6">
                  {(settings.howItWorksSteps || []).map((item) => (
                    <div
                      key={item.step}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-2.5"
                    >
                      <span className="text-xs font-mono font-bold text-[#246BFE] dark:text-[#00D9FF]">
                        {item.step}
                      </span>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">{item.title}</h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Customer Testimonials */}
            {((settings.testimonials && settings.testimonials.length > 0) || reviews.length > 0) && (
              <section className="border-t border-slate-200 dark:border-slate-800/80 py-16">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
                  <div className="max-w-2xl">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
                      Customer Testimonials
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                      Feedback from businesses running design, software, and social workflows on NEXSCAN PRO.
                    </p>
                  </div>
                  <div className="grid md:grid-cols-3 gap-6">
                    {(settings.testimonials || []).map((item) => (
                      <div
                        key={`${item.name}-${item.role}`}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4 flex flex-col justify-between"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center gap-1 text-[#00D9FF]">
                            {Array.from({ length: Math.min(5, Math.max(1, item.rating || 5)) }).map((_, i) => (
                              <Star key={i} className="w-3.5 h-3.5 fill-current" />
                            ))}
                          </div>
                          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                            "{item.quote}"
                          </p>
                        </div>
                        <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                          <p className="text-sm font-bold text-slate-900 dark:text-white">{item.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{item.role}</p>
                        </div>
                      </div>
                    ))}
                    {reviews.slice(0, 3).map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-3"
                      >
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-bold text-slate-900 dark:text-white">{rev.userName}</span>
                          <span className="font-mono text-[#00D9FF]">{rev.rating}/5</span>
                        </div>
                        <p className="text-sm text-slate-600 dark:text-slate-300">{rev.comment}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Home FAQ & Contact Us Split */}
            <section className="border-t border-slate-200 dark:border-slate-800/80 py-16">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-10">
                <div className="lg:col-span-6 space-y-5">
                  <div>
                    <h2 className="text-2xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
                      Frequently Asked Questions
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Common answers about memberships, INR pricing, and Razorpay verification.
                    </p>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
                    {(settings.faqItems || []).slice(0, 5).map((item, idx) => (
                      <div key={item.question} className="py-3.5">
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(openFaqIdx === idx ? null : idx)}
                          className="w-full flex items-center justify-between text-left font-semibold text-sm py-1"
                        >
                          <span>{item.question}</span>
                          {openFaqIdx === idx ? (
                            <ChevronUp className="w-4 h-4 shrink-0 text-[#00D9FF]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 shrink-0 text-slate-400" />
                          )}
                        </button>
                        {openFaqIdx === idx && (
                          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            {item.answer}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <form
                    onSubmit={handleContactSubmit}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4"
                  >
                    <div>
                      <h2 className="text-xl font-bold font-['Plus_Jakarta_Sans']">Contact NEXSCAN PRO</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Send project questions or request enterprise onboarding directly to our CRM desk.
                      </p>
                    </div>
                    {contactNotice && (
                      <div
                        className={`rounded-xl border p-3 text-xs ${
                          contactNotice.type === 'ok'
                            ? 'border-[#16C784]/40 bg-[#16C784]/10 text-[#16C784]'
                            : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
                        }`}
                      >
                        {contactNotice.text}
                      </div>
                    )}
                    <div className="grid sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Your full name"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      />
                      <input
                        type="tel"
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        placeholder="Phone / WhatsApp (+91...)"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                      />
                    </div>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="Email address"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                    />
                    <textarea
                      required
                      rows={3}
                      value={contactMsg}
                      onChange={(e) => setContactMsg(e.target.value)}
                      placeholder="Tell us what digital service or membership plan you need..."
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                    />
                    <button
                      type="submit"
                      disabled={contactBusy}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#246BFE] hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                    >
                      {contactBusy ? 'Sending...' : 'Send Message'}
                    </button>
                  </form>
                </div>
              </div>
            </section>
          </>
        )}

        {/* Services Marketplace Page */}
        {page === 'services' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
                  Digital Services Catalog
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  All {activeServices.length} digital design, website, Android app, and social media services with transparent INR pricing.
                </p>
              </div>
              <input
                type="search"
                value={serviceQuery}
                onChange={(e) => setServiceQuery(e.target.value)}
                placeholder="Search services..."
                className="w-full md:w-72 px-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827]"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedCat('all')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  selectedCat === 'all'
                    ? 'bg-[#246BFE] text-white'
                    : 'border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#101827]'
                }`}
              >
                All Categories ({activeServices.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCat(cat.id)}
                  className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    selectedCat === cat.id
                      ? 'bg-[#246BFE] text-white'
                      : 'border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#101827]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredServices.map((svc) => (
                <div
                  key={svc.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] overflow-hidden flex flex-col justify-between"
                >
                  {svc.thumbnailUrl && isSafeHttpUrl(svc.thumbnailUrl) && (
                    <img
                      src={svc.thumbnailUrl}
                      alt={svc.name}
                      className="w-full h-40 object-cover border-b border-slate-200 dark:border-slate-800"
                    />
                  )}
                  <div className="p-6 flex-1 flex flex-col justify-between space-y-5">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span className="text-[#246BFE] dark:text-[#00D9FF] font-medium">
                          {svc.categoryName}
                        </span>
                        <span className="font-mono tabular-nums">{svc.deliveryDays}d delivery</span>
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">{svc.name}</h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {svc.description}
                      </p>
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
                        <p>
                          Revisions:{' '}
                          <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                            {svc.revisionLimit}
                          </span>
                        </p>
                        {svc.requiredInfo && <p className="line-clamp-2">Brief needed: {svc.requiredInfo}</p>}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatInr(svc.priceInr)}
                        </p>
                        <p className="text-[11px] font-mono text-[#16C784]">Razorpay Verified</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectService(svc)}
                        className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#246BFE] hover:bg-blue-500 text-white whitespace-nowrap transition-colors"
                      >
                        Request Service
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Membership Plans / Pricing Pages */}
        {(page === 'plans' || page === 'pricing') && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
                  {page === 'pricing' ? 'Membership Pricing & Terms' : 'Membership Plans'}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  All plans priced in {settings.currency} (+ {settings.taxPercent}% GST). Pure time-based subscriptions—no service credits.
                </p>
              </div>
              <div className="inline-flex flex-wrap p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] gap-1">
                {(
                  [
                    ['all', 'All'],
                    ['monthly', 'Monthly'],
                    ['quarterly', 'Quarterly'],
                    ['half_yearly', 'Half-Yearly'],
                    ['yearly', 'Yearly'],
                  ] as ['all' | BillingCycle, string][]
                ).map(([cycle, label]) => (
                  <button
                    key={cycle}
                    type="button"
                    onClick={() => setBillingFilter(cycle)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                      billingFilter === cycle
                        ? 'bg-[#246BFE] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {activePlans
                .filter((p) => billingFilter === 'all' || p.billingCycle === billingFilter)
                .map(renderPlanCard)}
            </div>
          </section>
        )}

        {/* About Page */}
        {page === 'about' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-8">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
              About {settings.siteName || 'NEXSCAN PRO'}
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {settings.aboutContent}
            </p>
            <div className="grid sm:grid-cols-3 gap-5 pt-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5 space-y-2">
                <Layers className="w-5 h-5 text-[#246BFE] dark:text-[#00D9FF]" />
                <h3 className="font-bold text-sm">Structured CRM Delivery</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Every service order and web/app project tracks brief requirements, assigned staff, and revisions end-to-end.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5 space-y-2">
                <ShieldCheck className="w-5 h-5 text-[#16C784]" />
                <h3 className="font-bold text-sm">Verified Razorpay Billing</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Cryptographic server-side signature verification protects every INR service payment and membership.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-5 space-y-2">
                <Smartphone className="w-5 h-5 text-[#00D9FF]" />
                <h3 className="font-bold text-sm">WhatsApp &amp; Portal Sync</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Receive live request, payment, and membership updates via WhatsApp Business Cloud API and Email.
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Contact Page */}
        {page === 'contact' && (
          <section className="max-w-5xl mx-auto px-4 sm:px-6 py-14 grid md:grid-cols-2 gap-10">
            <div className="space-y-5">
              <h1 className="text-3xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">Contact Us</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Have questions about enterprise memberships, custom Android apps, or digital design packages? Reach our team directly.
              </p>
              <div className="space-y-3 text-sm">
                <div className="flex items-center gap-3">
                  <Mail className="w-4 h-4 text-[#246BFE] dark:text-[#00D9FF]" />
                  <span>{settings.contactEmail}</span>
                </div>
                <div className="flex items-center gap-3">
                  <Phone className="w-4 h-4 text-[#246BFE] dark:text-[#00D9FF]" />
                  <span>{settings.supportPhone}</span>
                </div>
                <div className="flex items-center gap-3">
                  <MessageSquare className="w-4 h-4 text-[#16C784]" />
                  <span>WhatsApp Business: {settings.whatsappNumber}</span>
                </div>
                <div className="flex items-center gap-3">
                  <MapPin className="w-4 h-4 text-[#246BFE] dark:text-[#00D9FF]" />
                  <span>Digital Operations · Pan-India &amp; Global Remote</span>
                </div>
              </div>
            </div>

            <form
              onSubmit={handleContactSubmit}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 space-y-4"
            >
              <h2 className="text-lg font-bold">Send an Inquiry</h2>
              {contactNotice && (
                <div
                  className={`rounded-xl border p-4 text-xs ${
                    contactNotice.type === 'ok'
                      ? 'border-[#16C784]/40 bg-[#16C784]/10 text-[#16C784]'
                      : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
                  }`}
                >
                  {contactNotice.text}
                </div>
              )}
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Your full name"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
              />
              <input
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="Phone / WhatsApp (+91...)"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
              />
              <input
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="Email address"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
              />
              <textarea
                required
                rows={4}
                value={contactMsg}
                onChange={(e) => setContactMsg(e.target.value)}
                placeholder="Tell us about your project or membership question..."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
              />
              <button
                type="submit"
                disabled={contactBusy}
                className="w-full py-2.5 px-4 rounded-xl bg-[#246BFE] hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold"
              >
                {contactBusy ? 'Sending...' : 'Send Message'}
              </button>
            </form>
          </section>
        )}

        {/* FAQ Page */}
        {page === 'faq' && (
          <section className="max-w-3xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="text-3xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
              Frequently Asked Questions
            </h1>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
              {(settings.faqItems || []).map((item, idx) => (
                <div key={item.question} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(openFaqIdx === idx ? null : idx)}
                    className="w-full flex items-center justify-between text-left font-semibold text-sm sm:text-base py-1"
                  >
                    <span>{item.question}</span>
                    {openFaqIdx === idx ? (
                      <ChevronUp className="w-4 h-4 shrink-0 text-[#00D9FF]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    )}
                  </button>
                  {openFaqIdx === idx && (
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {item.answer}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Legal Pages (Terms, Privacy, Refund) */}
        {(page === 'terms' || page === 'privacy' || page === 'refund') && (
          <section className="max-w-3xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="text-3xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
              {page === 'terms'
                ? 'Terms and Conditions'
                : page === 'privacy'
                ? 'Privacy Policy'
                : 'Refund Policy'}
            </h1>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 sm:p-8 text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {page === 'terms'
                ? settings.termsContent
                : page === 'privacy'
                ? settings.privacyContent
                : settings.refundContent}
            </div>
          </section>
        )}

        {/* Login & Register Pages */}
        {(page === 'login' || page === 'register') && (
          <section className="max-w-md mx-auto px-4 py-14">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101827] p-6 sm:p-8 space-y-6">
              <div className="space-y-2">
                <BrandMark settings={settings} compact />
                <h1 className="text-2xl font-bold tracking-tight font-['Plus_Jakarta_Sans'] pt-1">
                  {page === 'login' ? 'Sign In to NEXSCAN PRO' : 'Create Customer Account'}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Access time-based memberships, service requests, payment history, and support CRM.
                </p>
              </div>

              <button
                type="button"
                disabled={authLoading}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                Continue with Google
              </button>

              <div className="relative flex items-center justify-center text-xs text-slate-400">
                <span className="px-3 bg-white dark:bg-[#101827]">or use email &amp; password</span>
              </div>

              <form
                onSubmit={page === 'login' ? handleEmailLogin : handleEmailRegister}
                className="space-y-3"
              >
                {page === 'register' && (
                  <>
                    <input
                      type="text"
                      required
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      placeholder="Full name"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                    />
                    <input
                      type="tel"
                      value={authPhone}
                      onChange={(e) => setAuthPhone(e.target.value)}
                      placeholder="WhatsApp / Phone (+91...)"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                    />
                  </>
                )}
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                />
                <input
                  type="password"
                  required
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Password (min 6 characters)"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080B12]"
                />

                {authError && (
                  <p className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/25 rounded-lg p-2.5">
                    {authError}
                  </p>
                )}
                {authNotice && (
                  <p className="text-xs text-[#16C784] bg-[#16C784]/10 border border-[#16C784]/25 rounded-lg p-2.5">
                    {authNotice}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#246BFE] hover:bg-blue-500 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {authLoading
                    ? 'Authenticating...'
                    : page === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
                </button>
              </form>

              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                {page === 'login' ? (
                  <>
                    <button
                      type="button"
                      onClick={handlePasswordReset}
                      className="hover:text-[#246BFE] dark:hover:text-[#00D9FF]"
                    >
                      Forgot password?
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('register')}
                      className="font-semibold text-[#246BFE] dark:text-[#00D9FF]"
                    >
                      Create account
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('login')}
                    className="font-semibold text-[#246BFE] dark:text-[#00D9FF]"
                  >
                    Already have an account? Sign in
                  </button>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Footer with Policies & Social Links */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#080B12] py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2">
            <BrandMark settings={settings} compact />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {settings.tagline || 'Professional Digital Services CRM & Membership Platform'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-500 dark:text-slate-400">
            <button type="button" onClick={() => navigate('faq')} className="hover:text-slate-900 dark:hover:text-white">
              FAQ
            </button>
            <button type="button" onClick={() => navigate('terms')} className="hover:text-slate-900 dark:hover:text-white">
              Terms
            </button>
            <button type="button" onClick={() => navigate('privacy')} className="hover:text-slate-900 dark:hover:text-white">
              Privacy
            </button>
            <button type="button" onClick={() => navigate('refund')} className="hover:text-slate-900 dark:hover:text-white">
              Refund Policy
            </button>
            <button type="button" onClick={() => navigate('contact')} className="hover:text-slate-900 dark:hover:text-white">
              Contact
            </button>
            {socialItems.map((s) => (
              <a
                key={s.label}
                href={s.url}
                target="_blank"
                rel="noreferrer"
                className="hover:text-[#246BFE] dark:hover:text-[#00D9FF]"
              >
                {s.label}
              </a>
            ))}
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#101827] text-slate-700 dark:text-slate-200"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
