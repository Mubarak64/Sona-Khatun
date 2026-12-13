/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthProvider, useAuth } from './components/AuthContext';
import { CustomerPortal } from './components/CustomerPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicWebsite, type PublicPage } from './components/PublicWebsite';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLANS,
  DEFAULT_SERVICES,
  DEFAULT_SITE_SETTINGS,
} from './lib/defaults';
import {
  fetchApprovedReviews,
  fetchCategories,
  fetchPlans,
  fetchServices,
  fetchSiteSettings,
} from './lib/store';
import type {
  MembershipPlan,
  ServiceCategory,
  ServiceItem,
  ServiceReview,
  SiteSettings,
} from './types/domain';

type AppView = 'public' | 'customer' | 'admin';

function parseRouteFromPath(pathname: string): {
  view: AppView;
  publicPage: PublicPage;
  portalTab?: string;
  adminTab?: string;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/admin' || clean.startsWith('/admin/')) {
    const sub = clean.replace('/admin', '').replace(/^\/+/, '');
    return { view: 'admin', publicPage: 'home', adminTab: sub || undefined };
  }
  if (clean === '/portal' || clean.startsWith('/portal/')) {
    const sub = clean.replace('/portal', '').replace(/^\/+/, '');
    return { view: 'customer', publicPage: 'home', portalTab: sub || undefined };
  }
  const map: Record<string, PublicPage> = {
    '/': 'home',
    '/services': 'services',
    '/plans': 'plans',
    '/pricing': 'plans',
    '/about': 'about',
    '/contact': 'contact',
    '/faq': 'faq',
    '/terms': 'terms',
    '/privacy': 'privacy',
    '/refund': 'refund',
    '/login': 'login',
    '/register': 'register',
  };
  return { view: 'public', publicPage: map[clean] || 'home' };
}

function pathForState(view: AppView, publicPage: PublicPage): string {
  if (view === 'admin') return '/admin';
  if (view === 'customer') return '/portal';
  if (publicPage === 'home') return '/';
  return `/${publicPage}`;
}

function AppShell() {
  const { authReady, firebaseUser, isStaff } = useAuth();

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('nxp_theme') || localStorage.getItem('mdc_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });

  const initialRoute = parseRouteFromPath(
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  const [view, setView] = useState<AppView>(initialRoute.view);
  const [publicPage, setPublicPage] = useState<PublicPage>(initialRoute.publicPage);
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [plans, setPlans] = useState<MembershipPlan[]>(DEFAULT_PLANS);
  const [categories, setCategories] = useState<ServiceCategory[]>(DEFAULT_CATEGORIES);
  const [services, setServices] = useState<ServiceItem[]>(DEFAULT_SERVICES);
  const [reviews, setReviews] = useState<ServiceReview[]>([]);
  const [preselectedPlan, setPreselectedPlan] = useState<MembershipPlan | null>(null);
  const [preselectedService, setPreselectedService] = useState<ServiceItem | null>(null);

  const navigate = useCallback((nextView: AppView, nextPublicPage: PublicPage = 'home') => {
    setView(nextView);
    setPublicPage(nextPublicPage);
    if (typeof window !== 'undefined') {
      const target = pathForState(nextView, nextPublicPage);
      if (window.location.pathname !== target) {
        window.history.pushState({ view: nextView, publicPage: nextPublicPage }, '', target);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onPop = () => {
      const parsed = parseRouteFromPath(window.location.pathname);
      setView(parsed.view);
      setPublicPage(parsed.publicPage);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('nxp_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const reloadCatalog = useCallback(async () => {
    const [st, pl, cat, svc, rev] = await Promise.all([
      fetchSiteSettings(),
      fetchPlans(isStaff),
      fetchCategories(isStaff),
      fetchServices(isStaff),
      fetchApprovedReviews(),
    ]);
    setSettings(st);
    setPlans(pl);
    setCategories(cat);
    setServices(svc);
    setReviews(rev);
    if (st.siteName) {
      document.title = `${st.siteName} — Digital Services CRM & Membership Platform`;
    }
  }, [isStaff]);

  useEffect(() => {
    reloadCatalog();
  }, [reloadCatalog]);

  // If user signs out while in protected views, return to public login
  useEffect(() => {
    if (authReady && !firebaseUser && view !== 'public') {
      navigate('public', 'login');
    }
  }, [authReady, firebaseUser, view, navigate]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#080B12] text-white">
        <div className="text-center space-y-2">
          <p className="text-base font-bold tracking-tight font-['Plus_Jakarta_Sans']">
            {settings.siteName}
          </p>
          <p className="text-xs text-slate-400">Loading NEXSCAN PRO workspace...</p>
        </div>
      </div>
    );
  }

  if (view === 'admin') {
    if (!firebaseUser || !isStaff) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#080B12] text-white p-6">
          <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-[#101827] p-6 space-y-4 text-center">
            <h2 className="text-lg font-bold">Unauthorized Access</h2>
            <p className="text-xs text-slate-400">
              Admin CRM access requires a verified Super Admin or Staff account.
            </p>
            <button
              type="button"
              onClick={() => navigate(firebaseUser ? 'customer' : 'public', 'home')}
              className="px-4 py-2 rounded-lg bg-[#246BFE] hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
            >
              Return Safely
            </button>
          </div>
        </div>
      );
    }

    return (
      <AdminDashboard
        settings={settings}
        plans={plans}
        categories={categories}
        services={services}
        theme={theme}
        toggleTheme={toggleTheme}
        onReloadCatalog={reloadCatalog}
        onGoCustomer={() => navigate('customer', 'home')}
        onGoPublic={() => navigate('public', 'home')}
      />
    );
  }

  if (view === 'customer' && firebaseUser) {
    return (
      <CustomerPortal
        settings={settings}
        plans={plans}
        categories={categories}
        services={services}
        theme={theme}
        toggleTheme={toggleTheme}
        preselectedPlan={preselectedPlan}
        preselectedService={preselectedService}
        onClearPreselection={() => {
          setPreselectedPlan(null);
          setPreselectedService(null);
        }}
        onGoPublic={() => navigate('public', 'home')}
        onGoAdmin={isStaff ? () => navigate('admin', 'home') : undefined}
      />
    );
  }

  return (
    <PublicWebsite
      page={publicPage}
      setPage={(nextPage) => navigate('public', nextPage)}
      settings={settings}
      plans={plans}
      categories={categories}
      services={services}
      reviews={reviews}
      theme={theme}
      toggleTheme={toggleTheme}
      onSelectPlan={(plan) => {
        setPreselectedPlan(plan);
        if (firebaseUser) {
          navigate('customer', 'home');
        } else {
          navigate('public', 'login');
        }
      }}
      onSelectService={(svc) => {
        setPreselectedService(svc);
        if (firebaseUser) {
          navigate('customer', 'home');
        } else {
          navigate('public', 'login');
        }
      }}
      onGoPortal={() => {
        if (firebaseUser) {
          navigate(isStaff ? 'admin' : 'customer', 'home');
        } else {
          navigate('public', 'login');
        }
      }}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
