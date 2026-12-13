# NEXSCAN PRO

Production Dark SaaS CRM, Digital Services Marketplace, and Time-Based Membership Platform built with React, TypeScript, Tailwind CSS, Express / Serverless APIs, Firebase Auth + Firestore, and permanent PostgreSQL persistence via Drizzle ORM.

## Architecture Overview

- **Frontend**: Responsive React + TypeScript + Tailwind CSS (`src/App.tsx`, `src/components/PublicWebsite.tsx`, `src/components/CustomerPortal.tsx`, `src/components/AdminDashboard.tsx`).
- **Backend API**: Express application (`src/server/app.ts`) running via `server.ts` and packaged for serverless functions (`netlify/functions/api.ts`).
- **Database & Auth**: Firebase Auth + Cloud Firestore (`firebase-applet-config.json`, `firestore.rules`) paired with PostgreSQL via Drizzle ORM (`src/db/schema.ts`, `drizzle/`).
- **Memberships**: Strictly time-based subscriptions (`Monthly`, `Quarterly`, `Half-Yearly`, `Yearly`) with configurable benefits and zero service credits or token systems.
- **Digital Services & Checkout**: 14 configured INR digital services with server-verified Razorpay checkout (`TEST MODE ONLY` / `LIVE MODE` toggle), payment verification tokens, and webhook replay protection.
- **Notifications**: Official WhatsApp Business Cloud API v21.0 + Resend transactional email with audit delivery logs (`notification_logs`).
- **Bootstrap Super Admins** (requires `emailVerified === true`): `mubarakkhan6430@gmail.com` and `iamaryan6283@gmail.com`.

## NPM Scripts

| Command | Description |
|---|---|
| `npm run dev` | Starts Node + Express + Vite dev server on port 3000 |
| `npm run build` | Builds production frontend SPA to `dist/` |
| `npm run lint` | Runs TypeScript check (`tsc --noEmit`) |
| `npm run db:generate` | Generates SQL migrations from `src/db/schema.ts` |
| `npm run db:migrate` | Applies Drizzle SQL migrations to PostgreSQL |
| `npm run export:zip` | Exports a secret-free production ZIP archive to `exports/nexscan-pro-production.zip` |

## Deployment & Docs

- `docs/DEPLOYMENT_CLOUDFLARE.md` — Cloudflare Workers (`wrangler.jsonc`, `name: "mubarak-khan"`, `dist/`, `not_found_handling: "single-page-application"`)
- `docs/DEPLOYMENT_NETLIFY.md` — Netlify & Netlify Functions deployment reference
- `docs/BACKUP_AND_RESTORE.md` — PostgreSQL backup, restore & Firestore sync procedures
- `docs/SECURITY.md` — Security architecture, RBAC, and pre-launch checklist
