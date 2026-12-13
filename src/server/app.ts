import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { adminAuth, firebaseProjectId, firestoreDatabaseId } from '../lib/firebase-admin.ts';
import {
  hashPinScrypt,
  isRazorpayLiveKey,
  isRazorpayTestKey,
  timingSafeEqualString,
  verifyMetaWebhookSignature,
  verifyPinScrypt,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../lib/serverSecurity.ts';
import { isPostgresConfigured } from '../db/index.ts';
import {
  checkAttemptLock,
  clearAuthFailure,
  createPostgresBackupSnapshot,
  findVerifiedTransactionByPaymentId,
  getAdminPinConfig,
  getPostgresBackupById,
  getPostgresStats,
  getRazorpayOrderBinding,
  isWebhookProcessedInPg,
  markWebhookProcessedInPg,
  maybeRunAutomatedBackup,
  recordAuthFailure,
  restorePostgresBackupSnapshot,
  saveAdminPinHash,
  saveRazorpayOrderBinding,
  syncRecordsToPostgres,
  upsertUserFromAuth,
  writeServerAuditLog,
  type SyncDatasetPayload,
} from '../db/repository.ts';
import { generateProjectZipBuffer } from '../lib/zipExporter.ts';

const BOOTSTRAP_ADMIN_EMAILS = [
  'mubarakkhan6430@gmail.com',
  'iamaryan6283@gmail.com',
];
const SERVER_SIGNING_SECRET =
  process.env.SERVER_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

let activeRazorpayMode: 'test' | 'live' =
  process.env.RAZORPAY_MODE?.toLowerCase() === 'live' ? 'live' : 'test';

function resolveRazorpayCredentials(modeOverride?: 'test' | 'live'): {
  mode: 'test' | 'live';
  keyId: string;
  keySecret: string;
  configured: boolean;
  liveKeyBlocked: boolean;
  error?: string;
} {
  const mode = modeOverride || activeRazorpayMode;
  if (mode === 'live') {
    const keyId = process.env.RAZORPAY_LIVE_KEY_ID || process.env.RAZORPAY_KEY_ID || '';
    const keySecret = process.env.RAZORPAY_LIVE_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET || '';
    if (!keyId || !keySecret) {
      return {
        mode,
        keyId: '',
        keySecret: '',
        configured: false,
        liveKeyBlocked: false,
        error:
          'Razorpay LIVE credentials (RAZORPAY_LIVE_KEY_ID starting with rzp_live_ and RAZORPAY_LIVE_KEY_SECRET) are not configured on the server.',
      };
    }
    if (!isRazorpayLiveKey(keyId)) {
      return {
        mode,
        keyId: '',
        keySecret: '',
        configured: false,
        liveKeyBlocked: false,
        error: 'LIVE mode requires a Razorpay key starting with rzp_live_. Test keys are rejected in LIVE mode.',
      };
    }
    return { mode, keyId, keySecret, configured: true, liveKeyBlocked: false };
  }

  const keyId = process.env.RAZORPAY_TEST_KEY_ID || process.env.RAZORPAY_KEY_ID || '';
  const keySecret = process.env.RAZORPAY_TEST_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET || '';
  const liveDetected = isRazorpayLiveKey(keyId);
  if (!keyId || !keySecret) {
    return {
      mode,
      keyId: '',
      keySecret: '',
      configured: false,
      liveKeyBlocked: false,
      error:
        'Razorpay TEST credentials (RAZORPAY_TEST_KEY_ID / RAZORPAY_KEY_ID starting with rzp_test_ and secret) are not configured in server secrets.',
    };
  }
  if (liveDetected || !isRazorpayTestKey(keyId)) {
    return {
      mode,
      keyId: '',
      keySecret: '',
      configured: false,
      liveKeyBlocked: liveDetected,
      error: 'LIVE Razorpay keys are blocked while TEST MODE ONLY is active. Switch to Live Mode in Admin Settings or provide rzp_test_ credentials.',
    };
  }
  return { mode, keyId, keySecret, configured: true, liveKeyBlocked: false };
}

// Fallback in-memory stores when running before PostgreSQL credentials are configured
const processedWebhookEvents = new Set<string>();
const createdRazorpayOrders = new Map<
  string,
  { uid: string; amountInr: number; purpose: string; referenceId: string; createdAt: string }
>();
const verifiedPaymentIds = new Map<string, { orderId: string; uid: string; verifiedAt: string }>();
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();
const memoryPinFailures = new Map<string, { count: number; lockedUntil: number }>();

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

const recentWhatsAppWebhookEvents: WhatsAppWebhookEventRecord[] = [];
const processedWhatsAppEventKeys = new Set<string>();
const PLACEHOLDER_BUSINESS_PHONE = '+91 98765 43210';

function recordWhatsAppWebhookEvent(evt: WhatsAppWebhookEventRecord) {
  recentWhatsAppWebhookEvents.unshift(evt);
  if (recentWhatsAppWebhookEvents.length > 50) {
    recentWhatsAppWebhookEvents.length = 50;
  }
}

async function fetchPublicSiteSettings(): Promise<{
  paymentMode?: 'test' | 'live';
  businessAlertWhatsapp?: string;
  whatsappNumber?: string;
  businessAlertEmail?: string;
  contactEmail?: string;
} | null> {
  if (!firebaseProjectId) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/settings/site`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      fields?: Record<string, { stringValue?: string }>;
    };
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

async function resolveTrustedAdminTargets(requestedPhone?: unknown, requestedEmail?: unknown, isPrivileged = false) {
  const envPhone = (process.env.ADMIN_WHATSAPP_NUMBER || '').trim();
  const envEmail = (process.env.ADMIN_ALERT_EMAIL || '').trim();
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

  return {
    businessWhatsapp: pickPhone(),
    businessEmail: pickEmail(),
  };
}

let claimedAdminPinHash: string | null = null;
let claimedAdminUid: string | null = null;

function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const entry = rateLimitStore.get(key);
    if (!entry || now > entry.resetAt) {
      rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (entry.count >= maxRequests) {
      return res.status(429).json({
        error: 'Too many requests. Please wait a moment before trying again.',
      });
    }
    entry.count += 1;
    return next();
  };
}

function getAllowedHosts(req: Request): Set<string> {
  const hosts = new Set<string>();
  const reqHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (typeof reqHost === 'string' && reqHost.trim()) {
    hosts.add(reqHost.split(',')[0].trim().toLowerCase());
  }
  for (const envUrl of [process.env.APP_URL, process.env.URL, process.env.DEPLOY_PRIME_URL]) {
    if (envUrl && /^https?:\/\//i.test(envUrl)) {
      try {
        hosts.add(new URL(envUrl).host.toLowerCase());
      } catch {
        // Ignore invalid URL env
      }
    }
  }
  if (process.env.ALLOWED_ORIGINS) {
    for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
      const cleaned = entry.trim();
      if (!cleaned) continue;
      try {
        hosts.add(/^https?:\/\//i.test(cleaned) ? new URL(cleaned).host.toLowerCase() : cleaned.toLowerCase());
      } catch {
        // Ignore malformed entry
      }
    }
  }
  return hosts;
}

function verifyOriginMiddleware(req: Request, res: Response, next: NextFunction) {
  if (
    req.method === 'GET' ||
    req.method === 'HEAD' ||
    req.method === 'OPTIONS' ||
    req.path === '/api/razorpay/webhook' ||
    req.path === '/api/whatsapp/webhook'
  ) {
    return next();
  }
  const origin = req.headers.origin;
  if (!origin) {
    return next();
  }
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const allowed = getAllowedHosts(req);
    if (allowed.has(originHost)) {
      return next();
    }
    if (
      originHost.startsWith('localhost:') ||
      originHost.startsWith('127.0.0.1:')
    ) {
      return next();
    }
    return res.status(403).json({ error: 'Cross-origin mutation blocked by security policy.' });
  } catch {
    return res.status(403).json({ error: 'Malformed Origin header.' });
  }
}

export interface AuthedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
    idToken: string;
    name?: string;
    picture?: string;
  };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!adminAuth) {
    return res.status(503).json({ error: 'Firebase project is not initialized on server.' });
  }
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization Bearer token.' });
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Empty ID token.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.authUser = {
      uid: decoded.uid,
      email: decoded.email || '',
      emailVerified: Boolean(decoded.email_verified),
      idToken,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      picture: typeof decoded.picture === 'string' ? decoded.picture : undefined,
    };
    if (isPostgresConfigured()) {
      upsertUserFromAuth({
        uid: decoded.uid,
        email: decoded.email || '',
        displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
        photoUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      }).catch(() => {
        // Non-fatal background sync on auth
      });
    }
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

async function checkFirestoreDocActive(
  collectionName: 'admins' | 'staff',
  uid: string,
  idToken: string
): Promise<boolean> {
  if (!firebaseProjectId) return false;
  const safeUid = uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodeURIComponent(
    firestoreDatabaseId
  )}/documents/${collectionName}/${encodeURIComponent(safeUid)}`;

  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return false;
    const data = (await resp.json()) as {
      fields?: { status?: { stringValue?: string } };
    };
    return data.fields?.status?.stringValue === 'active';
  } catch {
    return false;
  }
}

async function isCallerStaffOrAdmin(user: NonNullable<AuthedRequest['authUser']>, adminOnly: boolean): Promise<boolean> {
  if (!user.emailVerified) return false;
  if (BOOTSTRAP_ADMIN_EMAILS.some((e) => e.toLowerCase() === user.email.toLowerCase())) return true;
  if (await checkFirestoreDocActive('admins', user.uid, user.idToken)) return true;
  if (!adminOnly && (await checkFirestoreDocActive('staff', user.uid, user.idToken))) return true;
  return false;
}

async function requireRole(req: AuthedRequest, res: Response, next: NextFunction, adminOnly: boolean) {
  const user = req.authUser;
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (!user.emailVerified) {
    return res.status(403).json({ error: 'Verified email is required for administrative actions.' });
  }
  if (await isCallerStaffOrAdmin(user, adminOnly)) {
    return next();
  }
  return res.status(403).json({
    error: adminOnly
      ? 'Administrator privileges required.'
      : 'Staff or Administrator privileges required.',
  });
}

const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction) =>
  requireRole(req, res, next, true);
const requireStaffOrAdmin = (req: AuthedRequest, res: Response, next: NextFunction) =>
  requireRole(req, res, next, false);

async function sendWhatsAppMessage(params: {
  to: string;
  templateName?: string;
  languageCode?: string;
  body?: string;
}) {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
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

  const waResponse = await fetch(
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
  let waData: Record<string, unknown> = {};
  try {
    waData = (await waResponse.json()) as Record<string, unknown>;
  } catch {
    waData = {};
  }

  if (!waResponse.ok) {
    const errObj = waData.error as
      | { message?: string; code?: number; error_subcode?: number; type?: string }
      | undefined;
    const reason = errObj?.message
      ? `Meta WhatsApp API (${errObj.code ?? waResponse.status}): ${errObj.message}`
      : `WhatsApp API rejected the message request (HTTP ${waResponse.status}).`;
    return {
      configured: true,
      sent: false,
      status: 'Failed',
      httpStatus: waResponse.status,
      error: reason,
      details: waData,
    };
  }

  const messagesArr = Array.isArray(waData.messages)
    ? (waData.messages as Array<{ id?: string }>)
    : [];
  const messageId = messagesArr[0]?.id || null;
  return { configured: true, sent: true, status: 'Sent', messageId, response: waData };
}

async function sendResendEmail(params: { to: string; subject: string; text: string }) {
  const resendKey = process.env.RESEND_API_KEY;
  const emailFrom = (process.env.EMAIL_FROM || '').trim() || 'NEXSCAN PRO <onboarding@resend.dev>';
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

async function fetchRazorpayPaymentRecord(params: {
  paymentId: string;
  keyId: string;
  keySecret: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  payment?: {
    id: string;
    order_id?: string;
    status?: string;
    amount?: number;
    currency?: string;
    captured?: boolean;
  };
  error?: string;
}> {
  const authString = Buffer.from(`${params.keyId}:${params.keySecret}`).toString('base64');
  const resp = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.paymentId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Basic ${authString}`,
      },
    }
  );
  let data: Record<string, unknown> = {};
  try {
    data = (await resp.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!resp.ok) {
    const errObj = data.error as { description?: string } | undefined;
    return {
      ok: false,
      statusCode: resp.status,
      error: errObj?.description || `Razorpay payment status lookup failed (HTTP ${resp.status}).`,
    };
  }
  return {
    ok: true,
    statusCode: resp.status,
    payment: {
      id: String(data.id || ''),
      order_id: typeof data.order_id === 'string' ? data.order_id : undefined,
      status: typeof data.status === 'string' ? data.status : undefined,
      amount: typeof data.amount === 'number' ? data.amount : undefined,
      currency: typeof data.currency === 'string' ? data.currency : undefined,
      captured: typeof data.captured === 'boolean' ? data.captured : undefined,
    },
  };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Secure HTTP headers (iframe-compatible: avoids X-Frame-Options)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(verifyOriginMiddleware);

  // --- Razorpay Webhook Route (Raw Body MUST be parsed before express.json()) ---
  app.post(
    '/api/razorpay/webhook',
    createRateLimiter(60, 60_000),
    express.raw({ type: 'application/json', limit: '512kb' }),
    async (req: Request, res: Response) => {
      const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
      if (!webhookSecret) {
        return res.status(503).json({
          configured: false,
          error: 'RAZORPAY_WEBHOOK_SECRET is not configured on the server.',
        });
      }

      const signature = req.headers['x-razorpay-signature'];
      if (typeof signature !== 'string' || !signature) {
        return res.status(400).json({ error: 'Missing X-Razorpay-Signature header.' });
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
      if (!verifyRazorpayWebhookSignature({ rawBody, signature, webhookSecret })) {
        return res.status(401).json({ error: 'Invalid webhook signature.' });
      }

      let eventPayload: Record<string, unknown> = {};
      try {
        eventPayload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
      } catch {
        return res.status(400).json({ error: 'Invalid JSON webhook body.' });
      }

      const eventHeaderId = req.headers['x-razorpay-event-id'];
      const fallbackHash = crypto.createHash('sha256').update(rawBody).digest('hex');
      const eventKey = typeof eventHeaderId === 'string' && eventHeaderId ? eventHeaderId : fallbackHash;

      if (processedWebhookEvents.has(eventKey) || (await isWebhookProcessedInPg(eventKey))) {
        return res.status(200).json({ received: true, status: 'duplicate_ignored', eventKey });
      }

      processedWebhookEvents.add(eventKey);
      const eventType = typeof eventPayload.event === 'string' ? eventPayload.event : 'unknown';
      const payloadObj = eventPayload.payload as
        | Record<string, { entity?: { id?: string; order_id?: string; notes?: Record<string, string> } }>
        | undefined;
      const paymentEntity = payloadObj?.payment?.entity;
      const paymentId = paymentEntity?.id || '';
      const orderId = paymentEntity?.order_id || payloadObj?.order?.entity?.id || '';
      const notesUid = paymentEntity?.notes?.userId || '';

      if (
        (eventType === 'payment.captured' || eventType === 'order.paid') &&
        paymentId &&
        orderId &&
        !verifiedPaymentIds.has(paymentId)
      ) {
        verifiedPaymentIds.set(paymentId, {
          orderId,
          uid: notesUid,
          verifiedAt: new Date().toISOString(),
        });
      }

      await markWebhookProcessedInPg({
        eventKey,
        eventType,
        paymentId,
        payloadHash: fallbackHash,
      });

      return res.status(200).json({
        received: true,
        status: 'processed',
        eventKey,
        eventType,
      });
    }
  );

  // --- Meta WhatsApp Cloud API Webhook Verification & Incoming Events (Raw Body BEFORE express.json()) ---
  app.get('/api/whatsapp/webhook', (req: Request, res: Response) => {
    const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    if (!verifyToken) {
      return res.status(503).json({
        configured: false,
        error: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured on the server.',
      });
    }
    const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
    const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
    const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

    if (mode === 'subscribe' && token && timingSafeEqualString(token, verifyToken)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(challenge);
    }
    return res.status(403).json({ error: 'WhatsApp webhook verification failed.' });
  });

  app.post(
    '/api/whatsapp/webhook',
    createRateLimiter(120, 60_000),
    express.raw({ type: 'application/json', limit: '512kb' }),
    async (req: Request, res: Response) => {
      const appSecret = process.env.WHATSAPP_APP_SECRET;
      if (!appSecret) {
        return res.status(503).json({
          configured: false,
          error: 'WHATSAPP_APP_SECRET is not configured on the server for X-Hub-Signature-256 verification.',
        });
      }

      const sigHeader = req.headers['x-hub-signature-256'];
      if (typeof sigHeader !== 'string' || !sigHeader) {
        return res.status(400).json({ error: 'Missing X-Hub-Signature-256 header.' });
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
      if (!verifyMetaWebhookSignature({ rawBody, signatureHeader: sigHeader, appSecret })) {
        return res.status(401).json({ error: 'Invalid WhatsApp webhook signature.' });
      }

      let bodyObj: Record<string, unknown> = {};
      try {
        bodyObj = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
      } catch {
        return res.status(400).json({ error: 'Invalid JSON webhook body.' });
      }

      const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
      if (processedWhatsAppEventKeys.has(payloadHash)) {
        return res.status(200).json({ received: true, status: 'duplicate_ignored' });
      }
      processedWhatsAppEventKeys.add(payloadHash);

      const entries = Array.isArray(bodyObj.entry) ? (bodyObj.entry as Array<Record<string, unknown>>) : [];
      let processedCount = 0;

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
            const summary = firstErr
              ? `Delivery ${st.status || 'unknown'} (${firstErr.code ?? ''}): ${firstErr.title || firstErr.message || 'error'}`
              : `Delivery status: ${st.status || 'unknown'}`;
            recordWhatsAppWebhookEvent({
              id: `wa_evt_${Date.now().toString(36)}_${processedCount}`,
              receivedAt: new Date().toISOString(),
              kind: 'status',
              wamid: String(st.id || ''),
              fromOrRecipient: String(st.recipient_id || ''),
              statusOrType: String(st.status || 'unknown'),
              summary,
              errorCode: firstErr?.code ? String(firstErr.code) : undefined,
            });
            processedCount += 1;
          }

          const incomingMsgs = Array.isArray(val.messages)
            ? (val.messages as Array<{
                id?: string;
                from?: string;
                type?: string;
                text?: { body?: string };
              }>)
            : [];
          for (const msg of incomingMsgs) {
            const preview = msg.text?.body ? msg.text.body.slice(0, 160) : `[${msg.type || 'message'}]`;
            recordWhatsAppWebhookEvent({
              id: `wa_msg_${Date.now().toString(36)}_${processedCount}`,
              receivedAt: new Date().toISOString(),
              kind: 'message',
              wamid: String(msg.id || ''),
              fromOrRecipient: String(msg.from || ''),
              statusOrType: String(msg.type || 'text'),
              summary: preview,
            });
            processedCount += 1;
          }
        }
      }

      if (processedCount > 0) {
        await writeServerAuditLog({
          actorUid: 'whatsapp_webhook',
          actorEmail: 'webhook@meta.whatsapp',
          actorRole: 'system',
          action: 'WHATSAPP_WEBHOOK_EVENT',
          targetCollection: 'notification_logs',
          targetId: payloadHash.slice(0, 24),
          summary: `Processed ${processedCount} verified WhatsApp webhook event(s).`,
        });
      }

      return res.status(200).json({ received: true, status: 'processed', processedCount });
    }
  );

  app.use(express.json({ limit: '5mb' }));

  // --- Health & Integration Status ---
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'nexscan-pro', timestamp: new Date().toISOString() });
  });

  app.get('/api/integrations/status', async (req: Request, res: Response) => {
    const rzp = resolveRazorpayCredentials();
    const webhookConfigured = Boolean(process.env.RAZORPAY_WEBHOOK_SECRET);
    const whatsappConfigured = Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    const emailConfigured = Boolean(process.env.RESEND_API_KEY);
    const configuredFrom = (process.env.EMAIL_FROM || '').trim();
    const usingSandboxSender = !configuredFrom || configuredFrom.includes('onboarding@resend.dev');
    const pgPin = await getAdminPinConfig();
    const adminPinConfigured = Boolean(process.env.ADMIN_PASSCODE || claimedAdminPinHash || pgPin?.pinHash);

    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    const derivedOrigin =
      process.env.URL ||
      (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL' ? process.env.APP_URL : '') ||
      (host ? `${proto}://${host}` : '');

    res.json({
      razorpay: {
        configured: rzp.configured,
        webhookConfigured,
        mode: rzp.mode,
        testModeOnly: rzp.mode === 'test',
        liveKeyBlocked: rzp.liveKeyBlocked,
        keyId: rzp.configured ? rzp.keyId : null,
        status: rzp.configured ? 'Configured' : 'Not Configured',
      },
      whatsapp: {
        configured: whatsappConfigured,
        webhookVerifyConfigured: Boolean(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN),
        webhookSecretConfigured: Boolean(process.env.WHATSAPP_APP_SECRET),
        businessAccountConfigured: Boolean(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID),
        status: whatsappConfigured ? 'Configured' : 'Not Configured',
      },
      email: {
        configured: emailConfigured,
        fromConfigured: Boolean(configuredFrom),
        usingSandboxSender,
        status: emailConfigured ? 'Configured' : 'Not Configured',
      },
      postgres: {
        configured: isPostgresConfigured(),
        status: isPostgresConfigured() ? 'Configured' : 'Not Configured',
      },
      adminSecurity: {
        pinConfigured: adminPinConfigured,
        envOverride: Boolean(process.env.ADMIN_PASSCODE),
      },
      urls: {
        baseUrl: derivedOrigin || null,
        webhookUrl: derivedOrigin ? `${derivedOrigin.replace(/\/$/, '')}/api/razorpay/webhook` : null,
        whatsappWebhookUrl: derivedOrigin
          ? `${derivedOrigin.replace(/\/$/, '')}/api/whatsapp/webhook`
          : null,
      },
    });
  });

  app.post(
    '/api/admin/payment-mode',
    createRateLimiter(15, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const nextMode = req.body?.mode;
      if (nextMode !== 'test' && nextMode !== 'live') {
        return res.status(400).json({ error: 'Payment mode must be "test" or "live".' });
      }
      activeRazorpayMode = nextMode;
      const rzp = resolveRazorpayCredentials(nextMode);
      await writeServerAuditLog({
        actorUid: req.authUser!.uid,
        actorEmail: req.authUser!.email,
        actorRole: 'Admin',
        action: 'PAYMENT_MODE_CHANGE',
        targetCollection: 'settings',
        targetId: 'payment_mode',
        summary: `Switched Razorpay checkout mode to ${nextMode.toUpperCase()}.`,
      });
      return res.json({
        mode: activeRazorpayMode,
        configured: rzp.configured,
        error: rzp.configured ? undefined : rzp.error,
      });
    }
  );

  // --- Razorpay Order Creation (TEST / LIVE Mode Aware) ---
  app.post(
    '/api/razorpay/create-order',
    createRateLimiter(25, 60_000),
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const site = await fetchPublicSiteSettings();
      const effectiveMode: 'test' | 'live' =
        activeRazorpayMode === 'live' || site?.paymentMode === 'live' ? 'live' : 'test';
      const rzp = resolveRazorpayCredentials(effectiveMode);

      if (!rzp.configured) {
        return res.status(rzp.liveKeyBlocked ? 403 : 503).json({
          configured: false,
          mode: rzp.mode,
          error: rzp.error,
        });
      }

      const { keyId, keySecret, mode } = rzp;
      const { amountInr, purpose, referenceId, receipt } = req.body || {};
      const numericAmount = Number(amountInr);
      if (!Number.isFinite(numericAmount) || numericAmount < 1 || numericAmount > 5_000_000) {
        return res.status(400).json({ error: 'Invalid payment amount (minimum ₹1 for Razorpay checkout).' });
      }
      if (typeof purpose !== 'string' || typeof referenceId !== 'string' || !referenceId.trim()) {
        return res.status(400).json({ error: 'Missing payment purpose or reference ID.' });
      }

      const safeReceipt =
        typeof receipt === 'string' && receipt.trim()
          ? receipt.trim().slice(0, 40)
          : `NXP_${Date.now().toString(36).toUpperCase()}`;

      try {
        const authString = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authString}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: Math.round(numericAmount * 100),
            currency: 'INR',
            receipt: safeReceipt,
            notes: {
              userId: req.authUser?.uid || '',
              purpose: purpose.slice(0, 40),
              referenceId: referenceId.slice(0, 80),
              mode,
            },
          }),
        });

        const rzpJson = (await rzpResponse.json()) as Record<string, unknown>;
        if (!rzpResponse.ok) {
          return res.status(rzpResponse.status).json({
            configured: true,
            mode,
            error: 'Razorpay order creation failed.',
            details: rzpJson,
          });
        }

        if (typeof rzpJson.id === 'string' && req.authUser?.uid) {
          createdRazorpayOrders.set(rzpJson.id, {
            uid: req.authUser.uid,
            amountInr: numericAmount,
            purpose: purpose.slice(0, 40),
            referenceId: referenceId.slice(0, 80),
            createdAt: new Date().toISOString(),
          });
          await saveRazorpayOrderBinding({
            orderId: rzpJson.id,
            uid: req.authUser.uid,
            amountInr: numericAmount,
            purpose: purpose.slice(0, 40),
            referenceId: referenceId.slice(0, 80),
          });
        }

        return res.json({
          configured: true,
          mode,
          keyId,
          order: rzpJson,
        });
      } catch (err) {
        return res.status(502).json({
          configured: true,
          mode,
          error: err instanceof Error ? err.message : 'Unable to reach Razorpay API.',
        });
      }
    }
  );

  // --- Razorpay Payment Signature + Backend Status Verification (TEST / LIVE Mode Aware) ---
  app.post(
    '/api/razorpay/verify-payment',
    createRateLimiter(25, 60_000),
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const site = await fetchPublicSiteSettings();
      const effectiveMode: 'test' | 'live' =
        activeRazorpayMode === 'live' || site?.paymentMode === 'live' ? 'live' : 'test';
      const rzp = resolveRazorpayCredentials(effectiveMode);
      if (!rzp.configured) {
        return res.status(rzp.liveKeyBlocked ? 403 : 503).json({
          configured: false,
          verified: false,
          mode: rzp.mode,
          error: rzp.error,
        });
      }
      const { keyId, keySecret } = rzp;

      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
      if (
        typeof razorpay_order_id !== 'string' ||
        typeof razorpay_payment_id !== 'string' ||
        typeof razorpay_signature !== 'string' ||
        !/^order_[A-Za-z0-9]+$/.test(razorpay_order_id) ||
        !/^pay_[A-Za-z0-9]+$/.test(razorpay_payment_id) ||
        !razorpay_signature
      ) {
        return res.status(400).json({ verified: false, error: 'Missing or malformed Razorpay verification fields.' });
      }

      const uid = req.authUser?.uid || '';
      const trackedOrder =
        createdRazorpayOrders.get(razorpay_order_id) || (await getRazorpayOrderBinding(razorpay_order_id));
      if (trackedOrder && trackedOrder.uid !== uid) {
        return res.status(403).json({ verified: false, error: 'Order ownership mismatch.' });
      }

      const pgExisting = await findVerifiedTransactionByPaymentId(razorpay_payment_id);
      if (pgExisting && pgExisting.status === 'verified') {
        if (pgExisting.userId !== uid || pgExisting.razorpayOrderId !== razorpay_order_id) {
          return res.status(409).json({ verified: false, error: 'Duplicate payment ID conflict.' });
        }
        const replayToken = crypto
          .createHmac('sha256', SERVER_SIGNING_SECRET)
          .update(`${razorpay_order_id}|${razorpay_payment_id}|${pgExisting.userId}`)
          .digest('hex');
        return res.json({
          verified: true,
          duplicate: true,
          razorpayOrderId: razorpay_order_id,
          razorpayPaymentId: razorpay_payment_id,
          verificationToken: replayToken,
        });
      }

      if (verifiedPaymentIds.has(razorpay_payment_id)) {
        const existing = verifiedPaymentIds.get(razorpay_payment_id)!;
        if ((existing.uid && existing.uid !== uid) || existing.orderId !== razorpay_order_id) {
          return res.status(409).json({ verified: false, error: 'Duplicate payment ID conflict.' });
        }
        const replayToken = crypto
          .createHmac('sha256', SERVER_SIGNING_SECRET)
          .update(`${razorpay_order_id}|${razorpay_payment_id}|${uid}`)
          .digest('hex');
        return res.json({
          verified: true,
          duplicate: true,
          razorpayOrderId: razorpay_order_id,
          razorpayPaymentId: razorpay_payment_id,
          verificationToken: replayToken,
        });
      }

      if (
        !verifyRazorpayPaymentSignature({
          orderId: razorpay_order_id,
          paymentId: razorpay_payment_id,
          signature: razorpay_signature,
          keySecret,
        })
      ) {
        return res.status(400).json({ verified: false, error: 'Invalid payment signature.' });
      }

      // Server-side Razorpay payment status verification
      try {
        const paymentLookup = await fetchRazorpayPaymentRecord({
          paymentId: razorpay_payment_id,
          keyId,
          keySecret,
        });
        if (!paymentLookup.ok || !paymentLookup.payment) {
          return res.status(502).json({
            verified: false,
            error: paymentLookup.error || 'Could not confirm payment status with Razorpay.',
          });
        }
        const pmt = paymentLookup.payment;
        if (pmt.order_id && pmt.order_id !== razorpay_order_id) {
          return res.status(400).json({ verified: false, error: 'Payment does not match the created order.' });
        }
        if (pmt.status !== 'captured' && pmt.status !== 'authorized') {
          return res.status(400).json({
            verified: false,
            error: `Razorpay payment status is "${pmt.status || 'unknown'}" (expected captured or authorized).`,
          });
        }
        if (pmt.currency && pmt.currency !== 'INR') {
          return res.status(400).json({ verified: false, error: 'Unexpected payment currency.' });
        }
        if (trackedOrder && typeof pmt.amount === 'number') {
          const expectedPaise = Math.round(trackedOrder.amountInr * 100);
          if (pmt.amount !== expectedPaise) {
            return res.status(400).json({ verified: false, error: 'Verified payment amount mismatch.' });
          }
        }
      } catch (err) {
        return res.status(502).json({
          verified: false,
          error: err instanceof Error ? err.message : 'Unable to verify payment status with Razorpay.',
        });
      }

      verifiedPaymentIds.set(razorpay_payment_id, {
        orderId: razorpay_order_id,
        uid,
        verifiedAt: new Date().toISOString(),
      });

      const verificationToken = crypto
        .createHmac('sha256', SERVER_SIGNING_SECRET)
        .update(`${razorpay_order_id}|${razorpay_payment_id}|${uid}`)
        .digest('hex');

      return res.json({
        verified: true,
        duplicate: false,
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        verificationToken,
      });
    }
  );

  // --- Official WhatsApp Business Cloud API (Staff/Admin Only) ---
  app.post(
    '/api/whatsapp/send',
    createRateLimiter(20, 60_000),
    requireAuth,
    requireStaffOrAdmin,
    async (req: AuthedRequest, res: Response) => {
      const { to, templateName, languageCode, body, consentConfirmed } = req.body || {};
      if (consentConfirmed !== true) {
        return res.status(400).json({
          sent: false,
          status: 'Blocked',
          error: 'Customer WhatsApp opt-in consent is required before sending messages.',
        });
      }
      if (typeof to !== 'string' || !/^\+?[1-9]\d{7,14}$/.test(to.replace(/[\s\-()]/g, ''))) {
        return res.status(400).json({
          sent: false,
          status: 'Invalid Recipient',
          error: 'Recipient phone number must be a valid international phone number.',
        });
      }
      try {
        const result = await sendWhatsAppMessage({ to, templateName, languageCode, body });
        if (result.httpStatus) {
          return res.status(result.httpStatus).json(result);
        }
        return res.json(result);
      } catch (err) {
        return res.status(502).json({
          configured: true,
          sent: false,
          status: 'Failed',
          error: err instanceof Error ? err.message : 'Unable to reach WhatsApp Cloud API.',
        });
      }
    }
  );

  // --- Email Notification Integration (Staff/Admin Only) ---
  app.post(
    '/api/email/send',
    createRateLimiter(20, 60_000),
    requireAuth,
    requireStaffOrAdmin,
    async (req: AuthedRequest, res: Response) => {
      const { to, subject, text } = req.body || {};
      if (typeof to !== 'string' || !to.includes('@') || typeof subject !== 'string' || !subject.trim()) {
        return res.status(400).json({ sent: false, status: 'Invalid Input', error: 'Invalid recipient or subject.' });
      }
      try {
        const result = await sendResendEmail({ to, subject, text: String(text || '') });
        if (result.httpStatus) {
          return res.status(result.httpStatus).json(result);
        }
        return res.json(result);
      } catch (err) {
        return res.status(502).json({
          configured: true,
          sent: false,
          status: 'Failed',
          error: err instanceof Error ? err.message : 'Email provider request failed.',
        });
      }
    }
  );

  // --- Admin WhatsApp Webhook Event Diagnostics (Staff/Admin Only) ---
  app.get(
    '/api/admin/whatsapp/webhook-events',
    requireAuth,
    requireStaffOrAdmin,
    (_req: AuthedRequest, res: Response) => {
      return res.json({ events: recentWhatsAppWebhookEvents });
    }
  );

  // --- Transactional Notification Dispatcher (Customer + Business Admin Alerts) ---
  app.post(
    '/api/notifications/dispatch',
    createRateLimiter(25, 60_000),
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const user = req.authUser!;
      const {
        recipientEmail,
        recipientPhone,
        whatsappConsent,
        subject,
        body,
        templateName,
        alertAdmin,
        businessAlertWhatsapp,
        businessAlertEmail,
        adminSubject,
        adminBody,
      } = req.body || {};
      const isPrivileged = await isCallerStaffOrAdmin(user, false);
      const targetEmail =
        typeof recipientEmail === 'string' && recipientEmail.trim()
          ? recipientEmail.trim()
          : user.email;

      if (!isPrivileged && targetEmail.toLowerCase() !== user.email.toLowerCase()) {
        return res.status(403).json({ error: 'Cannot dispatch notifications to another customer.' });
      }

      let emailResult: Record<string, unknown> | null = null;
      let whatsappResult: Record<string, unknown> | null = null;
      let adminEmailResult: Record<string, unknown> | null = null;
      let adminWhatsappResult: Record<string, unknown> | null = null;

      if (targetEmail && targetEmail.includes('@') && typeof subject === 'string' && subject.trim()) {
        try {
          emailResult = await sendResendEmail({
            to: targetEmail,
            subject: subject.trim(),
            text: String(body || ''),
          });
        } catch (err) {
          emailResult = { sent: false, status: 'Failed', error: err instanceof Error ? err.message : 'Email failed' };
        }
      }

      if (
        whatsappConsent === true &&
        typeof recipientPhone === 'string' &&
        /^\+?[1-9]\d{7,14}$/.test(recipientPhone.replace(/[\s\-()]/g, ''))
      ) {
        try {
          whatsappResult = await sendWhatsAppMessage({
            to: recipientPhone,
            templateName: typeof templateName === 'string' && templateName ? templateName : undefined,
            body: String(body || subject || ''),
          });
        } catch (err) {
          whatsappResult = { sent: false, status: 'Failed', error: err instanceof Error ? err.message : 'WhatsApp failed' };
        }
      }

      if (alertAdmin === true) {
        const trusted = await resolveTrustedAdminTargets(
          businessAlertWhatsapp,
          businessAlertEmail,
          isPrivileged
        );
        const bizPhone = trusted.businessWhatsapp;
        if (bizPhone && /^\+?[1-9]\d{7,14}$/.test(bizPhone.replace(/[\s\-()]/g, ''))) {
          try {
            adminWhatsappResult = await sendWhatsAppMessage({
              to: bizPhone,
              body: String(adminBody || body || subject || ''),
            });
          } catch (err) {
            adminWhatsappResult = {
              sent: false,
              status: 'Failed',
              error: err instanceof Error ? err.message : 'Business WhatsApp alert failed',
            };
          }
        } else {
          adminWhatsappResult = {
            configured: false,
            sent: false,
            status: 'Not Configured',
            error: 'Admin WhatsApp alert number is not configured in ADMIN_WHATSAPP_NUMBER or Admin CRM Settings.',
          };
        }

        const bizEmail = trusted.businessEmail;
        if (bizEmail && bizEmail.includes('@')) {
          try {
            adminEmailResult = await sendResendEmail({
              to: bizEmail,
              subject: String(adminSubject || subject || 'NEXSCAN PRO Alert').slice(0, 160),
              text: String(adminBody || body || ''),
            });
          } catch (err) {
            adminEmailResult = {
              sent: false,
              status: 'Failed',
              error: err instanceof Error ? err.message : 'Admin email alert failed',
            };
          }
        }
      }

      return res.json({
        email: emailResult,
        whatsapp: whatsappResult,
        adminEmail: adminEmailResult,
        adminWhatsapp: adminWhatsappResult,
      });
    }
  );

  // --- Public Contact Inquiry Route ---
  app.post(
    '/api/contact/inquiry',
    createRateLimiter(10, 60_000),
    async (req: Request, res: Response) => {
      const { name, email, phone, message } = req.body || {};
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        typeof email !== 'string' ||
        !email.includes('@') ||
        typeof message !== 'string' ||
        !message.trim()
      ) {
        return res.status(400).json({ error: 'Name, valid email, and inquiry message are required.' });
      }
      const trusted = await resolveTrustedAdminTargets(undefined, undefined, false);
      const targetEmail = trusted.businessEmail;
      const summary = `New NEXSCAN PRO Website Inquiry\nName: ${name.trim()}\nEmail: ${email.trim()}\nPhone: ${String(
        phone || 'N/A'
      ).trim()}\n\nMessage:\n${message.trim()}`;

      let emailStatus: Record<string, unknown> = { status: 'Not Configured', sent: false };
      let whatsappStatus: Record<string, unknown> | null = null;
      try {
        emailStatus = await sendResendEmail({
          to: targetEmail,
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
          whatsappStatus = await sendWhatsAppMessage({ to: trusted.businessWhatsapp, body: summary });
        } catch (err) {
          whatsappStatus = { status: 'Failed', sent: false, error: err instanceof Error ? err.message : 'WhatsApp failed' };
        }
      }

      return res.json({
        received: true,
        email: emailStatus,
        whatsapp: whatsappStatus,
      });
    }
  );

  // --- Admin Secondary Security PIN Setup & Verification (Admin Only + Persistent + Lockout) ---
  app.get('/api/admin/security-status', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const envConfigured = Boolean(process.env.ADMIN_PASSCODE);
    const pgPin = await getAdminPinConfig();
    res.json({
      pinConfigured: envConfigured || Boolean(claimedAdminPinHash) || Boolean(pgPin?.pinHash),
      envOverride: envConfigured,
      claimedByCurrentUser:
        claimedAdminUid === req.authUser?.uid || pgPin?.claimedByUid === req.authUser?.uid,
    });
  });

  app.post(
    '/api/admin/setup-pin',
    createRateLimiter(10, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      if (process.env.ADMIN_PASSCODE) {
        return res.status(409).json({ error: 'Admin passcode is managed via server environment secret.' });
      }
      const pgPin = await getAdminPinConfig();
      if (claimedAdminPinHash || pgPin?.pinHash) {
        return res.status(409).json({ error: 'First-admin PIN has already been configured.' });
      }
      const { pin } = req.body || {};
      if (typeof pin !== 'string' || pin.trim().length < 6 || pin.trim().length > 64) {
        return res.status(400).json({ error: 'Security PIN must be between 6 and 64 characters.' });
      }
      const hash = hashPinScrypt(pin.trim());
      claimedAdminPinHash = hash;
      claimedAdminUid = req.authUser!.uid;
      await saveAdminPinHash(hash, req.authUser!.uid);
      await writeServerAuditLog({
        actorUid: req.authUser!.uid,
        actorEmail: req.authUser!.email,
        actorRole: 'Admin',
        action: 'ADMIN_PIN_CONFIGURED',
        targetCollection: 'admin_security_config',
        targetId: 'primary',
        summary: 'Admin secondary scrypt security PIN configured.',
      });
      return res.json({ configured: true, message: 'Admin security PIN configured.' });
    }
  );

  app.post(
    '/api/admin/verify-pin',
    createRateLimiter(15, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const attemptKey = `pin:${req.authUser!.uid}`;
      const memLock = memoryPinFailures.get(attemptKey);
      if (memLock && memLock.lockedUntil > Date.now()) {
        return res.status(429).json({
          verified: false,
          error: `Too many failed PIN attempts. Try again in ${Math.ceil((memLock.lockedUntil - Date.now()) / 1000)}s.`,
        });
      }
      const dbLock = await checkAttemptLock(attemptKey);
      if (dbLock.locked) {
        return res.status(429).json({
          verified: false,
          error: `Too many failed PIN attempts. Try again in ${dbLock.retryAfterSec}s.`,
        });
      }

      const { pin } = req.body || {};
      if (typeof pin !== 'string' || !pin) {
        return res.status(400).json({ verified: false, error: 'PIN is required.' });
      }

      let ok = false;
      const envPasscode = process.env.ADMIN_PASSCODE;
      if (envPasscode) {
        const provided = Buffer.from(pin, 'utf8');
        const expected = Buffer.from(envPasscode, 'utf8');
        ok = provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
      } else {
        const pgPin = await getAdminPinConfig();
        const storedHash = pgPin?.pinHash || claimedAdminPinHash;
        if (!storedHash) {
          return res.status(404).json({ verified: false, error: 'Admin PIN has not been configured yet.' });
        }
        ok = verifyPinScrypt(pin, storedHash);
      }

      if (!ok) {
        const prev = memoryPinFailures.get(attemptKey)?.count || 0;
        const next = prev + 1;
        memoryPinFailures.set(attemptKey, {
          count: next,
          lockedUntil: next >= 5 ? Date.now() + 15 * 60_000 : 0,
        });
        await recordAuthFailure(attemptKey, 5, 15);
        await writeServerAuditLog({
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          actorRole: 'Admin',
          action: 'ADMIN_PIN_FAILED',
          targetCollection: 'auth_attempts',
          targetId: attemptKey,
          summary: `Failed admin PIN verification attempt (${next}/5).`,
        });
        return res.status(401).json({ verified: false, error: 'Invalid admin PIN.' });
      }

      memoryPinFailures.delete(attemptKey);
      await clearAuthFailure(attemptKey);
      return res.json({ verified: true });
    }
  );

  // --- PostgreSQL Sync, Automated Snapshot, Backup, Restore & ZIP Export ---
  app.post(
    '/api/db/sync-record',
    createRateLimiter(60, 60_000),
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (!isPostgresConfigured()) {
        return res.json({ synced: false, configured: false });
      }
      const user = req.authUser!;
      const body = (req.body || {}) as SyncDatasetPayload;
      const isPrivileged = await isCallerStaffOrAdmin(user, false);

      // Non-staff users can only sync records belonging strictly to their own uid
      const filterOwned = (rows?: Array<Record<string, unknown>>, ownerField = 'userId') =>
        (rows || []).filter((r) => isPrivileged || r[ownerField] === user.uid);

      const safePayload: SyncDatasetPayload = {
        users: filterOwned(body.users, 'uid'),
        memberships: filterOwned(body.memberships),
        orders: filterOwned(body.orders),
        projects: filterOwned(body.projects),
        transactions: filterOwned(body.transactions),
        refunds: filterOwned(body.refunds),
        creditWallets: filterOwned(body.creditWallets),
        creditLedger: filterOwned(body.creditLedger),
        tickets: filterOwned(body.tickets),
        messages: filterOwned(body.messages),
        notifications: filterOwned(body.notifications, 'recipientUid'),
        notificationLogs: isPrivileged ? body.notificationLogs : undefined,
        files: filterOwned(body.files, 'ownerId'),
        reviews: filterOwned(body.reviews),
        socialRequests: filterOwned(body.socialRequests),
        plans: isPrivileged ? body.plans : undefined,
        categories: isPrivileged ? body.categories : undefined,
        services: isPrivileged ? body.services : undefined,
        coupons: isPrivileged ? body.coupons : undefined,
        staff: isPrivileged ? body.staff : undefined,
        admins: isPrivileged ? body.admins : undefined,
        auditLogs: isPrivileged ? body.auditLogs : undefined,
        settings: isPrivileged ? body.settings : undefined,
      };

      try {
        const result = await syncRecordsToPostgres(safePayload);
        return res.json({ synced: true, configured: true, syncedCount: result.syncedCount });
      } catch (err) {
        return res.status(500).json({
          synced: false,
          error: err instanceof Error ? err.message : 'Failed to sync records to PostgreSQL.',
        });
      }
    }
  );

  app.get('/api/admin/db/stats', requireAuth, requireAdmin, async (_req: AuthedRequest, res: Response) => {
    try {
      const stats = await getPostgresStats();
      return res.json(stats);
    } catch (err) {
      return res.status(500).json({
        configured: isPostgresConfigured(),
        error: err instanceof Error ? err.message : 'Failed to fetch database stats.',
      });
    }
  });

  app.post(
    '/api/admin/db/sync-all',
    createRateLimiter(15, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const payload = (req.body || {}) as SyncDatasetPayload;
        const result = await syncRecordsToPostgres(payload);
        const autoBackup = await maybeRunAutomatedBackup(req.authUser!.uid);
        await writeServerAuditLog({
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          actorRole: 'Admin',
          action: 'POSTGRES_SYNC_ALL',
          targetCollection: 'postgres',
          targetId: 'full_mirror',
          summary: `Synced ${result.syncedCount} Firestore records to PostgreSQL.`,
        });
        return res.json({
          synced: true,
          syncedCount: result.syncedCount,
          automatedBackupId: autoBackup?.backupId || null,
        });
      } catch (err) {
        return res.status(500).json({
          synced: false,
          error: err instanceof Error ? err.message : 'Full sync failed.',
        });
      }
    }
  );

  app.post(
    '/api/admin/db/backup',
    createRateLimiter(10, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const snapshot = await createPostgresBackupSnapshot({
          createdByUid: req.authUser!.uid,
          triggerType: 'manual',
        });
        await writeServerAuditLog({
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          actorRole: 'Admin',
          action: 'POSTGRES_BACKUP_CREATE',
          targetCollection: 'database_backups',
          targetId: snapshot.backupId,
          summary: `Created manual PostgreSQL backup (${snapshot.recordCount} records).`,
        });
        return res.json(snapshot);
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Backup creation failed.',
        });
      }
    }
  );

  app.get(
    '/api/admin/db/backup/:id/download',
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_\-]/g, '');
      if (!id) return res.status(400).json({ error: 'Invalid backup ID.' });
      try {
        const row = await getPostgresBackupById(id);
        if (!row) return res.status(404).json({ error: 'Backup snapshot not found.' });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="nexscan-backup-${id}.json"`);
        return res.send(JSON.stringify(row.snapshotJson, null, 2));
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to download backup.',
        });
      }
    }
  );

  app.post(
    '/api/admin/db/restore',
    createRateLimiter(5, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const { snapshot, confirmMerge } = req.body || {};
        if (confirmMerge !== true) {
          return res.status(400).json({ error: 'Explicit restore confirmation (confirmMerge: true) is required.' });
        }
        const result = await restorePostgresBackupSnapshot({
          snapshot,
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
        });
        return res.json({ restored: true, syncedCount: result.syncedCount });
      } catch (err) {
        return res.status(400).json({
          restored: false,
          error: err instanceof Error ? err.message : 'Restore failed.',
        });
      }
    }
  );

  app.get(
    '/api/admin/export-zip',
    createRateLimiter(5, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const { buffer, fileCount } = await generateProjectZipBuffer(process.cwd());
        await writeServerAuditLog({
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          actorRole: 'Admin',
          action: 'PROJECT_ZIP_EXPORT',
          targetCollection: 'system',
          targetId: 'nexscan-pro-production.zip',
          summary: `Exported secret-scrubbed production source ZIP (${fileCount} files).`,
        });
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="nexscan-pro-production.zip"');
        res.setHeader('X-Export-File-Count', String(fileCount));
        return res.send(buffer);
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to generate production ZIP export.',
        });
      }
    }
  );

  return app;
}
