<div align="center">

  <img width="100%" src="./public/images/readme-hero.svg" alt="Stayora: Stay like you belong. Curated stays across India." />

  <br/><br/>

  <p>
    <a href="https://bookstayora.in" target="_blank"><img src="https://img.shields.io/badge/Live-bookstayora.in-09090B?style=for-the-badge&logo=cloudflare&logoColor=FFFFFF" alt="Live at bookstayora.in"></a>
    <img src="https://img.shields.io/badge/Node.js-24%20LTS-09090B?style=for-the-badge&logo=nodedotjs&logoColor=339933" alt="Node.js 24 LTS">
    <img src="https://img.shields.io/badge/Express-5-09090B?style=for-the-badge&logo=express&logoColor=FFFFFF" alt="Express 5">
    <img src="https://img.shields.io/badge/MySQL-8.0-09090B?style=for-the-badge&logo=mysql&logoColor=FFFFFF" alt="MySQL 8.0">
    <img src="https://img.shields.io/badge/Redis-TLS-09090B?style=for-the-badge&logo=redis&logoColor=FF4438" alt="Redis">
    <img src="https://img.shields.io/badge/Docker-Azure-09090B?style=for-the-badge&logo=docker&logoColor=2496ED" alt="Docker and Azure">
    <img src="https://img.shields.io/badge/Payments-Razorpay-09090B?style=for-the-badge&logo=razorpay&logoColor=3395FF" alt="Razorpay Payments">
  </p>

  <p>
    <strong>Stayora</strong> is a production full stack hospitality marketplace live at <a href="https://bookstayora.in" target="_blank"><strong>bookstayora.in</strong></a>. It connects travellers, property hosts, and platform moderators with concurrency safe room bookings, Razorpay online payments with webhooks and automated reconciliation, role based portals, Redis caching, and layered application security.
  </p>

</div>

## System Architecture

```mermaid
flowchart LR
    Client["Browser Client (EJS + Vanilla JS + Razorpay Checkout)"] --> Edge["Cloudflare Workers & Edge TLS"]
    Edge --> App["Azure Container Apps (Node.js 24 + Express 5)"]
    App --> MySQL["Azure MySQL 8.0 (12 Table ACID Schema)"]
    App --> Redis["Upstash Redis (Sessions, Cache, Lua Rate Limits)"]
    App --> Razorpay["Razorpay API & Signed Webhooks"]
    App --> Media["Cloudinary CDN (Magic Byte Verified Media)"]
    App --> Mail["Resend API (Transactional Emails + PDF Receipts)"]
```

### Request Pipeline

Every incoming HTTP request passes through a strict middleware pipeline defined in `server.js`:

1. **Security Headers:** Helmet enforces Content Security Policy (CSP), Cross Origin Opener Policy (`same-origin-allow-popups` for Razorpay and OAuth popups), strict referrer rules, and clickjacking protection.
2. **Static Assets & Health Probes:** Versioned CSS/JS assets (SHA256 hashed at boot), immutable image caching, and `/health` skip session and rate limit overhead.
3. **Raw Webhook Endpoint (`/webhooks/razorpay`):** Mounted **before** `express.json()`, sessions, and CSRF protection so the exact raw `Buffer` body is preserved for `X-Razorpay-Signature` HMAC-SHA256 verification.
4. **Sessions & Authentication:** Redis backed sessions (`stayora.sid`, `HttpOnly`, `SameSite=Lax`) load without creating empty sessions on unauthenticated `GET` requests, paired with Passport.js (`Local` and `Google OAuth 2.0`).
5. **CSRF & Validation:** Mutating browser requests pass fail closed `Origin`/`Referer` verification, 256 bit synchronizer `_csrf` token checks (`timingSafeEqual`), atomic Redis Lua rate limits, and Zod schema validation.
6. **RBAC & Controllers:** Dedicated guards (`isGuest`, `isHost`, `isAdmin`) enforce separation of duties across all portals before hitting parameterized MySQL queries.

### Payment & Reconciliation Architecture

```mermaid
sequenceDiagram
    actor Guest
    participant App as "Stayora Server (Express + MySQL)"
    participant RZP as "Razorpay Gateway & Webhooks"
    Guest->>App: "Click Pay Online (POST /create-order)"
    App->>App: "Lock room FOR UPDATE & reserve 10-min hold"
    App->>RZP: "orders.create(amount, booking receipt)"
    RZP-->>App: "razorpay_order_id"
    App-->>Guest: "Open Razorpay Checkout modal overlay"
    Guest->>RZP: "Complete UPI / Card / Netbanking payment"
    RZP-->>Guest: "payment_id + signature"
    par Dual Confirmation Path
        Guest->>App: "POST /confirm (HMAC_SHA256 order_id|payment_id)"
    and Asynchronous Server Delivery
        RZP->>App: "POST /webhooks/razorpay (X-Razorpay-Signature)"
    end
    App->>App: "Idempotent confirm, PDF receipt & email dispatch"
    Note over App,RZP: "Reconciliation worker sweeps every 2m (8s post-boot) to confirm captures, expire stale holds, or auto-refund conflicts"
```

## Tech Stack & Engineering Rationale

| Layer | Technologies | Why It Is Used |
|---|---|---|
| **Frontend** | EJS (`express-ejs-layouts`), Vanilla JS, Modular CSS | Server rendered HTML for fast initial load, clean SEO, and zero client side bundle bloat under a strict CSP |
| **Backend** | Node.js 24 LTS (ESM), Express 5, Passport.js, Zod, Multer | Modern async routing, structured schema validation on every write path, and clean modular route separation |
| **Payments** | Razorpay Node SDK, Checkout.js, Crypto HMAC-SHA256 | Dual path verification (Checkout callback + raw body webhooks), 10 minute inventory holds, background reconciliation, and automated refunds |
| **Database** | MySQL 8.0 (`mysql2` connection pool) | Strict relational integrity across 12 normalized tables with ACID row locking and `deleted_at` soft delete preservation |
| **Cache & Sessions** | Upstash Redis (`ioredis`, `connect-redis`) | Shared session storage across container instances, O(1) versioned listing cache with MySQL fallback, and atomic Lua rate limiting |
| **Media & Email** | Cloudinary HTTPS CDN, Resend API, PDFKit, QRCode | Magic byte verified media storage, 8 transactional email templates, and single page A4 PDF booking receipts |
| **Infrastructure** | Docker (`node:24-alpine`), Azure Container Apps, Azure MySQL, Cloudflare Workers, GitHub Actions | Reproducible non root container builds with automated CI/CD deployment on every push to `main` |

## Key Engineering Highlights

### 1. Concurrency Safe Booking & Razorpay Payment Engine
* **Row Level Locking & 10 Minute Holds:** Wraps multi room reservation writes in MySQL ACID transactions using `SELECT ... FOR UPDATE` and sets `hold_expires_at` (10 minute hold) when initiating Razorpay orders (`utils/razorpayService.js`) so concurrent guests cannot oversell the last room.
* **Dual Path Verification:** Confirms payments idempotently via both the browser callback (`POST /booking/checkout/:token/confirm`) and Razorpay server webhooks (`POST /webhooks/razorpay` for `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`), plus supports **Pay on Arrival** (`cash`) on the same inventory engine.
* **Recovery & Automated Refunds:** Background scheduler (`startReconciliationScheduler`, running 8s after server boot and every 2 minutes) polls `razorpay.orders.fetchPayments()` to recover missed confirmations or expire unpaid holds, and automatically issues `razorpay.payments.refund()` on policy eligible cancellations or late capture inventory/soft delete conflicts.
* **Modern Receipts & PDFs:** Generates single page A4 booking confirmation PDFs (`utils/bookingPdf.js` via `pdfkit`) attached to rich HTML confirmation emails (`utils/mailer.js`).

### 2. Layered Security Controls
* **Authentication Hardening:** Uses 12 round `bcrypt` hashing (72 byte cap), isolated signup OTPs with 5 attempt lockout and Gmail alias normalization, state verified Google OAuth 2.0, and instant session revocation via `users.session_version`.
* **CSRF, Signatures & Abuse Prevention:** Combines 256 bit synchronizer tokens (`crypto.timingSafeEqual`), fail closed origin checks, timing safe HMAC-SHA256 verification for Razorpay payments and webhooks, and atomic Redis Lua rate limiters across auth, booking, and checkout endpoints.
* **Upload & Query Safety:** Validates binary magic bytes (JPEG, PNG, WEBP, AVIF) before streaming to Cloudinary and enforces 100% parameterized SQL queries across every database call.

### 3. Relational Data Model & Soft Delete Architecture (12 Tables)
* **Identity:** `users` (roles, hashed credentials, OAuth IDs, `session_version`)
* **Inventory:** `properties` (`deleted_at`), `property_images`, `rooms` (`deleted_at`), `room_images`, `amenities`, `property_amenities`, `room_amenities`
* **Transactions:** `bookings` (`pending` holds, `expired`, `confirmed`, `cancelled`, `completed`), `payments` (`razorpay_order_id`, `razorpay_signature`, `refund_id`, `refund_amount`, `refunded_at`)
* **Engagement:** `review`, `wishlists`
* **Referential Integrity on Delete:** Host property and room deletions block whenever upcoming confirmed bookings or active payment holds exist, and otherwise soft delete (`deleted_at = NOW()`) so historical guest trips, Razorpay receipts/refunds, host revenue logs, and reviews stay intact without foreign key violations.

### 4. Caching, UI Architecture & 60fps Motion Performance
* **Versioned Cache Invalidation:** Stores listing query results in Redis keyed by a monotonic cache version so property edits or moderation updates invalidate stale reads in O(1) time without scanning keys.
* **Graceful Degradation:** Automatically falls back to MySQL if Redis is unreachable so core browsing remains online.
* **Premium Monochrome UI & Zero-Reflow Animations:** Pure white (`#FFFFFF`) and jet-black (`#09090B`) design system with a unified floating frosted-glass pill navbar, smart auto-hide scroll header on `/listings`, interactive homepage card choreography and doorway portal zoom, cached layout geometry, and a sleepable `requestAnimationFrame` loop (`0%` idle CPU burn, verified at `60 FPS` under 4x CPU throttling).

## Role Portals & Product Features

* **Discovery & Search (`/listings`):** Paginated stays directory, interactive map view, Google-style floating filter pill, smart auto-hide sticky navbar, wishlists, recently viewed history, and adaptive photo galleries.
* **Guest Portal (`/guest/dashboard`):** Live trip lifecycle tracking (`Upcoming`, `Ongoing`, `Completed`, `Cancelled`), automated checkout sync, pending payment resume flow, policy aware self cancellations with automated Razorpay refund processing, and verified guest reviews.
* **Host Portal (`/host`):** Full property and room management with Cloudinary galleries, active booking protection guards, post edit moderation sync, and a guest bookings console with earned revenue metrics.
* **Admin Moderation (`/admin`):** Role isolated approval queue (`Pending`, `Approved`, `Rejected`), zero room approval guard, structured rejection feedback with host email alerts, and Verified Host badge controls.
* **Transactional Emails:** 8 HTML escaped email templates via Resend covering OTP verification, booking confirmations, cancellations, password resets, host onboarding, and moderation decisions.

## CI/CD & Cloud Deployment

Pushes to `main` trigger `.github/workflows/deploy.yml`:

1. **Container Build:** Builds a hardened `node:24-alpine` production image (`npm ci --omit=dev`, non root `node` user) via Docker Buildx.
2. **Registry Push:** Tags and pushes immutable SHA and `latest` images to Docker Hub.
3. **Zero Downtime Rollout:** Updates Azure Container Apps (`stayora-prod`) with the new image, verified by the `/health` probe and graceful shutdown handlers.

## Project Structure

```text
Stayora/
  .github/workflows/deploy.yml   CI/CD pipeline (Docker Buildx -> Docker Hub -> Azure Container Apps)
  config/                        MySQL pool, Redis client, Razorpay SDK, Passport, sessions, Multer, Cloudinary
  database/init.sql              12 table MySQL 8.0 schema and master amenities seed
  middlewares/                   RBAC guards (isGuest, isHost, isAdmin) and synchronizer CSRF middleware
  routes/                        Modular route handlers (auth, listings, booking, webhook, guest, host, admin, pages)
  utils/                         Razorpay service, reconciliation, cancellation engine, mailer, Redis Lua helpers, PDF & upload tools
  public/                        Modular CSS design system, client scripts, and static imagery
  views/                         EJS layouts, shared partials, and Guest / Host / Admin portals
  scripts/                       Database migrations (security, razorpay, soft-delete) and development seed utilities
  Dockerfile                     Production non root Alpine container definition
  docker-compose.yml             Local full stack orchestration (Node.js + MySQL + Redis)
  server.js                      Application entry point, security pipeline, /health probe, and graceful shutdown
```

## Quick Start

### Clone and Configure

```bash
git clone https://github.com/priyanshusinghswe/stayora.git
cd stayora
cp .env.example .env
```

Update `.env` with your local or cloud credentials (see `.env.example`).

### Option 1: Run with Docker Compose (Recommended)

```bash
docker compose up --build -d
curl http://localhost:8080/health
```

### Option 2: Run Locally with Node.js

Requires Node.js 20+, MySQL 8.0+, and Redis 7+.

```bash
npm install
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS STAYORA;"
mysql -u root -p STAYORA < database/init.sql
node scripts/migrate-security.js
node scripts/migrate-razorpay.js
node scripts/migrate-soft-delete.js
npx nodemon server.js
```

> Development seeding: run `node scripts/seed.js` to populate sample properties, users, and reviews (automatically disabled when `NODE_ENV=production`).

<div align="center">

  <br/>
  <img width="100%" src="./public/images/readme-footer.svg" alt="Stayora: Stay like you belong." />

  <br/><br/>

  <p>
    &copy; 2026 <strong>Stayora</strong> &middot;
    <a href="https://bookstayora.in" target="_blank">bookstayora.in</a> &middot;
    <a href="https://www.linkedin.com/company/bookstayora" target="_blank">LinkedIn</a> &middot;
    <a href="https://www.instagram.com/bookstayora" target="_blank">Instagram</a> &middot;
    <a href="https://github.com/priyanshusinghswe" target="_blank">Priyanshu Singh</a>
  </p>

</div>
