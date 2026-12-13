import firebaseConfig from '../firebase-applet-config.json';

interface AssetsFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface CloudflareEnv {
  ASSETS: AssetsFetcher;
  ADMIN_ALERT_EMAIL?: string;
  ADMIN_PASSCODE?: string;
  ADMIN_WHATSAPP_NUMBER?: string;
  ALLOWED_ORIGINS?: string;
  API_ORIGIN?: string;
  APP_URL?: string;
  EMAIL_FROM?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_LIVE_KEY_ID?: string;
  RAZORPAY_LIVE_KEY_SECRET?: string;
  RAZORPAY_MODE?: string;
  RAZORPAY_TEST_KEY_ID?: string;
  RAZORPAY_TEST_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  RESEND_API_KEY?: string;
  SERVER_SIGNING_SECRET?: string;
  SQL_DB_NAME?: string;
  SQL_HOST?: string;
  SQL_PASSWORD?: string;
  SQL_PORT?: string;
  SQL_SSL?: string;
  SQL_USER?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_BUSINESS_ACCOUNT_ID?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_WEBHOOK_VERIFY_TOKEN?: string;
}

interface AuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
  name?: string;
}

interface WhatsAppWebhookEventRecord {
  id: string;
  receivedAt: string;
  kind: 'status' | 'message';
  wamid: string;
  fromOrRecipient: string;
  statusOrType: string;
  summary: string;
  errorCode?: string;
}

const BOOTSTRAP_ADMIN_EMAILS = ['mubarakkhan6430@gmail.com', 'iamaryan6283@gmail.com'];
const PLACEHOLDER_BUSINESS_PHONE = '+91 98765 43210';
const FIREBASE_PROJECT_ID =
  firebaseConfig?.projectId && firebaseConfig.projectId !== 'remixed-project-id'
    ? String(firebaseConfig.projectId)
    : '';
const FIRESTORE_DB_ID = firebaseConfig?.firestoreDatabaseId
  ? String(firebaseConfig.firestoreDatabaseId)
  : '(default)';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Isolate-scoped state
let isolateSigningSecret: string | null = null;
let runtimePaymentModeOverride: 'test' | 'live' | null = null;
let claimedPinRecord: { hash: string; uid: string } | null = null;
const processedRazorpayWebhooks = new Set<string>();
const processedWhatsAppWebhooks = new Set<string>();
const createdOrders = new Map<
  string,
  { uid: string; amountInr: number; purpose: string; referenceId: string }
>();
const verifiedPayments = new Map<string, { orderId: string; uid: string; verifiedAt: string }>();
const recentWhatsAppEvents: WhatsAppWebhookEventRecord[] = [];
const pinFailures = new Map<string, { count: number; lockedUntil: number }>();

let jwksCache: { keys: JsonWebKey[]; expiresAt: number } | null = null;

function getSigningSecret(env: CloudflareEnv): string {
  if (env.SERVER_SIGNING_SECRET && env.SERVER_SIGNING_SECRET.trim()) {
    return env.SERVER_SIGNING_SECRET.trim();
  }
  if (!isolateSigningSecret) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    isolateSigningSecret = toHex(bytes);
  }
  return isolateSigningSecret;
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const raw = atob(padded);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    arr[i] = raw.charCodeAt(i);
  }
  return arr;
}

function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

async function hmacSha256Hex(secret: string, data: string | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const payload = typeof data === 'string' ? encoder.encode(data) : new Uint8Array(data);
  const sig = await crypto.subtle.sign('HMAC', key, payload);
  return toHex(new Uint8Array(sig));
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(data));
  return toHex(new Uint8Array(digest));
}

async function hashPinPbkdf2(pin: string, saltHex?: string): Promise<string> {
  let salt = saltHex;
  if (!salt) {
    const saltBytes = new Uint8Array(16);
    crypto.getRandomValues(saltBytes);
    salt = toHex(saltBytes);
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100_000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return `pbkdf2:${salt}:${toHex(new Uint8Array(bits))}`;
}

async function verifyPinPbkdf2(pin: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  const derived = await hashPinPbkdf2(pin, parts[1]);
  return constantTimeEqual(derived, stored);
}

function addSecurityHeaders(res: Response, isHttps: boolean): Response {
  const headers = new Headers(res.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isHttps) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function jsonResponse(body: unknown, status = 200, isHttps = true): Response {
  const res = new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  return addSecurityHeaders(res, isHttps);
}

function isOriginAllowed(req: Request, env: CloudflareEnv): boolean {
  const url = new URL(req.url);
  if (
    req.method === 'GET' ||
    req.method === 'HEAD' ||
    req.method === 'OPTIONS' ||
    url.pathname === '/api/razorpay/webhook' ||
    url.pathname === '/api/whatsapp/webhook'
  ) {
    return true;
  }
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const allowed = new Set<string>([url.host.toLowerCase()]);
    if (env.APP_URL && /^https?:\/\//i.test(env.APP_URL)) {
      try {
        allowed.add(new URL(env.APP_URL).host.toLowerCase());
      } catch {
        // ignore
      }
    }
    if (env.ALLOWED_ORIGINS) {
      for (const entry of env.ALLOWED_ORIGINS.split(',')) {
        const cleaned = entry.trim();
        if (!cleaned) continue;
        try {
          allowed.add(
            /^https?:\/\//i.test(cleaned) ? new URL(cleaned).host.toLowerCase() : cleaned.toLowerCase()
          );
        } catch {
          // ignore
        }
      }
    }
    if (
      allowed.has(originHost) ||
      originHost.startsWith('localhost:') ||
      originHost.startsWith('127.0.0.1:')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function fetchGoogleFirebaseJwks(): Promise<JsonWebKey[]> {
  if (jwksCache && jwksCache.expiresAt > Date.now()) {
    return jwksCache.keys;
  }
  const resp = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase public signing keys.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600_000;
  const json = (await resp.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(json.keys) ? json.keys : [];
  jwksCache = { keys, expiresAt: Date.now() + ttlMs };
  return keys;
}

async function verifyFirebaseIdToken(idToken: string): Promise<AuthUser | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(decoder.decode(fromBase64Url(parts[0]))) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const payload = JSON.parse(decoder.decode(fromBase64Url(parts[1]))) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      !payload.sub ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300
    ) {
      return null;
    }

    const keys = await fetchGoogleFirebaseJwks();
    const jwk = keys.find((k) => (k as { kid?: string }).kid === header.kid);
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = fromBase64Url(parts[2]);
    const signedData = encoder.encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      new Uint8Array(sigBytes),
      signedData
    );
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
      emailVerified: Boolean(payload.email_verified),
      idToken,
      name: typeof payload.name === 'string' ? payload.name : undefined,
    };
  } catch {
    return null;
  }
}

async function authenticateRequest(req: Request): Promise<{ user?: AuthUser; error?: string; status?: number }> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { error: 'Missing Authorization Bearer token.', status: 401 };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return { error: 'Empty ID token.', status: 401 };
  const user = await verifyFirebaseIdToken(token);
  if (!user) return { error: 'Invalid or expired authentication session.', status: 401 };
  return { user };
}

async function checkFirestoreDocActive(
  collectionName: 'admins' | 'staff',
  uid: string,
  idToken: string
): Promise<boolean> {
  if (!FIREBASE_PROJECT_ID) return false;
  const safeUid = uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/${collectionName}/${encodeURIComponent(
    safeUid
  )}`;
  try {
    const resp = await fetch(url, { headers: { Authorization: `Bearer ${idToken}` } });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { fields?: { status?: { stringValue?: string } } };
    return data.fields?.status?.stringValue === 'active';
  } catch {
    return false;
  }
}

async function isCallerStaffOrAdmin(user: AuthUser, adminOnly: boolean): Promise<boolean> {
  if (!user.emailVerified) return false;
  if (BOOTSTRAP_ADMIN_EMAILS.some((e) => e.toLowerCase() === user.email.toLowerCase())) return true;
  if (await checkFirestoreDocActive('admins', user.uid, user.idToken)) return true;
  if (!adminOnly && (await checkFirestoreDocActive('staff', user.uid, user.idToken))) return true;
  return false;
}

async function fetchPublicSiteSettings(): Promise<{
  paymentMode?: 'test' | 'live';
  businessAlertWhatsapp?: string;
  whatsappNumber?: string;
  businessAlertEmail?: string;
  contactEmail?: string;
} | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/settings/site`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const data = (await resp.json()) as { fields?: Record<string, { stringValue?: string }> };
    const f = data.fields || {};
    const pm = f.paymentMode?.stringValue;
    return {
      paymentMode: pm === 'live' ? 'live' : pm === 'test' ? 'test' : undefined,
      businessAlertWhatsapp: f.businessAlertWhatsapp?.stringValue,
      whatsappNumber: f.whatsappNumber?.stringValue,
      businessAlertEmail: f.businessAlertEmail?.stringValue,
      contactEmail: f.contactEmail?.stringValue,
    };
  } catch {
    return null;
  }
}

async function resolveTrustedAdminTargets(
  env: CloudflareEnv,
  requestedPhone?: unknown,
  requestedEmail?: unknown,
  isPrivileged = false
) {
  const envPhone = (env.ADMIN_WHATSAPP_NUMBER || '').trim();
  const envEmail = (env.ADMIN_ALERT_EMAIL || '').trim();
  const site = await fetchPublicSiteSettings();
  const sitePhone = (site?.businessAlertWhatsapp || site?.whatsappNumber || '').trim();
  const siteEmail = (site?.businessAlertEmail || site?.contactEmail || '').trim();
  const reqPhone = typeof requestedPhone === 'string' ? requestedPhone.trim() : '';
  const reqEmail = typeof requestedEmail === 'string' ? requestedEmail.trim() : '';

  const pickPhone = (): string => {
    if (isPrivileged && reqPhone && reqPhone !== PLACEHOLDER_BUSINESS_PHONE) return reqPhone;
    if (envPhone) return envPhone;
    if (sitePhone && sitePhone !== PLACEHOLDER_BUSINESS_PHONE) return sitePhone;
    return sitePhone || '';
  };

  const pickEmail = (): string => {
    if (isPrivileged && reqEmail && reqEmail.includes('@')) return reqEmail;
    if (envEmail && envEmail.includes('@')) return envEmail;
    if (siteEmail && siteEmail.includes('@')) return siteEmail;
    return 'support@nexscanpro.com';
  };

  return { businessWhatsapp: pickPhone(), businessEmail: pickEmail() };
}

function isRazorpayTestKey(keyId?: string): boolean {
  return typeof keyId === 'string' && keyId.startsWith('rzp_test_') && keyId.length >= 12;
}

function isRazorpayLiveKey(keyId?: string): boolean {
  return typeof keyId === 'string' && keyId.startsWith('rzp_live_') && keyId.length >= 12;
}

function resolveRazorpayCredentials(env: CloudflareEnv, modeOverride?: 'test' | 'live') {
  const defaultMode: 'test' | 'live' =
    runtimePaymentModeOverride || (env.RAZORPAY_MODE?.toLowerCase() === 'live' ? 'live' : 'test');
  const mode = modeOverride || defaultMode;

  if (mode === 'live') {
    const keyId = env.RAZORPAY_LIVE_KEY_ID || env.RAZORPAY_KEY_ID || '';
    const keySecret = env.RAZORPAY_LIVE_KEY_SECRET || env.RAZORPAY_KEY_SECRET || '';
    if (!keyId || !keySecret) {
      return {
        mode,
        keyId: '',
        keySecret: '',
        configured: false,
        liveKeyBlocked: false,
        error:
          'Razorpay LIVE credentials (RAZORPAY_LIVE_KEY_ID starting with rzp_live_ and RAZORPAY_LIVE_KEY_SECRET) are not configured.',
      };
    }
    if (!isRazorpayLiveKey(keyId)) {
      return {
        mode,
        keyId: '',
        keySecret: '',
        configured: false,
        liveKeyBlocked: false,
        error: 'LIVE mode requires a Razorpay key starting with rzp_live_.',
      };
    }
    return { mode, keyId, keySecret, configured: true, liveKeyBlocked: false };
  }

  const keyId = env.RAZORPAY_TEST_KEY_ID || env.RAZORPAY_KEY_ID || '';
  const keySecret = env.RAZORPAY_TEST_KEY_SECRET || env.RAZORPAY_KEY_SECRET || '';
  const liveDetected = isRazorpayLiveKey(keyId);
  if (!keyId || !keySecret) {
    return {
      mode,
      keyId: '',
      keySecret: '',
      configured: false,
      liveKeyBlocked: false,
      error:
        'Razorpay TEST credentials (RAZORPAY_TEST_KEY_ID / RAZORPAY_KEY_ID starting with rzp_test_ and secret) are not configured.',
    };
  }
  if (liveDetected || !isRazorpayTestKey(keyId)) {
    return {
      mode,
      keyId: '',
      keySecret: '',
      configured: false,
      liveKeyBlocked: liveDetected,
      error: 'LIVE Razorpay keys are blocked while TEST MODE ONLY is active.',
    };
  }
  return { mode, keyId, keySecret, configured: true, liveKeyBlocked: false };
}

async function sendWhatsAppMessage(
  env: CloudflareEnv,
  params: { to: string; templateName?: string; languageCode?: string; body?: string }
) {
  const accessToken = env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID;
  if (!accessToken || !phoneNumberId) {
    return {
      configured: false,
      sent: false,
      status: 'Not Configured',
      error:
        'WhatsApp Business API credentials (WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID) are not configured.',
    };
  }
  const normalizedTo = params.to.replace(/[^\d]/g, '');
  if (!/^[1-9]\d{7,14}$/.test(normalizedTo)) {
    return {
      configured: true,
      sent: false,
      status: 'Invalid Recipient',
      httpStatus: 400,
      error: 'Recipient phone number must be a valid international E.164 phone number.',
    };
  }

  const payload = params.templateName
    ? {
        messaging_product: 'whatsapp',
        to: normalizedTo,
        type: 'template',
        template: {
          name: String(params.templateName).slice(0, 100),
          language: { code: params.languageCode || 'en' },
        },
      }
    : {
        messaging_product: 'whatsapp',
        to: normalizedTo,
        type: 'text',
        text: { body: String(params.body || '').slice(0, 1024) },
      };

  const resp = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );
  let data: Record<string, unknown> = {};
  try {
    data = (await resp.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!resp.ok) {
    const errObj = data.error as { message?: string; code?: number } | undefined;
    return {
      configured: true,
      sent: false,
      status: 'Failed',
      httpStatus: resp.status,
      error: errObj?.message
        ? `Meta WhatsApp API (${errObj.code ?? resp.status}): ${errObj.message}`
        : `WhatsApp API rejected the message request (HTTP ${resp.status}).`,
      details: data,
    };
  }
  const messagesArr = Array.isArray(data.messages) ? (data.messages as Array<{ id?: string }>) : [];
  return {
    configured: true,
    sent: true,
    status: 'Sent',
    messageId: messagesArr[0]?.id || null,
    response: data,
  };
}

async function sendResendEmail(
  env: CloudflareEnv,
  params: { to: string; subject: string; text: string }
) {
  const resendKey = env.RESEND_API_KEY;
  const emailFrom = (env.EMAIL_FROM || '').trim() || 'NEXSCAN PRO <onboarding@resend.dev>';
  if (!resendKey) {
    return {
      configured: false,
      sent: false,
      status: 'Not Configured',
      error: 'Email integration (RESEND_API_KEY) is not configured on the server.',
    };
  }
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: emailFrom,
      to: [params.to.trim()],
      subject: params.subject.trim().slice(0, 160),
      text: String(params.text || '').slice(0, 4000),
    }),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await resp.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!resp.ok) {
    const msg =
      typeof data.message === 'string' && data.message
        ? `Resend (${resp.status}): ${data.message}`
        : `Email provider rejected the request (HTTP ${resp.status}).`;
    return {
      configured: true,
      sent: false,
      status: 'Failed',
      httpStatus: resp.status,
      error: msg,
      details: data,
    };
  }
  return {
    configured: true,
    sent: true,
    status: 'Sent',
    messageId: typeof data.id === 'string' ? data.id : null,
    response: data,
  };
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = (await req.json()) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function maybeProxyToApiOrigin(req: Request, env: CloudflareEnv): Promise<Response | null> {
  const origin = (env.API_ORIGIN || '').trim();
  if (!origin || !/^https:\/\//i.test(origin)) return null;
  const incomingUrl = new URL(req.url);
  const targetBase = new URL(origin);
  const targetUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, targetBase);
  const proxied = new Request(targetUrl.toString(), req);
  return fetch(proxied);
}

export default {
  async fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    const url = new URL(request.url);
    const isHttps = url.protocol === 'https:';

    // Non-API routes are served by Cloudflare Static Assets (with SPA fallback via wrangler.jsonc)
    if (!url.pathname.startsWith('/api/')) {
      const assetResponse = await env.ASSETS.fetch(request);
      return addSecurityHeaders(assetResponse, isHttps);
    }

    if (!isOriginAllowed(request, env)) {
      return jsonResponse({ error: 'Cross-origin mutation blocked by security policy.' }, 403, isHttps);
    }

    const { pathname } = url;
    const method = request.method.toUpperCase();

    // --- Health ---
    if (method === 'GET' && pathname === '/api/health') {
      return jsonResponse(
        { status: 'ok', service: 'nexscan-pro', runtime: 'cloudflare-workers', timestamp: new Date().toISOString() },
        200,
        isHttps
      );
    }

    // --- Integration Status ---
    if (method === 'GET' && pathname === '/api/integrations/status') {
      const site = await fetchPublicSiteSettings();
      const effectiveMode: 'test' | 'live' =
        runtimePaymentModeOverride ||
        (env.RAZORPAY_MODE?.toLowerCase() === 'live' || site?.paymentMode === 'live' ? 'live' : 'test');
      const rzp = resolveRazorpayCredentials(env, effectiveMode);
      const configuredFrom = (env.EMAIL_FROM || '').trim();
      const sqlConfigured = Boolean(env.SQL_HOST && env.SQL_USER && env.SQL_PASSWORD && env.SQL_DB_NAME);
      const origin = `${url.protocol}//${url.host}`;

      return jsonResponse(
        {
          razorpay: {
            configured: rzp.configured,
            webhookConfigured: Boolean(env.RAZORPAY_WEBHOOK_SECRET),
            mode: rzp.mode,
            testModeOnly: rzp.mode === 'test',
            liveKeyBlocked: rzp.liveKeyBlocked,
            keyId: rzp.configured ? rzp.keyId : null,
            status: rzp.configured ? 'Configured' : 'Not Configured',
          },
          whatsapp: {
            configured: Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID),
            webhookVerifyConfigured: Boolean(env.WHATSAPP_WEBHOOK_VERIFY_TOKEN),
            webhookSecretConfigured: Boolean(env.WHATSAPP_APP_SECRET),
            businessAccountConfigured: Boolean(env.WHATSAPP_BUSINESS_ACCOUNT_ID),
            status:
              env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID
                ? 'Configured'
                : 'Not Configured',
          },
          email: {
            configured: Boolean(env.RESEND_API_KEY),
            fromConfigured: Boolean(configuredFrom),
            usingSandboxSender: !configuredFrom || configuredFrom.includes('onboarding@resend.dev'),
            status: env.RESEND_API_KEY ? 'Configured' : 'Not Configured',
          },
          postgres: {
            configured: sqlConfigured && Boolean(env.API_ORIGIN),
            status: sqlConfigured && Boolean(env.API_ORIGIN) ? 'Configured' : 'Not Configured',
          },
          adminSecurity: {
            pinConfigured: Boolean(env.ADMIN_PASSCODE || claimedPinRecord?.hash),
            envOverride: Boolean(env.ADMIN_PASSCODE),
          },
          urls: {
            baseUrl: origin,
            webhookUrl: `${origin}/api/razorpay/webhook`,
            whatsappWebhookUrl: `${origin}/api/whatsapp/webhook`,
          },
        },
        200,
        isHttps
      );
    }

    // --- Razorpay Webhook ---
    if (method === 'POST' && pathname === '/api/razorpay/webhook') {
      const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET;
      if (!webhookSecret) {
        return jsonResponse(
          { configured: false, error: 'RAZORPAY_WEBHOOK_SECRET is not configured.' },
          503,
          isHttps
        );
      }
      const signature = request.headers.get('x-razorpay-signature') || '';
      if (!signature) {
        return jsonResponse({ error: 'Missing X-Razorpay-Signature header.' }, 400, isHttps);
      }
      const rawBytes = new Uint8Array(await request.arrayBuffer());
      const expectedSig = await hmacSha256Hex(webhookSecret, rawBytes);
      if (!constantTimeEqual(signature.toLowerCase(), expectedSig.toLowerCase())) {
        return jsonResponse({ error: 'Invalid webhook signature.' }, 401, isHttps);
      }
      let payloadObj: Record<string, unknown> = {};
      try {
        payloadObj = JSON.parse(decoder.decode(rawBytes)) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON webhook body.' }, 400, isHttps);
      }
      const eventHeaderId = request.headers.get('x-razorpay-event-id') || '';
      const eventKey = eventHeaderId || (await sha256Hex(rawBytes));
      if (processedRazorpayWebhooks.has(eventKey)) {
        return jsonResponse({ received: true, status: 'duplicate_ignored', eventKey }, 200, isHttps);
      }
      processedRazorpayWebhooks.add(eventKey);

      const eventType = typeof payloadObj.event === 'string' ? payloadObj.event : 'unknown';
      const inner = payloadObj.payload as
        | Record<string, { entity?: { id?: string; order_id?: string; notes?: Record<string, string> } }>
        | undefined;
      const pmt = inner?.payment?.entity;
      if (
        (eventType === 'payment.captured' || eventType === 'order.paid') &&
        pmt?.id &&
        pmt?.order_id &&
        !verifiedPayments.has(pmt.id)
      ) {
        verifiedPayments.set(pmt.id, {
          orderId: pmt.order_id,
          uid: pmt.notes?.userId || '',
          verifiedAt: new Date().toISOString(),
        });
      }
      return jsonResponse({ received: true, status: 'processed', eventKey, eventType }, 200, isHttps);
    }

    // --- Meta WhatsApp Webhook Verification (GET) ---
    if (method === 'GET' && pathname === '/api/whatsapp/webhook') {
      const verifyToken = env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
      if (!verifyToken) {
        return jsonResponse(
          { configured: false, error: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured.' },
          503,
          isHttps
        );
      }
      const mode = url.searchParams.get('hub.mode') || '';
      const token = url.searchParams.get('hub.verify_token') || '';
      const challenge = url.searchParams.get('hub.challenge') || '';
      if (mode === 'subscribe' && token && constantTimeEqual(token, verifyToken)) {
        return addSecurityHeaders(
          new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }),
          isHttps
        );
      }
      return jsonResponse({ error: 'WhatsApp webhook verification failed.' }, 403, isHttps);
    }

    // --- Meta WhatsApp Webhook Incoming Events (POST) ---
    if (method === 'POST' && pathname === '/api/whatsapp/webhook') {
      const appSecret = env.WHATSAPP_APP_SECRET;
      if (!appSecret) {
        return jsonResponse(
          { configured: false, error: 'WHATSAPP_APP_SECRET is not configured for signature verification.' },
          503,
          isHttps
        );
      }
      const sigHeader = (request.headers.get('x-hub-signature-256') || '').trim();
      if (!sigHeader.startsWith('sha256=')) {
        return jsonResponse({ error: 'Missing or invalid X-Hub-Signature-256 header.' }, 400, isHttps);
      }
      const providedHex = sigHeader.slice('sha256='.length).toLowerCase();
      const rawBytes = new Uint8Array(await request.arrayBuffer());
      const expectedHex = (await hmacSha256Hex(appSecret, rawBytes)).toLowerCase();
      if (!constantTimeEqual(providedHex, expectedHex)) {
        return jsonResponse({ error: 'Invalid WhatsApp webhook signature.' }, 401, isHttps);
      }
      let bodyObj: Record<string, unknown> = {};
      try {
        bodyObj = JSON.parse(decoder.decode(rawBytes)) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON webhook body.' }, 400, isHttps);
      }
      const hash = await sha256Hex(rawBytes);
      if (processedWhatsAppWebhooks.has(hash)) {
        return jsonResponse({ received: true, status: 'duplicate_ignored' }, 200, isHttps);
      }
      processedWhatsAppWebhooks.add(hash);

      let processedCount = 0;
      const entries = Array.isArray(bodyObj.entry) ? (bodyObj.entry as Array<Record<string, unknown>>) : [];
      for (const entry of entries) {
        const changes = Array.isArray(entry.changes)
          ? (entry.changes as Array<{ value?: Record<string, unknown> }>)
          : [];
        for (const change of changes) {
          const val = change.value || {};
          const statuses = Array.isArray(val.statuses)
            ? (val.statuses as Array<{
                id?: string;
                recipient_id?: string;
                status?: string;
                errors?: Array<{ code?: number; title?: string; message?: string }>;
              }>)
            : [];
          for (const st of statuses) {
            const firstErr = st.errors?.[0];
            recentWhatsAppEvents.unshift({
              id: `wa_evt_${Date.now().toString(36)}_${processedCount}`,
              receivedAt: new Date().toISOString(),
              kind: 'status',
              wamid: String(st.id || ''),
              fromOrRecipient: String(st.recipient_id || ''),
              statusOrType: String(st.status || 'unknown'),
              summary: firstErr
                ? `Delivery ${st.status || 'unknown'} (${firstErr.code ?? ''}): ${firstErr.title || firstErr.message || 'error'}`
                : `Delivery status: ${st.status || 'unknown'}`,
              errorCode: firstErr?.code ? String(firstErr.code) : undefined,
            });
            processedCount += 1;
          }
          const incomingMsgs = Array.isArray(val.messages)
            ? (val.messages as Array<{ id?: string; from?: string; type?: string; text?: { body?: string } }>)
            : [];
          for (const msg of incomingMsgs) {
            recentWhatsAppEvents.unshift({
              id: `wa_msg_${Date.now().toString(36)}_${processedCount}`,
              receivedAt: new Date().toISOString(),
              kind: 'message',
              wamid: String(msg.id || ''),
              fromOrRecipient: String(msg.from || ''),
              statusOrType: String(msg.type || 'text'),
              summary: msg.text?.body ? msg.text.body.slice(0, 160) : `[${msg.type || 'message'}]`,
            });
            processedCount += 1;
          }
        }
      }
      if (recentWhatsAppEvents.length > 50) recentWhatsAppEvents.length = 50;
      return jsonResponse({ received: true, status: 'processed', processedCount }, 200, isHttps);
    }

    // --- Public Contact Inquiry ---
    if (method === 'POST' && pathname === '/api/contact/inquiry') {
      const body = await readJsonBody(request);
      const { name, email, phone, message } = body;
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        typeof email !== 'string' ||
        !email.includes('@') ||
        typeof message !== 'string' ||
        !message.trim()
      ) {
        return jsonResponse({ error: 'Name, valid email, and inquiry message are required.' }, 400, isHttps);
      }
      const trusted = await resolveTrustedAdminTargets(env, undefined, undefined, false);
      const summary = `New NEXSCAN PRO Website Inquiry\nName: ${name.trim()}\nEmail: ${email.trim()}\nPhone: ${String(
        phone || 'N/A'
      ).trim()}\n\nMessage:\n${message.trim()}`;

      let emailStatus: Record<string, unknown> = { status: 'Not Configured', sent: false };
      let whatsappStatus: Record<string, unknown> | null = null;
      try {
        emailStatus = await sendResendEmail(env, {
          to: trusted.businessEmail,
          subject: `NEXSCAN PRO Contact Inquiry from ${name.trim().slice(0, 80)}`,
          text: summary,
        });
      } catch (err) {
        emailStatus = { status: 'Failed', sent: false, error: err instanceof Error ? err.message : 'Email failed' };
      }
      if (
        trusted.businessWhatsapp &&
        /^\+?[1-9]\d{7,14}$/.test(trusted.businessWhatsapp.replace(/[\s\-()]/g, ''))
      ) {
        try {
          whatsappStatus = await sendWhatsAppMessage(env, { to: trusted.businessWhatsapp, body: summary });
        } catch (err) {
          whatsappStatus = {
            status: 'Failed',
            sent: false,
            error: err instanceof Error ? err.message : 'WhatsApp failed',
          };
        }
      }
      return jsonResponse({ received: true, email: emailStatus, whatsapp: whatsappStatus }, 200, isHttps);
    }

    // --- PostgreSQL / Node-only routes (Optional proxy to API_ORIGIN) ---
    if (
      pathname.startsWith('/api/db/') ||
      pathname.startsWith('/api/admin/db/') ||
      pathname === '/api/admin/export-zip'
    ) {
      const proxied = await maybeProxyToApiOrigin(request, env);
      if (proxied) return addSecurityHeaders(proxied, isHttps);

      const auth = await authenticateRequest(request);
      if (!auth.user) return jsonResponse({ error: auth.error }, auth.status || 401, isHttps);

      if (pathname === '/api/db/sync-record') {
        return jsonResponse({ synced: false, configured: false }, 200, isHttps);
      }
      if (!(await isCallerStaffOrAdmin(auth.user, true))) {
        return jsonResponse({ error: 'Administrator privileges required.' }, 403, isHttps);
      }
      if (pathname === '/api/admin/db/stats') {
        return jsonResponse({ configured: false, counts: {}, backups: [] }, 200, isHttps);
      }
      return jsonResponse(
        {
          configured: false,
          error:
            'Direct PostgreSQL TCP connections and ZIP filesystem exports require setting API_ORIGIN to a Node/Express backend host.',
        },
        503,
        isHttps
      );
    }

    // --- Authenticated Routes Below ---
    const auth = await authenticateRequest(request);
    if (!auth.user) {
      return jsonResponse({ error: auth.error }, auth.status || 401, isHttps);
    }
    const user = auth.user;

    // --- Razorpay Create Order ---
    if (method === 'POST' && pathname === '/api/razorpay/create-order') {
      const site = await fetchPublicSiteSettings();
      const effectiveMode: 'test' | 'live' =
        runtimePaymentModeOverride ||
        (env.RAZORPAY_MODE?.toLowerCase() === 'live' || site?.paymentMode === 'live' ? 'live' : 'test');
      const rzp = resolveRazorpayCredentials(env, effectiveMode);
      if (!rzp.configured) {
        return jsonResponse(
          { configured: false, mode: rzp.mode, error: rzp.error },
          rzp.liveKeyBlocked ? 403 : 503,
          isHttps
        );
      }
      const body = await readJsonBody(request);
      const numericAmount = Number(body.amountInr);
      const purpose = body.purpose;
      const referenceId = body.referenceId;
      const receipt = body.receipt;
      if (!Number.isFinite(numericAmount) || numericAmount < 1 || numericAmount > 5_000_000) {
        return jsonResponse({ error: 'Invalid payment amount (minimum ₹1).' }, 400, isHttps);
      }
      if (typeof purpose !== 'string' || typeof referenceId !== 'string' || !referenceId.trim()) {
        return jsonResponse({ error: 'Missing payment purpose or reference ID.' }, 400, isHttps);
      }
      const safeReceipt =
        typeof receipt === 'string' && receipt.trim()
          ? receipt.trim().slice(0, 40)
          : `NXP_${Date.now().toString(36).toUpperCase()}`;

      const basicAuth = btoa(`${rzp.keyId}:${rzp.keySecret}`);
      const rzpResp = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(numericAmount * 100),
          currency: 'INR',
          receipt: safeReceipt,
          notes: {
            userId: user.uid,
            purpose: purpose.slice(0, 40),
            referenceId: referenceId.slice(0, 80),
            mode: rzp.mode,
          },
        }),
      });
      const rzpJson = (await rzpResp.json()) as Record<string, unknown>;
      if (!rzpResp.ok) {
        return jsonResponse(
          { configured: true, mode: rzp.mode, error: 'Razorpay order creation failed.', details: rzpJson },
          rzpResp.status,
          isHttps
        );
      }
      if (typeof rzpJson.id === 'string') {
        createdOrders.set(rzpJson.id, {
          uid: user.uid,
          amountInr: numericAmount,
          purpose: purpose.slice(0, 40),
          referenceId: referenceId.slice(0, 80),
        });
      }
      return jsonResponse({ configured: true, mode: rzp.mode, keyId: rzp.keyId, order: rzpJson }, 200, isHttps);
    }

    // --- Razorpay Verify Payment (Signature + Backend Status Check) ---
    if (method === 'POST' && pathname === '/api/razorpay/verify-payment') {
      const site = await fetchPublicSiteSettings();
      const effectiveMode: 'test' | 'live' =
        runtimePaymentModeOverride ||
        (env.RAZORPAY_MODE?.toLowerCase() === 'live' || site?.paymentMode === 'live' ? 'live' : 'test');
      const rzp = resolveRazorpayCredentials(env, effectiveMode);
      if (!rzp.configured) {
        return jsonResponse(
          { configured: false, verified: false, mode: rzp.mode, error: rzp.error },
          rzp.liveKeyBlocked ? 403 : 503,
          isHttps
        );
      }

      const body = await readJsonBody(request);
      const orderId = body.razorpay_order_id;
      const paymentId = body.razorpay_payment_id;
      const signature = body.razorpay_signature;
      if (
        typeof orderId !== 'string' ||
        typeof paymentId !== 'string' ||
        typeof signature !== 'string' ||
        !/^order_[A-Za-z0-9]+$/.test(orderId) ||
        !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
        !signature
      ) {
        return jsonResponse(
          { verified: false, error: 'Missing or malformed Razorpay verification fields.' },
          400,
          isHttps
        );
      }

      const tracked = createdOrders.get(orderId);
      if (tracked && tracked.uid !== user.uid) {
        return jsonResponse({ verified: false, error: 'Order ownership mismatch.' }, 403, isHttps);
      }

      const signingSecret = getSigningSecret(env);
      if (verifiedPayments.has(paymentId)) {
        const existing = verifiedPayments.get(paymentId)!;
        if ((existing.uid && existing.uid !== user.uid) || existing.orderId !== orderId) {
          return jsonResponse({ verified: false, error: 'Duplicate payment ID conflict.' }, 409, isHttps);
        }
        const replayToken = await hmacSha256Hex(signingSecret, `${orderId}|${paymentId}|${user.uid}`);
        return jsonResponse(
          {
            verified: true,
            duplicate: true,
            razorpayOrderId: orderId,
            razorpayPaymentId: paymentId,
            verificationToken: replayToken,
          },
          200,
          isHttps
        );
      }

      const expectedSig = await hmacSha256Hex(rzp.keySecret, `${orderId}|${paymentId}`);
      if (!constantTimeEqual(signature.toLowerCase(), expectedSig.toLowerCase())) {
        return jsonResponse({ verified: false, error: 'Invalid payment signature.' }, 400, isHttps);
      }

      // Backend Razorpay Payment Status Verification
      const basicAuth = btoa(`${rzp.keyId}:${rzp.keySecret}`);
      const pmtResp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        headers: { Authorization: `Basic ${basicAuth}` },
      });
      if (!pmtResp.ok) {
        return jsonResponse(
          { verified: false, error: `Could not confirm payment status with Razorpay (HTTP ${pmtResp.status}).` },
          502,
          isHttps
        );
      }
      const pmt = (await pmtResp.json()) as {
        order_id?: string;
        status?: string;
        currency?: string;
        amount?: number;
      };
      if (pmt.order_id && pmt.order_id !== orderId) {
        return jsonResponse({ verified: false, error: 'Payment does not match the created order.' }, 400, isHttps);
      }
      if (pmt.status !== 'captured' && pmt.status !== 'authorized') {
        return jsonResponse(
          { verified: false, error: `Razorpay payment status is "${pmt.status || 'unknown'}".` },
          400,
          isHttps
        );
      }
      if (pmt.currency && pmt.currency !== 'INR') {
        return jsonResponse({ verified: false, error: 'Unexpected payment currency.' }, 400, isHttps);
      }
      if (tracked && typeof pmt.amount === 'number' && pmt.amount !== Math.round(tracked.amountInr * 100)) {
        return jsonResponse({ verified: false, error: 'Verified payment amount mismatch.' }, 400, isHttps);
      }

      verifiedPayments.set(paymentId, { orderId, uid: user.uid, verifiedAt: new Date().toISOString() });
      const verificationToken = await hmacSha256Hex(signingSecret, `${orderId}|${paymentId}|${user.uid}`);
      return jsonResponse(
        {
          verified: true,
          duplicate: false,
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
          verificationToken,
        },
        200,
        isHttps
      );
    }

    // --- Transactional Notification Dispatch ---
    if (method === 'POST' && pathname === '/api/notifications/dispatch') {
      const body = await readJsonBody(request);
      const isPrivileged = await isCallerStaffOrAdmin(user, false);
      const targetEmail =
        typeof body.recipientEmail === 'string' && body.recipientEmail.trim()
          ? body.recipientEmail.trim()
          : user.email;
      if (!isPrivileged && targetEmail.toLowerCase() !== user.email.toLowerCase()) {
        return jsonResponse({ error: 'Cannot dispatch notifications to another customer.' }, 403, isHttps);
      }

      let emailResult: Record<string, unknown> | null = null;
      let whatsappResult: Record<string, unknown> | null = null;
      let adminEmailResult: Record<string, unknown> | null = null;
      let adminWhatsappResult: Record<string, unknown> | null = null;

      if (targetEmail && targetEmail.includes('@') && typeof body.subject === 'string' && body.subject.trim()) {
        emailResult = await sendResendEmail(env, {
          to: targetEmail,
          subject: body.subject.trim(),
          text: String(body.body || ''),
        });
      }

      if (
        body.whatsappConsent === true &&
        typeof body.recipientPhone === 'string' &&
        /^\+?[1-9]\d{7,14}$/.test(body.recipientPhone.replace(/[\s\-()]/g, ''))
      ) {
        whatsappResult = await sendWhatsAppMessage(env, {
          to: body.recipientPhone,
          templateName: typeof body.templateName === 'string' && body.templateName ? body.templateName : undefined,
          body: String(body.body || body.subject || ''),
        });
      }

      if (body.alertAdmin === true) {
        const trusted = await resolveTrustedAdminTargets(
          env,
          body.businessAlertWhatsapp,
          body.businessAlertEmail,
          isPrivileged
        );
        if (
          trusted.businessWhatsapp &&
          /^\+?[1-9]\d{7,14}$/.test(trusted.businessWhatsapp.replace(/[\s\-()]/g, ''))
        ) {
          adminWhatsappResult = await sendWhatsAppMessage(env, {
            to: trusted.businessWhatsapp,
            body: String(body.adminBody || body.body || body.subject || ''),
          });
        } else {
          adminWhatsappResult = {
            configured: false,
            sent: false,
            status: 'Not Configured',
            error: 'Admin WhatsApp alert number is not configured.',
          };
        }
        if (trusted.businessEmail && trusted.businessEmail.includes('@')) {
          adminEmailResult = await sendResendEmail(env, {
            to: trusted.businessEmail,
            subject: String(body.adminSubject || body.subject || 'NEXSCAN PRO Alert').slice(0, 160),
            text: String(body.adminBody || body.body || ''),
          });
        }
      }

      return jsonResponse(
        {
          email: emailResult,
          whatsapp: whatsappResult,
          adminEmail: adminEmailResult,
          adminWhatsapp: adminWhatsappResult,
        },
        200,
        isHttps
      );
    }

    // --- Staff/Admin Endpoints ---
    if (method === 'POST' && pathname === '/api/whatsapp/send') {
      if (!(await isCallerStaffOrAdmin(user, false))) {
        return jsonResponse({ error: 'Staff or Administrator privileges required.' }, 403, isHttps);
      }
      const body = await readJsonBody(request);
      if (body.consentConfirmed !== true) {
        return jsonResponse(
          { sent: false, status: 'Blocked', error: 'Customer WhatsApp opt-in consent is required.' },
          400,
          isHttps
        );
      }
      const to = typeof body.to === 'string' ? body.to : '';
      const result = await sendWhatsAppMessage(env, {
        to,
        templateName: typeof body.templateName === 'string' ? body.templateName : undefined,
        languageCode: typeof body.languageCode === 'string' ? body.languageCode : undefined,
        body: typeof body.body === 'string' ? body.body : undefined,
      });
      return jsonResponse(result, result.httpStatus || 200, isHttps);
    }

    if (method === 'POST' && pathname === '/api/email/send') {
      if (!(await isCallerStaffOrAdmin(user, false))) {
        return jsonResponse({ error: 'Staff or Administrator privileges required.' }, 403, isHttps);
      }
      const body = await readJsonBody(request);
      if (
        typeof body.to !== 'string' ||
        !body.to.includes('@') ||
        typeof body.subject !== 'string' ||
        !body.subject.trim()
      ) {
        return jsonResponse({ sent: false, status: 'Invalid Input', error: 'Invalid recipient or subject.' }, 400, isHttps);
      }
      const result = await sendResendEmail(env, {
        to: body.to,
        subject: body.subject,
        text: String(body.text || ''),
      });
      return jsonResponse(result, result.httpStatus || 200, isHttps);
    }

    if (method === 'GET' && pathname === '/api/admin/whatsapp/webhook-events') {
      if (!(await isCallerStaffOrAdmin(user, false))) {
        return jsonResponse({ error: 'Staff or Administrator privileges required.' }, 403, isHttps);
      }
      return jsonResponse({ events: recentWhatsAppEvents }, 200, isHttps);
    }

    // --- Admin-Only Endpoints ---
    if (method === 'POST' && pathname === '/api/admin/payment-mode') {
      if (!(await isCallerStaffOrAdmin(user, true))) {
        return jsonResponse({ error: 'Administrator privileges required.' }, 403, isHttps);
      }
      const body = await readJsonBody(request);
      if (body.mode !== 'test' && body.mode !== 'live') {
        return jsonResponse({ error: 'Payment mode must be "test" or "live".' }, 400, isHttps);
      }
      runtimePaymentModeOverride = body.mode;
      const rzp = resolveRazorpayCredentials(env, body.mode);
      return jsonResponse(
        { mode: body.mode, configured: rzp.configured, error: rzp.configured ? undefined : rzp.error },
        200,
        isHttps
      );
    }

    if (method === 'GET' && pathname === '/api/admin/security-status') {
      if (!(await isCallerStaffOrAdmin(user, true))) {
        return jsonResponse({ error: 'Administrator privileges required.' }, 403, isHttps);
      }
      const envOverride = Boolean(env.ADMIN_PASSCODE);
      return jsonResponse(
        {
          pinConfigured: envOverride || Boolean(claimedPinRecord?.hash),
          envOverride,
          claimedByCurrentUser: claimedPinRecord?.uid === user.uid,
        },
        200,
        isHttps
      );
    }

    if (method === 'POST' && pathname === '/api/admin/setup-pin') {
      if (!(await isCallerStaffOrAdmin(user, true))) {
        return jsonResponse({ error: 'Administrator privileges required.' }, 403, isHttps);
      }
      if (env.ADMIN_PASSCODE) {
        return jsonResponse({ error: 'Admin passcode is managed via server environment secret.' }, 409, isHttps);
      }
      if (claimedPinRecord) {
        return jsonResponse({ error: 'First-admin PIN has already been configured.' }, 409, isHttps);
      }
      const body = await readJsonBody(request);
      const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
      if (pin.length < 6 || pin.length > 64) {
        return jsonResponse({ error: 'Security PIN must be between 6 and 64 characters.' }, 400, isHttps);
      }
      claimedPinRecord = { hash: await hashPinPbkdf2(pin), uid: user.uid };
      return jsonResponse({ configured: true, message: 'Admin security PIN configured.' }, 200, isHttps);
    }

    if (method === 'POST' && pathname === '/api/admin/verify-pin') {
      if (!(await isCallerStaffOrAdmin(user, true))) {
        return jsonResponse({ error: 'Administrator privileges required.' }, 403, isHttps);
      }
      const key = `pin:${user.uid}`;
      const lock = pinFailures.get(key);
      if (lock && lock.lockedUntil > Date.now()) {
        return jsonResponse(
          {
            verified: false,
            error: `Too many failed PIN attempts. Try again in ${Math.ceil((lock.lockedUntil - Date.now()) / 1000)}s.`,
          },
          429,
          isHttps
        );
      }
      const body = await readJsonBody(request);
      const pin = typeof body.pin === 'string' ? body.pin : '';
      if (!pin) return jsonResponse({ verified: false, error: 'PIN is required.' }, 400, isHttps);

      let ok = false;
      if (env.ADMIN_PASSCODE) {
        ok = constantTimeEqual(pin, env.ADMIN_PASSCODE);
      } else if (claimedPinRecord?.hash) {
        ok = await verifyPinPbkdf2(pin, claimedPinRecord.hash);
      } else {
        return jsonResponse({ verified: false, error: 'Admin PIN has not been configured yet.' }, 404, isHttps);
      }

      if (!ok) {
        const next = (lock?.count || 0) + 1;
        pinFailures.set(key, {
          count: next,
          lockedUntil: next >= 5 ? Date.now() + 15 * 60_000 : 0,
        });
        return jsonResponse({ verified: false, error: 'Invalid admin PIN.' }, 401, isHttps);
      }
      pinFailures.delete(key);
      return jsonResponse({ verified: true }, 200, isHttps);
    }

    return jsonResponse({ error: 'API route not found.' }, 404, isHttps);
  },
};
