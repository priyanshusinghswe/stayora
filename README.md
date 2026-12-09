<div align="center">

  <img width="100%" src="./public/images/readme-hero.svg" alt="Stayora: Curated Stays. Zero Guesswork." />

  <br/><br/>

  <p>
    <a href="https://bookstayora.in" target="_blank"><img src="https://img.shields.io/badge/Live-bookstayora.in-1B4D7E?style=for-the-badge&logo=cloudflare&logoColor=FFFFFF" alt="Live at bookstayora.in"></a>
    <img src="https://img.shields.io/badge/Node.js-24%20LTS-1F1B16?style=for-the-badge&logo=nodedotjs&logoColor=339933" alt="Node.js 24 LTS">
    <img src="https://img.shields.io/badge/Express-5-1F1B16?style=for-the-badge&logo=express&logoColor=F7F4EE" alt="Express 5">
    <img src="https://img.shields.io/badge/MySQL-8.0-1F1B16?style=for-the-badge&logo=mysql&logoColor=4479A1" alt="MySQL 8.0">
    <img src="https://img.shields.io/badge/Redis-TLS-1F1B16?style=for-the-badge&logo=redis&logoColor=FF4438" alt="Redis">
    <img src="https://img.shields.io/badge/Docker-Azure-1F1B16?style=for-the-badge&logo=docker&logoColor=2496ED" alt="Docker and Azure">
  </p>

  <p>
    <strong>Stayora</strong> is a production full stack hospitality marketplace live at <a href="https://bookstayora.in" target="_blank"><strong>bookstayora.in</strong></a>. It connects travellers, property hosts, and platform moderators with concurrency safe room bookings, role based portals, Redis caching, and layered application security.
  </p>

</div>

## System Architecture

```mermaid
flowchart LR
    Client["Browser Client (EJS + Vanilla JS)"] --> Edge["Cloudflare Workers & Edge TLS"]
    Edge --> App["Azure Container Apps (Node.js 24 + Express 5)"]
    App --> MySQL["Azure MySQL 8.0 (12 Table ACID Schema)"]
    App --> Redis["Upstash Redis (Sessions, Cache, Lua Rate Limits)"]
    App --> Media["Cloudinary CDN (Magic Byte Verified Media)"]
    App --> Mail["Resend API (8 Transactional Email Templates)"]
```

### Request Pipeline

Every incoming HTTP request passes through a strict middleware pipeline defined in `server.js`:

1. **Security Headers:** Helmet enforces Content Security Policy (CSP), strict referrer rules, and clickjacking protection.
2. **Static Assets & Health Probes:** Versioned CSS/JS assets (SHA256 hashed at boot), immutable image caching, and `/health` skip session and rate limit overhead.
3. **Sessions & Authentication:** Redis backed sessions (`stayora.sid`, `HttpOnly`, `SameSite=Lax`) load without creating empty sessions on unauthenticated `GET` requests, paired with Passport.js (`Local` and `Google OAuth 2.0`).
4. **CSRF & Validation:** Mutating requests pass fail closed `Origin`/`Referer` verification, 256 bit synchronizer `_csrf` token checks (`timingSafeEqual`), atomic Redis Lua rate limits, and Zod schema validation.
5. **RBAC & Controllers:** Dedicated guards (`isGuest`, `isHost`, `isAdmin`) enforce separation of duties across all portals before hitting parameterized MySQL queries.

## Tech Stack & Engineering Rationale

| Layer | Technologies | Why It Is Used |
|---|---|---|
| **Frontend** | EJS (`express-ejs-layouts`), Vanilla JS, Modular CSS | Server rendered HTML for fast initial load, clean SEO, and zero client side bundle bloat under a strict CSP |
| **Backend** | Node.js 24 LTS (ESM), Express 5, Passport.js, Zod, Multer | Modern async routing, structured schema validation on every write path, and clean modular route separation |
| **Database** | MySQL 8.0 (`mysql2` connection pool) | Strict relational integrity across 12 normalized tables with ACID row locking for inventory safe bookings |
| **Cache & Sessions** | Upstash Redis (`ioredis`, `connect-redis`) | Shared session storage across container instances, O(1) versioned listing cache with MySQL fallback, and atomic Lua rate limiting |
| **Media & Email** | Cloudinary HTTPS CDN, Resend API | Direct validated image storage with responsive CDN transforms and reliable HTML transactional email delivery |
| **Infrastructure** | Docker (`node:24-alpine`), Azure Container Apps, Azure MySQL, Cloudflare Workers, GitHub Actions | Reproducible non root container builds with automated CI/CD deployment on every push to `main` |

## Key Engineering Highlights

### 1. Concurrency Safe Booking Engine
* **Row Level Locking:** Wraps multi room reservation writes in MySQL ACID transactions using `SELECT ... FOR UPDATE` to prevent double booking under simultaneous checkouts.
* **Accurate Availability & Pricing:** Computes peak nightly room occupancy across date ranges, snapshots cancellation rules at booking time, and automates refund calculations on self cancellations.
* **Booking Receipts:** Generates structured confirmation sheets and downloadable booking PDFs (`utils/bookingPdf.js`).

### 2. Layered Security Controls
* **Authentication Hardening:** Uses 12 round `bcrypt` hashing (72 byte cap), isolated signup OTPs with 5 attempt lockout and Gmail alias normalization, state verified Google OAuth 2.0, and instant session revocation via `users.session_version`.
* **CSRF & Abuse Prevention:** Combines 256 bit synchronizer tokens (`crypto.timingSafeEqual`), fail closed origin checks, and atomic Redis Lua rate limiters across sensitive auth and booking endpoints.
* **Upload & Query Safety:** Validates binary magic bytes (JPEG, PNG, WEBP, AVIF) before streaming to Cloudinary and enforces 100% parameterized SQL queries across every database call.

### 3. Relational Data Model (12 Tables)
* **Identity:** `users` (roles, hashed credentials, OAuth IDs, `session_version`)
* **Inventory:** `properties`, `property_images`, `rooms`, `room_images`, `amenities`, `property_amenities`, `room_amenities`
* **Transactions:** `bookings`, `payments`
* **Engagement:** `review`, `wishlists`

### 4. Caching & Performance
* **Versioned Cache Invalidation:** Stores listing query results in Redis keyed by a monotonic cache version so property edits or moderation updates invalidate stale reads in O(1) time without scanning keys.
* **Graceful Degradation:** Automatically falls back to MySQL if Redis is unreachable so core browsing remains online.

## Role Portals & Product Features

* **Discovery & Search (`/listings`):** Paginated stays directory, interactive map view, destination quick search, frosted glass filters, wishlists, recently viewed history, and adaptive photo galleries.
* **Guest Portal (`/guest/dashboard`):** Live trip lifecycle tracking (`Upcoming`, `Ongoing`, `Completed`, `Cancelled`), automated checkout sync, policy aware self cancellations with refund breakdowns, and verified guest reviews.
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
  config/                        MySQL pool, Redis client, Passport strategies, sessions, Multer, Cloudinary
  database/init.sql              12 table MySQL 8.0 schema and master amenities seed
  middlewares/                   RBAC guards (isGuest, isHost, isAdmin) and synchronizer CSRF middleware
  routes/                        Modular route handlers (auth, listings, booking, guest, host, admin, pages)
  utils/                         Zod validators, cancellation engine, mailer, Redis Lua helpers, PDF & upload tools
  public/                        Modular CSS design system, client scripts, and static imagery
  views/                         EJS layouts, shared partials, and Guest / Host / Admin portals
  scripts/                       Database security migrations and development seed utilities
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
npx nodemon server.js
```

> Development seeding: run `node scripts/seed.js` to populate sample properties, users, and reviews (automatically disabled when `NODE_ENV=production`).

<div align="center">

  <br/>
  <img width="100%" src="./public/images/readme-footer.svg" alt="Stayora: Your Stay, Simplified." />

  <br/><br/>

  <p>
    &copy; 2026 <strong>Stayora</strong> &middot;
    <a href="https://bookstayora.in" target="_blank">bookstayora.in</a> &middot;
    <a href="https://www.linkedin.com/company/bookstayora" target="_blank">LinkedIn</a> &middot;
    <a href="https://www.instagram.com/bookstayora" target="_blank">Instagram</a> &middot;
    <a href="https://github.com/priyanshusinghswe" target="_blank">Priyanshu Singh</a>
  </p>

</div>
