import express from "express";
import db from "../config/db.js";
import redis from "../config/redis.js";
import { getCityDestinationHero } from "../utils/indianPhotos.js";

const pageRouter = express.Router();

async function getSavedPropertyIds(user) {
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
        console.error("Wishlist lookup error:", err.message);
        return new Set();
    }
}

// Explore by Category Page (with Redis caching)
pageRouter.get("/categories", async (req, res, next) => {
    try {
        const cacheKey = "categories:all";

        // Step 1: Check Redis cache and user wishlist in parallel (fall back to MySQL if Redis is down)
        const [cachedData, savedPropertyIds] = await Promise.all([
            redis.get(cacheKey).catch((cacheErr) => {
                console.error("Categories cache read error (falling back to MySQL):", cacheErr.message);
                return null;
            }),
            getSavedPropertyIds(req.user),
        ]);

        if (cachedData) {
            const parsedCategories = JSON.parse(cachedData);
            return res.render("pages/categories", {
                title: "Categories",
                categories: parsedCategories,
                savedPropertyIds,
            });
        }

        // Step 2: List of all property categories to fetch from MySQL
        const categoryList = [
            { type: "hotel", heading: "Hotels", description: "Boutique and classic hotels with full-service comfort." },
            { type: "resort", heading: "Resorts", description: "Relaxing getaways with pools, spas, and scenic views." },
            { type: "villa", heading: "Villas", description: "Private luxury villas ideal for families and group escapes." },
            { type: "apartment", heading: "Apartments", description: "Modern urban apartments with home-like convenience." },
            { type: "guesthouse", heading: "Guesthouses", description: "Warm, peaceful homestays and heritage guesthouses." },
            { type: "hostel", heading: "Hostels", description: "Budget-friendly social stays for solo travellers and backpackers." }
        ];

        // Step 3: Fetch candidate approved properties for all 6 categories in parallel, then deduplicate images across all 24 cards
        const categoryCandidates = await Promise.all(
            categoryList.map(async (categoryItem) => {
                const [rows] = await db.execute(
                    `SELECT ID, title, image, city, state, price_per_night, PROPERTY_TYPE
                     FROM properties
                     WHERE PROPERTY_TYPE = ? AND verification_status = 'approved' AND deleted_at IS NULL
                     ORDER BY price_per_night ASC
                     LIMIT 28`,
                    [categoryItem.type]
                );
                return { categoryItem, rows };
            })
        );

        const usedCategoryImages = new Set();
        const categories = categoryCandidates.map(({ categoryItem, rows }) => {
            const picked = [];
            for (const row of rows) {
                if (picked.length >= 4) break;
                if (row.image && usedCategoryImages.has(row.image)) continue;
                if (row.image) usedCategoryImages.add(row.image);
                picked.push(row);
            }
            // Fallback only if fewer than 4 unique images exist in DB
            for (const row of rows) {
                if (picked.length >= 4) break;
                if (!picked.some((p) => p.ID === row.ID)) picked.push(row);
            }
            return {
                type: categoryItem.type,
                heading: categoryItem.heading,
                description: categoryItem.description,
                properties: picked,
            };
        });

        // Step 4: Save the categories array in Redis cache in background (never blocks HTML render)
        redis.set(cacheKey, JSON.stringify(categories), "EX", 600).catch((cacheErr) => {
            console.error("Categories cache write error:", cacheErr.message);
        });

        // Step 5: Render the categories EJS page
        return res.render("pages/categories", {
            title: "Categories",
            categories: categories,
            savedPropertyIds,
        });
    } catch (err) {
        return next(err);
    }
});

// Popular Destinations Page (with 10-minute Redis caching)
pageRouter.get("/destinations", async (req, res, next) => {
    try {
        const cacheKey = "destinations:popular";

        // Step 1: Check if popular destinations data is already cached in Redis (fall back to MySQL if Redis is down)
        let cachedData = null;
        try {
            cachedData = await redis.get(cacheKey);
        } catch (cacheErr) {
            console.error("Destinations cache read error (falling back to MySQL):", cacheErr.message);
        }

        if (cachedData) {
            const parsedDestinations = JSON.parse(cachedData);
            return res.render("pages/destinations", {
                title: "Popular Destinations",
                destinations: parsedDestinations,
            });
        }

        // Step 2: Fetch top 12 cities with the most approved stays from MySQL
        const [cityRows] = await db.execute(
            `SELECT city,
                    state,
                    COUNT(*) AS stay_count,
                    MIN(price_per_night) AS min_price
             FROM properties
             WHERE verification_status = 'approved' AND deleted_at IS NULL
             GROUP BY city, state
             ORDER BY stay_count DESC, city ASC
             LIMIT 12`
        );

        // Step 3: Assign each Indian city its dedicated unique destination landmark photograph
        const destinations = cityRows.map((row) => ({
            city: row.city,
            state: row.state,
            stayCount: Number(row.stay_count || 0),
            minPrice: Number(row.min_price || 0).toLocaleString("en-IN"),
            image: getCityDestinationHero(row.city),
        }));

        // Step 4: Save destinations in Redis cache in background (never blocks HTML render)
        redis.set(cacheKey, JSON.stringify(destinations), "EX", 600).catch((cacheErr) => {
            console.error("Destinations cache write error:", cacheErr.message);
        });

        // Step 5: Render the Popular Destinations EJS page
        return res.render("pages/destinations", {
            title: "Popular Destinations",
            destinations: destinations,
        });
    } catch (err) {
        return next(err);
    }
});

// Company Pages
pageRouter.get("/about", (req, res) => {
    return res.render("pages/about", { title: "About Stayora" });
});

pageRouter.get("/contact", (req, res) => {
    return res.render("pages/contact", { title: "Contact Us" });
});

// Support & Legal Pages
pageRouter.get("/help", (req, res) => {
    return res.render("pages/help", { title: "Help Centre" });
});

pageRouter.get("/privacy", (req, res) => {
    return res.render("pages/privacy", { title: "Privacy Policy" });
});

pageRouter.get("/terms", (req, res) => {
    return res.render("pages/terms", { title: "Terms & Conditions" });
});

// Dynamic XML Sitemap for Google Search Console (10-minute Redis cache with MySQL fallback)
function escapeXml(str) {
    return String(str)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

pageRouter.get("/sitemap.xml", async (req, res, next) => {
    try {
        const baseUrl = (process.env.APP_URL || "https://bookstayora.in").trim().replace(/\/+$/, "");
        const cacheKey = "sitemap:xml";

        let cachedXml = null;
        try {
            cachedXml = await redis.get(cacheKey);
        } catch (cacheErr) {
            console.error("Sitemap cache read error:", cacheErr.message);
        }

        if (cachedXml) {
            res.type("application/xml");
            return res.send(cachedXml);
        }

        const staticPaths = [
            { path: "/", priority: "1.0", changefreq: "daily" },
            { path: "/listings", priority: "0.9", changefreq: "daily" },
            { path: "/destinations", priority: "0.8", changefreq: "weekly" },
            { path: "/categories", priority: "0.8", changefreq: "weekly" },
            { path: "/about", priority: "0.5", changefreq: "monthly" },
            { path: "/contact", priority: "0.5", changefreq: "monthly" },
            { path: "/help", priority: "0.5", changefreq: "monthly" },
            { path: "/privacy", priority: "0.3", changefreq: "yearly" },
            { path: "/terms", priority: "0.3", changefreq: "yearly" },
        ];

        const [rows] = await db.execute(
            `SELECT ID, updated_at
             FROM properties
             WHERE verification_status = 'approved' AND deleted_at IS NULL
             ORDER BY updated_at DESC
             LIMIT 1000`
        );

        const urls = staticPaths.map(
            (u) =>
                `  <url>\n    <loc>${escapeXml(baseUrl + u.path)}</loc>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
        );

        for (const row of rows) {
            const lastmod = row.updated_at ? String(row.updated_at).slice(0, 10) : "";
            const lastmodTag = lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : "";
            urls.push(
                `  <url>\n    <loc>${escapeXml(`${baseUrl}/listings/${row.ID}`)}</loc>${lastmodTag}\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>`
            );
        }

        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;

        try {
            await redis.set(cacheKey, xml, "EX", 600);
        } catch (cacheErr) {
            console.error("Sitemap cache write error:", cacheErr.message);
        }

        res.type("application/xml");
        return res.send(xml);
    } catch (err) {
        return next(err);
    }
});

// Error-handling middleware for pages routes
pageRouter.use((err, req, res, next) => {
    console.error("Pages route error:", err);
    req.flash("error", "Something went wrong. Please try again.");
    return res.redirect("/");
});

export default pageRouter;
