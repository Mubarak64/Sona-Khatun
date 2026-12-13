# Security Specification — NEXSCAN PRO

## 1. Data Invariants
1. **Identity Isolation**: Every customer-owned record (`users/{uid}`, `memberships`, `orders`, `projects`, `transactions`, `refunds`, `tickets`, `messages`, `notifications`, `files`, `social_requests`) requires `userId == request.auth.uid` (or `ownerId == request.auth.uid`) for customer read/create access.
2. **No Self-Elevated Roles**: Customers can never create or modify `/admins/{id}` or `/staff/{id}` unless already a verified Admin/Super Admin (or verified bootstrap owners `mubarakkhan6430@gmail.com` / `iamaryan6283@gmail.com` with `email_verified == true`).
3. **Time-Based Memberships Only**: Memberships represent time-bound subscriptions (`monthly`, `quarterly`, `half_yearly`, `yearly`) and do not grant service credits. Confirmed paid orders require a verified Razorpay transaction (`hasVerifiedTxn`).
4. **Immutable Financial, Notification & Audit History**: `audit_logs` and `notification_logs` are strictly append-only (`allow update, delete: if false`). `transactions` cannot be forged as `verified` by a customer without server-issued verification fields (`verificationToken`, `razorpayOrderId`, `razorpayPaymentId`).
5. **Internal Notes Isolation**: Admin `internalNotes` on `orders` cannot be injected by customers during order creation or modification.
6. **Terminal State Protection**: Completed/Cancelled/Refunded orders, Closed tickets, and Processed/Rejected refunds cannot be modified by customers.
7. **Strict ID & String Boundaries**: Every path variable enforces `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and all strings enforce explicit `.size()` bounds to prevent resource exhaustion.
8. **Verified Email for Administrative Access**: Admin/Staff checks strictly require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" + Security Payloads (Adversarial Tests)
1. **Shadow Field Injection on User Profile**: `POST /users/{uid}` with extra `isAdmin: true` or `role: "Super Admin"` -> Rejected by `keys().hasOnly(...)`.
2. **Cross-Tenant Order Creation**: Authenticated User A creates `/orders/ord_1` with `userId: "user_B"` -> Rejected by `incoming().userId == request.auth.uid`.
3. **Negative Amount Manipulation**: Authenticated user creates `/transactions/txn_1` with `amountInr: -500` -> Rejected by `isNonNegNum(data.amountInr)`.
4. **Notification & Audit Log Tampering**: Even Admin attempts `update` or `delete` on `/notification_logs/{id}` or `/audit_logs/{id}` -> Rejected (`allow update, delete: if false`).
5. **Unverified Admin Email Spoof**: User with `email: "mubarakkhan6430@gmail.com"` and `email_verified: false` attempts admin write -> Rejected by `email_verified == true`.
6. **Blanket User PII Read**: User A attempts `get` or `list` on `/users/{userB}` -> Rejected (`isOwner(userId) || isStaff()`).
7. **Client-Delegated List Scraping**: User A runs unrestricted `list` on `/orders` without `where('userId', '==', uid)` -> Rejected by `resource.data.userId == request.auth.uid`.
8. **ID Poisoning Attack**: Create `/orders/{1500_char_id}` -> Rejected by `isValidId(orderId)`.
9. **Terminal State Bypass**: Customer attempts to change `/orders/{id}` from `Completed` back to `Refunded` -> Rejected by terminal status lock.
10. **Owner Immutability Bypass**: Customer updates `/tickets/{id}` changing `userId` to another user -> Rejected by `incoming().userId == existing().userId`.
11. **Admin Plan Hijack**: Non-admin customer attempts `create` or `update` on `/plans/monthly` -> Rejected by `isAdmin()`.
12. **Internal Notes Injection on Order Create**: Customer sets non-empty `internalNotes` during order creation -> Rejected by `!('internalNotes' in incoming()) || incoming().internalNotes == ''`.
13. **Unverified Razorpay Transaction Creation**: Customer writes `gateway: 'razorpay', status: 'verified'` without server `verificationToken` -> Rejected.
14. **Active Membership Forgery Without Verified Transaction**: Customer creates `memberships` doc with `status: 'active'` without verified transaction -> Rejected by `hasVerifiedTxn(...)`.
15. **Project Quotation Underpayment Bypass**: Customer confirms project with `amountPaidInr != existing().quotationInr` -> Rejected.
