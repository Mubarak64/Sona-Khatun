# Deploying NEXSCAN PRO on Cloudflare Workers

This guide covers deploying **NEXSCAN PRO** to **Cloudflare Workers** (`wrangler.jsonc`, Worker name `mubarak-khan`) with **Static Assets SPA routing** (`dist/`) and edge `/api/*` endpoints (`cloudflare/worker.ts`).

---

## 1. Build & SPA Routing Configuration

- **Worker name**: `mubarak-khan` (`wrangler.jsonc`)
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **SPA Routing**: Configured natively in `wrangler.jsonc`:
  ```jsonc
  {
    "name": "mubarak-khan",
    "main": "./cloudflare/worker.ts",
    "compatibility_date": "2026-01-01",
    "assets": {
      "directory": "./dist",
      "binding": "ASSETS",
      "not_found_handling": "single-page-application",
      "run_worker_first": ["/api/*"]
    }
  }
  ```
- **Do NOT add `_redirects`**: Cloudflare Workers Static Assets rejects `/* /index.html 200` with `Error code 100324: Infinite loop detected`. All deep routes (`/services`, `/plans`, `/portal`, `/admin`, `/contact`, `/login`, `/register`) are handled automatically by `not_found_handling: "single-page-application"`, while `/api/*` routes execute `cloudflare/worker.ts` first.

---

## 2. Deploy Command

```bash
npm run build
npx wrangler deploy
```

---

## 3. Environment Variables & Secrets (Cloudflare Workers)

Set secrets using `npx wrangler secret put <NAME>` (or **Cloudflare Dashboard -> Workers & Pages -> mubarak-khan -> Settings -> Variables and Secrets**). Never use `VITE_*` prefixes for secrets.

### Required for Core Production Security & Payments
- `SERVER_SIGNING_SECRET` (Secret) — 32+ byte random hex string for HMAC payment verification tokens
- `ALLOWED_ORIGINS` (Var) — Comma-separated allowed origins, e.g. `https://mubarak-khan.<subdomain>.workers.dev,https://yourdomain.com`
- `ADMIN_PASSCODE` (Secret, Recommended) — Secondary Admin CRM PIN override
- `RAZORPAY_MODE` (Var) — `test` (recommended until verified) or `live`
- `RAZORPAY_TEST_KEY_ID` (Var) — `rzp_test_...`
- `RAZORPAY_TEST_KEY_SECRET` (Secret)
- `RAZORPAY_LIVE_KEY_ID` (Var, when switching to Live) — `rzp_live_...`
- `RAZORPAY_LIVE_KEY_SECRET` (Secret, when switching to Live)
- `RAZORPAY_WEBHOOK_SECRET` (Secret) — From Razorpay Dashboard -> Webhooks

### Required for WhatsApp Business Cloud API (Meta)
- `WHATSAPP_ACCESS_TOKEN` (Secret) — Permanent System User token from Meta Business Settings
- `WHATSAPP_PHONE_NUMBER_ID` (Var) — Meta WhatsApp Phone Number ID (`1489707750892855` for test number; replace with production number ID before launch)
- `WHATSAPP_BUSINESS_ACCOUNT_ID` (Var) — Messaging Account / WABA ID (`1667524301507492` for test WABA)
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (Secret) — Random verify token configured in Meta App Webhooks
- `WHATSAPP_APP_SECRET` (Secret) — Meta App Secret (App ID `1617355526862878` -> App Settings -> Basic) used to verify `X-Hub-Signature-256`
- `ADMIN_WHATSAPP_NUMBER` (Var, Recommended) — E.164 admin WhatsApp number for paid service request alerts

### Required for Transactional Email (Resend)
- `RESEND_API_KEY` (Secret) — From Resend Dashboard -> API Keys
- `EMAIL_FROM` (Var) — Verified custom domain sender (e.g., `NEXSCAN PRO <support@yourdomain.com>`). Resend's default `onboarding@resend.dev` only delivers to your own Resend account email.
- `ADMIN_ALERT_EMAIL` (Var, Optional) — Admin alert inbox override

### Optional External PostgreSQL / Node Origin (`API_ORIGIN`)
- Cloudflare Workers cannot open direct raw TCP connections to PostgreSQL with `pg` unless routed through a Node/Express API host.
- If you host `server.ts` alongside PostgreSQL (requiring `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, plus optional `SQL_PORT`, `SQL_SSL=true`), set `API_ORIGIN=https://your-node-api.example.com` on the Cloudflare Worker to proxy `/api/db/*`, `/api/admin/db/*`, and `/api/admin/export-zip`.

---

## 4. External Dashboard Checklists

1. **Firebase Console -> Authentication -> Settings -> Authorized domains**:
   Add `mubarak-khan.<your-subdomain>.workers.dev` and any custom domain you bind to the Worker.
2. **Razorpay Dashboard -> Webhooks**:
   Register `https://<your-worker-or-custom-domain>/api/razorpay/webhook` with `RAZORPAY_WEBHOOK_SECRET` and subscribe to `payment.captured`, `payment.failed`, `order.paid`, and `refund.processed`.
3. **Meta App Dashboard (`1617355526862878`) -> WhatsApp -> Configuration -> Webhook**:
   - Callback URL: `https://<your-worker-or-custom-domain>/api/whatsapp/webhook`
   - Verify token: exact value of `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
   - Subscribe to `messages` field.
4. **Resend Dashboard -> Domains**:
   Add and verify your custom domain DNS records (SPF, DKIM, DMARC) before setting `EMAIL_FROM`.
