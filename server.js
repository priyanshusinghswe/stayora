import "dotenv/config";
import express from "express";
import fs from "fs";
import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import methodOverride from "method-override";
import expressLayouts from "express-ejs-layouts";
import sessionMiddleware from "./config/session.js";
import flash from "connect-flash";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import db from "./config/db.js";
import redis from "./config/redis.js";
import passport from "./config/passport.js";
import { csrfProtection } from "./middlewares/csrf.js";
import { getListingsCacheVersion } from "./utils/redisHelpers.js";
import { HOME_EDITORIAL_PHOTOS, getCityDestinationHero } from "./utils/indianPhotos.js";

import users from "./routes/authentication.js";
import lists from "./routes/listings.js";
import hostRoutes from "./routes/host.js";
import guestRoutes from "./routes/guest.js";
import adminRoutes from "./routes/admin.js";
import bookingRoutes from "./routes/booking.js";
import pageRoutes from "./routes/pages.js";
import webhookRoutes from "./routes/webhook.js";
import {
    startReconciliationScheduler,
    stopReconciliationScheduler,
} from "./utils/razorpayService.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Step 1: Trust proxy in production (needed when hosted behind Nginx/Render/Cloudflare)
if (process.env.NODE_ENV === "production" || process.env.TRUST_PROXY === "1") {
    app.set("trust proxy", 1);
}

// Step 2: Setup EJS view engine and shared layout
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(expressLayouts);
app.set("layout", "layouts/boilerplate.ejs");

// Step 3: Security HTTP headers (Helmet + Content Security Policy to block XSS & clickjacking)
// Note: Helmet defaults Referrer-Policy to "no-referrer", which causes browsers to send
// "Origin: null" on same-site POST form submissions and fail Origin === Host CSRF checks.
app.use(
    helmet({
        crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
        referrerPolicy: { policy: "strict-origin-when-cross-origin" },
        contentSecurityPolicy: {
            useDefaults: true,
            directives: {
                "script-src": [
                    "'self'",
                    "https://checkout.razorpay.com",
                    "https://*.razorpay.com",
                    "https://www.googletagmanager.com",
                    "https://www.google-analytics.com",
                    "https://www.googleadservices.com",
                    "https://googleads.g.doubleclick.net",
                ],
                "connect-src": [
                    "'self'",
                    "https://api.razorpay.com",
                    "https://lumberjack.razorpay.com",
                    "https://checkout.razorpay.com",
                    "https://*.razorpay.com",
                    "https://www.googletagmanager.com",
                    "https://www.google-analytics.com",
                    "https://*.google-analytics.com",
                    "https://*.analytics.google.com",
                    "https://www.googleadservices.com",
                    "https://googleads.g.doubleclick.net",
                    "https://stats.g.doubleclick.net",
                ],
                "img-src": [
                    "'self'",
                    "data:",
                    "https://cdn.razorpay.com",
                    "https://*.razorpay.com",
                    "https://images.unsplash.com",
                    "https://res.cloudinary.com",
                    "https://tile.openstreetmap.org",
                    "https://www.googletagmanager.com",
                    "https://www.google-analytics.com",
                    "https://*.google-analytics.com",
                    "https://www.googleadservices.com",
                    "https://googleads.g.doubleclick.net",
                    "https://www.google.com",
                    "https://www.google.co.in",
                ],
                "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
                "font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
                "frame-src": [
                    "'self'",
                    "https://api.razorpay.com",
                    "https://checkout.razorpay.com",
                    "https://*.razorpay.com",
                    "https://www.googletagmanager.com",
                    "https://td.doubleclick.net",
                ],
                "form-action": ["'self'", "https://api.razorpay.com", "https://*.razorpay.com"],
                "frame-ancestors": ["'self'"],
                "upgrade-insecure-requests": process.env.NODE_ENV === "production" ? [] : null,
            },
        },
    })
);

// Allow social link preview crawlers (WhatsApp, X/Twitter, Instagram, LinkedIn) to fetch all public images
app.use("/images", (req, res, next) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    next();
});

// Step 4: Serve static files (long cache for images; cache CSS/JS only in production so local edits apply immediately)
const assetCacheOpts = process.env.NODE_ENV === "production" ? { maxAge: "7d" } : {};
app.use("/images", express.static(path.join(__dirname, "public", "images"), { maxAge: "30d", immutable: true }));
app.use("/css", express.static(path.join(__dirname, "public", "css"), assetCacheOpts));
app.use("/js", express.static(path.join(__dirname, "public", "js"), assetCacheOpts));
app.use(express.static(path.join(__dirname, "public")));

// Lightweight health check & crawler rules (skips sessions & rate limiter)
const CANONICAL_SITE_URL = (process.env.APP_URL || "https://bookstayora.in").trim().replace(/\/+$/, "");

function computeAssetVersion() {
    const hash = crypto.createHash("sha256");
    for (const dir of ["css", "js"]) {
        const fullDir = path.join(__dirname, "public", dir);
        if (!fs.existsSync(fullDir)) continue;
        const files = fs.readdirSync(fullDir).sort();
        for (const file of files) {
            const fullPath = path.join(fullDir, file);
            if (!fs.statSync(fullPath).isFile()) continue;
            hash.update(`${dir}/${file}:`);
            hash.update(fs.readFileSync(fullPath));
        }
    }
    return hash.digest("hex").slice(0, 10);
}
const ASSET_VERSION = computeAssetVersion();
app.locals.assetVersion = ASSET_VERSION;
app.locals.googleTagId = (process.env.GOOGLE_TAG_ID || (process.env.NODE_ENV === "production" ? "G-7HZXW3W9Z0" : "")).trim();
app.get("/health", (req, res) => res.status(200).json({ status: "ok" }));
app.get("/robots.txt", (req, res) => {
    res.type("text/plain").send(
        [
            "User-agent: *",
            "Allow: /",
            "Disallow: /admin",
            "Disallow: /host",
            "Disallow: /guest",
            "Disallow: /bookings",
            "Disallow: /authenticate",
            `Sitemap: ${CANONICAL_SITE_URL}/sitemap.xml`,
            "",
        ].join("\n")
    );
});

// Ignore browser background probes so they never hit session or route handlers
app.get("/favicon.ico", (req, res) => res.status(204).end());
app.use("/.well-known", (req, res) => res.status(204).end());

// Optimize Unsplash & Cloudinary URLs to fast responsive WebP/auto payloads for cards & galleries
function optImg(rawUrl, width = 640) {
    if (!rawUrl || typeof rawUrl !== "string") return "/images/india/goa-villa-pool.jpg";
    const url = rawUrl.trim();
    if (url.includes("images.unsplash.com/")) {
        try {
            const u = new URL(url);
            u.searchParams.set("auto", "format");
            u.searchParams.set("fit", "crop");
            u.searchParams.set("fm", "webp");
            u.searchParams.set("w", String(width));
            u.searchParams.set("q", width >= 1000 ? "80" : "74");
            return u.toString();
        } catch {
            return url;
        }
    }
    if (url.includes("res.cloudinary.com/") && url.includes("/upload/") && !url.includes("/upload/f_auto")) {
        return url.replace("/upload/", `/upload/f_auto,q_auto:good,w_${width},c_limit/`);
    }
    return url;
}
app.locals.optImg = optImg;

// Initialize safe EJS layout locals early so 429/413/400 error pages never crash navbar/boilerplate
app.use((req, res, next) => {
    res.locals.currentUser = null;
    res.locals.success = [];
    res.locals.error = [];
    res.locals.jarvis = [];
    res.locals.csrfToken = "";
    res.locals.siteUrl = CANONICAL_SITE_URL;
    res.locals.canonicalPath = req.path || "/";
    next();
});

// Step 5: Global rate limiter (blocks bot flooding across the whole site)
const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 600,               // max 600 requests per IP per 15 min
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
        return res.status(429).render("pages/error", {
            title: "429 Too Many Requests",
            statusCode: 429,
            heading: "Too many requests",
            message: "You are sending requests too quickly. Please wait a few minutes and try again.",
        });
    },
});
app.use(globalLimiter);

// Step 5B: Razorpay server-to-server webhooks (must be BEFORE express.json() & csrfProtection
// so raw request body is preserved for X-Razorpay-Signature HMAC verification)
app.use("/webhooks", webhookRoutes);

// Step 6: Parse form data & JSON (limit size to 100kb to prevent large payload DoS)
app.use(express.urlencoded({ extended: true, limit: "100kb" }));
app.use(express.json({ limit: "100kb" }));

// Step 7: Allow HTML forms to send PUT, PATCH, DELETE using ?_method=PUT etc.
app.use(methodOverride("_method"));

// Step 8: Sessions (stored in Redis), Passport login, and flash messages
app.use(sessionMiddleware);
app.use(passport.initialize());
app.use(passport.session());
app.use(flash());

// Step 9: Make currentUser and flash messages available in all EJS pages.
// Note: We only call req.flash() if req.session.flash already exists, so unlogged-in visitors
// do NOT accidentally get a session cookie on every GET page load.
app.use((req, res, next) => {
    res.locals.currentUser = req.user || null;

    if (req.session && req.session.flash) {
        res.locals.success = req.flash("success");
        res.locals.error = req.flash("error");
        res.locals.jarvis = req.flash("jarvis");
    } else {
        res.locals.success = [];
        res.locals.error = [];
        res.locals.jarvis = [];
    }

    next();
});

// Step 10: CSRF Protection (generates csrfToken for logged-in users & verifies POST/PUT/PATCH/DELETE)
app.use(csrfProtection);

// Step 11: Mount all application routes
app.use("/authenticate", users);
app.use("/listings", lists);
app.use("/host", hostRoutes);
app.use("/guest", guestRoutes);
app.use("/admin", adminRoutes);
app.use("/bookings", bookingRoutes);
app.use("/", pageRoutes);

// Home page route (Redis-cached live stays, collections, and destinations)
async function getHomeSavedPropertyIds(user) {
    if (!user || !user.ID || user.ROLE === "admin") {
        return new Set();
    }
    try {
        const [rows] = await db.execute(
            `SELECT property_id FROM wishlists WHERE USER_ID = ?`,
            [user.ID]
        );
        return new Set(rows.map((r) => r.property_id));
    } catch (err) {
        console.error("Home wishlist lookup error:", err.message);
        return new Set();
    }
}

async function loadHomeData() {
    const cacheVersion = await getListingsCacheVersion();
    const cacheKey = `home:v${cacheVersion}:showcase`;

    try {
        const cached = await redis.get(cacheKey);
        if (cached) {
            return JSON.parse(cached);
        }
    } catch (cacheErr) {
        console.error("Home cache read error (falling back to MySQL):", cacheErr.message);
    }

    const [propertyRes, statsRes, cityRes] = await Promise.all([
        db.execute(
            `SELECT properties.ID,
                    properties.title,
                    properties.image,
                    properties.PROPERTY_TYPE,
                    properties.city,
                    properties.state,
                    properties.price_per_night,
                    properties.max_guests,
                    COALESCE(ROUND(AVG(review.RATING), 2), 0) AS avg_rating,
                    COUNT(review.ID) AS review_count
             FROM properties
             LEFT JOIN review ON properties.ID = review.property_id
             WHERE properties.verification_status = 'approved'
               AND properties.deleted_at IS NULL
             GROUP BY properties.ID
             ORDER BY review_count DESC, avg_rating DESC, properties.created_at DESC
             LIMIT 120`
        ),
        db.execute(
            `SELECT COUNT(*) AS total_stays,
                    COUNT(DISTINCT city) AS total_cities
             FROM properties
             WHERE verification_status = 'approved'
               AND deleted_at IS NULL`
        ),
        db.execute(
            `SELECT city,
                    state,
                    COUNT(*) AS stay_count,
                    MIN(price_per_night) AS min_price
             FROM properties
             WHERE verification_status = 'approved'
               AND deleted_at IS NULL
             GROUP BY city, state
             ORDER BY stay_count DESC, city ASC
             LIMIT 8`
        ),
    ]);

    const candidateProperties = (propertyRes[0] || []).map((p) => ({
        ID: p.ID,
        title: p.title,
        image: p.image || "/images/india/in-goa_agonda.jpg",
        PROPERTY_TYPE: p.PROPERTY_TYPE,
        city: p.city,
        state: p.state,
        price_per_night: Number(p.price_per_night || 0),
        max_guests: Number(p.max_guests || 2),
        avg_rating: Number(p.avg_rating || 0),
        review_count: Number(p.review_count || 0),
    }));

    // Reserve all static editorial photos and destination hero photos first so
    // NO image repeats anywhere across the homepage DOM (grid + carousels + destinations + collections + founder).
    const usedImages = new Set(Object.values(HOME_EDITORIAL_PHOTOS));
    const usedIds = new Set();

    const cityRows = cityRes[0] || [];
    const topDestinations = cityRows.slice(0, 6).map((row) => {
        const coverImage = getCityDestinationHero(row.city);
        usedImages.add(coverImage);
        return {
            city: row.city,
            state: row.state,
            stayCount: Number(row.stay_count || 0),
            minPrice: Number(row.min_price || 0),
            image: coverImage,
        };
    });

    // Helper: pick stays with unique IDs and unique images across homepage shelves
    const pickUnique = (pool, count, predicate = () => true) => {
        const picked = [];
        for (const p of pool) {
            if (picked.length >= count) break;
            if (!predicate(p)) continue;
            if (usedIds.has(p.ID) || usedImages.has(p.image)) continue;
            usedIds.add(p.ID);
            usedImages.add(p.image);
            picked.push(p);
        }
        return picked;
    };

    // Primary live filterable pool (16 lightweight stays covering categories, 100% unique images)
    const allProperties = pickUnique(candidateProperties, 16);
    const featuredStays = allProperties.slice(0, 8);

    // Villa & Resort carousel (8 distinct stays, zero overlap with live grid)
    const villaAndResortStays = pickUnique(
        candidateProperties,
        8,
        (p) => p.PROPERTY_TYPE === "villa" || p.PROPERTY_TYPE === "resort"
    );

    // Boutique Hotels & City Residences carousel (8 distinct stays, zero overlap with grid or villa carousel)
    const boutiqueAndUrbanStays = pickUnique(
        candidateProperties,
        8,
        (p) => p.PROPERTY_TYPE === "hotel" || p.PROPERTY_TYPE === "apartment" || p.PROPERTY_TYPE === "guesthouse"
    );

    const statsRow = statsRes[0]?.[0] || {};
    const homeData = {
        allProperties,
        featuredStays,
        villaAndResortStays,
        boutiqueAndUrbanStays,
        topDestinations,
        stats: {
            totalStays: Number(statsRow.total_stays || 0),
            totalCities: Number(statsRow.total_cities || 0),
        },
    };

    redis.set(cacheKey, JSON.stringify(homeData), "EX", 300).catch((cacheErr) => {
        console.error("Home cache write error:", cacheErr.message);
    });

    return homeData;
}

app.get("/", async (req, res) => {
    try {
        const [homeData, savedPropertyIds] = await Promise.all([
            loadHomeData(),
            getHomeSavedPropertyIds(req.user),
        ]);
        return res.render("index", {
            title: "Home",
            homeData,
            savedPropertyIds,
        });
    } catch (err) {
        console.error("Home route data load error (rendering fallback):", err.message);
        return res.render("index", {
            title: "Home",
            homeData: {
                allProperties: [],
                featuredStays: [],
                villaAndResortStays: [],
                boutiqueAndUrbanStays: [],
                topDestinations: [],
                stats: { totalStays: 0, totalCities: 0 },
            },
            savedPropertyIds: new Set(),
        });
    }
});

// Dev-only error page preview route (automatically disabled in production)
if (process.env.NODE_ENV !== "production") {
    app.get("/dev-error/:code", (req, res) => {
        const code = Number(req.params.code) || 500;
        return res.status(code).render("pages/error", {
            title: `${code} Error`,
            statusCode: code,
            heading: "",
            message: "",
        });
    });
}

// Step 12: 404 Not Found handler (runs when no route matched)
app.use((req, res) => {
    res.status(404).render("pages/error", {
        title: "404 Not Found",
        statusCode: 404,
        heading: "Page not found",
        message: "The page you are looking for does not exist or may have been moved.",
    });
});

// Step 13: Global error handler (catches unexpected crashes without showing raw stack traces)
app.use((err, req, res, next) => {
    if (res.headersSent) {
        return next(err);
    }

    const statusCode = err.status || err.statusCode || 500;
    if (statusCode >= 500) {
        console.error("Unhandled application error:", err);
    }

    let heading = "Something went wrong";
    let message = "An unexpected error occurred on our end. Please try again in a moment.";
    if (statusCode === 413) {
        heading = "Request too large";
        message = "The submitted data is too large. Please reduce the size and try again.";
    } else if (statusCode === 400) {
        heading = "Invalid request";
        message = "The request could not be processed because the data was malformed.";
    }

    return res.status(statusCode).render("pages/error", {
        title: `${statusCode} Error`,
        statusCode: statusCode,
        heading: heading,
        message: message,
    });
});

const PORT = Number(process.env.PORT) || 8080;
const server = app.listen(PORT, () => {
    console.log(`Server is listening on port ${PORT}`);
    startReconciliationScheduler();
});

// Graceful shutdown for Docker / Azure zero-downtime redeploys
let isShuttingDown = false;
async function shutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`${signal} received. Closing Stayora gracefully...`);
    stopReconciliationScheduler();

    const forceTimer = setTimeout(() => {
        console.error("Forced shutdown after timeout.");
        process.exit(1);
    }, 10000);
    forceTimer.unref();

    server.close(async () => {
        try {
            await Promise.allSettled([db.end(), redis.quit()]);
        } finally {
            clearTimeout(forceTimer);
            process.exit(0);
        }
    });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
