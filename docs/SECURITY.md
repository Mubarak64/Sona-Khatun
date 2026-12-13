# Security Architecture, Audit Checklist & Remaining Risks — NEXSCAN PRO

This document records the security controls implemented in **NEXSCAN PRO**, verified safeguards, and operational steps required before switching to live production traffic.

---

## 1. Implemented Security Controls

| Control Area | Implementation Details |
|---|---|
| **Server-Side Authentication** | Every privileged and payment API route requires a valid Firebase Auth ID token verified server-side via `firebase-admin` (`verifyIdToken`). |
| **Role-Based Access Control (RBAC)** | Strict isolation across Super Admin, Staff, Registered Customer, and Guest Visitor roles enforced in `src/server/app.ts` (`emailVerified === true` checks, bootstrap admins `mubarakkhan6430@gmail.com` and `iamaryan6283@gmail.com`) and `firestore.rules`. |
| **No Hardcoded Backdoors or Public Admin Credentials** | Admin access depends on verified Firebase Auth accounts (`admins` / `staff` documents) and optional secondary server-side scrypt PIN verification (`ADMIN_PASSCODE` env override or first-admin claim hash in `admin_security_config`). |
| **Brute-Force PIN Protection** | Failed Admin PIN checks lock out after 5 consecutive attempts for 15 minutes (`auth_attempts` table + in-memory guard) and log `ADMIN_PIN_FAILED` to `audit_logs`. |
| **HTTP Security Headers & Origin Guard** | Responses include `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Strict-Transport-Security` (HTTPS). Mutating API requests with foreign `Origin` headers are rejected with HTTP 403. |
| **Rate Limiting** | Endpoint-scoped rate limiters protect payment creation/verification, webhooks, WhatsApp/Email dispatch, public contact inquiries, PIN verification, backups, and ZIP exports. |
| **Payment & Webhook Integrity** | Razorpay order IDs are bound to caller UIDs (`razorpay_orders`). Payment signatures use timing-safe HMAC-SHA256 verification. Duplicate payment IDs and replay webhooks (`processed_webhooks`) are rejected. Paid service orders require verified payment tokens; `TEST MODE ONLY` and `LIVE MODE` credentials remain isolated on the server. |
| **Input & URL Safety** | Attachments enforce 10 MB limits and MIME checks; deliverable and project URLs validate `http:`/`https:` schemes (`isSafeHttpUrl`) before rendering. |
| **Secret-Free ZIP Export** | `src/lib/zipExporter.ts` and `scripts/export-zip.ts` exclude `.env*` secrets, `.git`, `node_modules`, `.pem`/`.key`/`.p12`, and service-account JSON files. |
| **Database Integrity & Audit Trail** | Parameterized Drizzle ORM queries prevent SQL injection; `audit_logs` and `notification_logs` preserve operational history; backup restores verify SHA-256 checksums before merging. |

---

## 2. Pre-Launch Security Checklist

- [ ] Set `SERVER_SIGNING_SECRET`, `ADMIN_PASSCODE`, `ALLOWED_ORIGINS`, and PostgreSQL SSL credentials in your API host environment variables.
- [ ] Deploy `firestore.rules` to Firebase (`firebase deploy --only firestore:rules`).
- [ ] Verify **Firebase Console -> Authentication -> Settings -> Authorized domains** contains only your Cloudflare Pages (`*.pages.dev`) and custom production domain.
- [ ] Complete end-to-end checkout and webhook tests in **TEST MODE ONLY** (`rzp_test_...`) before switching to **LIVE MODE** in Admin CRM -> Payments.
- [ ] Configure Resend **SPF, DKIM, and DMARC** DNS records for your custom domain before sending live customer emails.

---

## 3. Remaining Operational Risks & Recommendations

1. **Client-Mediated Order / Membership Writes in Firestore**: Authenticated customers finalize `memberships`, `orders`, and `projects` writes under `firestore.rules` (which cross-check verified transactions and quotation totals). Moving to full server-side fulfillment via Firebase Admin service account credentials further eliminates client completion dependence.
2. **In-Memory Rate Limiter Scope on Serverless Instances**: Across multiple serverless warm instances, in-memory rate limits are per-instance while Admin PIN brute-force state falls back to PostgreSQL (`auth_attempts`). Adding Redis/Upstash backing for general rate limits is recommended at higher traffic scales.
3. **Firebase Storage CORS & Rules**: Ensure Firebase Storage rules enforce owner and size constraints matching `firestore.rules`.
