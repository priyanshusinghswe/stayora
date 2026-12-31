import express from "express";
import crypto from "crypto";
import db from "../config/db.js";
import redis from "../config/redis.js";
import { isLoggedIn, isValidUuid } from "../middlewares/auth.js";
import { getListingsCacheVersion } from "../utils/redisHelpers.js";
import { sendHostWelcomeEmail } from "../utils/mailer.js";
import { ACTIVE_BOOKING_HOLD_SQL } from "../utils/razorpayService.js";
import {
    ALL_INDIA_PHOTOS,
    ALL_ROOM_INTERIOR_PHOTOS,
    getCityStayPool,
    getPrimaryRoomPhoto,
} from "../utils/indianPhotos.js";

const lists = express.Router();

// Allowed filter values (prevents invalid or fake query params from hitting DB/Redis)
const ALLOWED_TYPES = ["All Types", "hotel", "resort", "villa", "apartment", "guesthouse", "hostel"];
const ALLOWED_PRICES = ["Any Price", "under_3000", "3000_5000", "5000_10000", "10000_20000", "above_20000"];
const ALLOWED_SORTS = ["Low to High", "High to Low", "Top Rated"];

// Helper: Safely read a query parameter as a single clean string
// (Protects against URL tricks like ?city=Goa&city=Mumbai where req.query.city becomes an Array)
function getCleanQueryText(value, maxLength) {
    if (typeof value !== "string") {
        return "";
    }
    return value.trim().slice(0, maxLength);
}

// Server-side approximate coordinate offset (~280m-460m) for public listing views & map JSON.
// Keeps exact host coordinates private until a guest has a confirmed booking.
const COORD_PRIVACY_SECRET = process.env.SESSION_SECRET || "stayora-approx-coords";

function getApproximateCoords(propertyId, rawLat, rawLng) {
    if (rawLat === null || rawLat === undefined || rawLng === null || rawLng === undefined) {
        return { latitude: null, longitude: null };
    }
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        return { latitude: null, longitude: null };
    }

    const digest = crypto
        .createHmac("sha256", COORD_PRIVACY_SECRET)
        .update(String(propertyId))
        .digest();

    const angle = (digest.readUInt16BE(0) / 65535) * 2 * Math.PI;
    const dist = 0.0025 + (digest.readUInt16BE(2) / 65535) * 0.0017;

    return {
        latitude: Number((lat + Math.sin(angle) * dist).toFixed(4)),
        longitude: Number((lng + Math.cos(angle) * dist).toFixed(4)),
    };
}

// 1. GET /listings -> Show approved stays with optional city, type, price, sort, and pagination
lists.get("/", async (req, res, next) => {
    try {
        // Step 1: Read and clean all filter inputs from URL query string
        const city = getCleanQueryText(req.query.city, 60);
        const rawType = getCleanQueryText(req.query.type, 30);
        const rawPrice = getCleanQueryText(req.query.price, 30);
        const rawSort = getCleanQueryText(req.query.sort, 30);

        // Use default values if user didn't pass a filter or passed an invalid one
        let type = "All Types";
        if (ALLOWED_TYPES.includes(rawType)) {
            type = rawType;
        }

        let price = "Any Price";
        if (ALLOWED_PRICES.includes(rawPrice)) {
            price = rawPrice;
        }

        let sort = "Low to High";
        if (ALLOWED_SORTS.includes(rawSort)) {
            sort = rawSort;
        }

        // Step 2: Read page number safely (12 properties per page)
        let page = parseInt(getCleanQueryText(req.query.page, 10), 10);
        if (!page || page < 1) {
            page = 1;
        }
        if (page > 10000) {
            page = 10000;
        }

        const limit = 12;

        // Step 3: Check Redis cache first using O(1) cache version number (fall back to MySQL if Redis is down)
        const cacheVersion = await getListingsCacheVersion();
        const cityKey = city ? city.toLowerCase() : "all";
        const cacheKey = `listings:v${cacheVersion}:${cityKey}:${type}:${price}:${sort}:${page}`;

        const [cachedValue, savedPropertyIds] = await Promise.all([
            redis.get(cacheKey).catch((cacheErr) => {
                console.error("Listings cache read error (falling back to MySQL):", cacheErr.message);
                return null;
            }),
            getSavedPropertyIds(req.user),
        ]);

        if (cachedValue) {
            const parsedObj = JSON.parse(cachedValue);
            if (parsedObj.coordsSafe) {
                return res.render("listings/listings", {
                    title: city ? `Stays in ${city}` : "All Stays",
                    listings: parsedObj.listings,
                    totalPages: parsedObj.totalPages,
                    currentPage: parsedObj.currentPage,
                    searchQuery: city,
                    type: type,
                    price: price,
                    sort: sort,
                    savedPropertyIds,
                });
            }
        }

        // Step 4: Build SQL WHERE conditions safely using ? placeholders
        let condition = "WHERE properties.verification_status = 'approved' AND properties.deleted_at IS NULL";
        const values = [];

        if (city) {
            condition = condition + " AND properties.city = ?";
            values.push(city);
        }

        if (type !== "All Types") {
            condition = condition + " AND properties.PROPERTY_TYPE = ?";
            values.push(type);
        }

        if (price === "under_3000") {
            condition = condition + " AND properties.price_per_night < 3000";
        } else if (price === "3000_5000") {
            condition = condition + " AND properties.price_per_night BETWEEN 3000 AND 5000";
        } else if (price === "5000_10000") {
            condition = condition + " AND properties.price_per_night BETWEEN 5000 AND 10000";
        } else if (price === "10000_20000") {
            condition = condition + " AND properties.price_per_night BETWEEN 10000 AND 20000";
        } else if (price === "above_20000") {
            condition = condition + " AND properties.price_per_night > 20000";
        }

        // Step 5: Count total matching properties & keep page number inside valid range
        const countResult = await db.execute(
            `SELECT COUNT(*) AS total FROM properties ${condition}`,
            values
        );
        const totalProperties = Number(countResult[0][0].total);

        let totalPages = Math.ceil(totalProperties / limit);
        if (totalPages < 1) {
            totalPages = 1;
        }
        if (page > totalPages) {
            page = totalPages;
        }
        const offset = (page - 1) * limit;

        // Step 6: Fetch 12 properties for this page with chosen sorting
        const queryValues = [...values, String(limit), String(offset)];
        let result;

        if (sort === "High to Low") {
            result = await db.execute(
                `SELECT * FROM properties ${condition} ORDER BY properties.price_per_night DESC, properties.ID LIMIT ? OFFSET ?`,
                queryValues
            );
        } else if (sort === "Top Rated") {
            result = await db.execute(
                `SELECT properties.*
                 FROM properties
                 LEFT JOIN review ON properties.ID = review.property_id
                 ${condition}
                 GROUP BY properties.ID
                 ORDER BY AVG(review.RATING) DESC, properties.ID
                 LIMIT ? OFFSET ?`,
                queryValues
            );
        } else {
            result = await db.execute(
                `SELECT * FROM properties ${condition} ORDER BY properties.price_per_night ASC, properties.ID LIMIT ? OFFSET ?`,
                queryValues
            );
        }

        const rawListings = result[0];

        // Guarantee every card on the rendered page has a unique Indian photo (never touches Cloudinary host uploads)
        const usedOnPage = new Set();
        let fallbackCursor = (page - 1) * 12;
        const listings = rawListings.map((item) => {
            const approx = getApproximateCoords(item.ID, item.latitude, item.longitude);
            const safeItem = { ...item, latitude: approx.latitude, longitude: approx.longitude };
            const img = safeItem.image || "";
            if (img.includes("cloudinary.com")) {
                usedOnPage.add(img);
                return safeItem;
            }
            if (img && !usedOnPage.has(img)) {
                usedOnPage.add(img);
                return safeItem;
            }
            const cityPool = getCityStayPool(safeItem.city);
            let replacement = cityPool.find((p) => !usedOnPage.has(p));
            if (!replacement) {
                for (let step = 0; step < ALL_INDIA_PHOTOS.length; step++) {
                    const cand = ALL_INDIA_PHOTOS[(fallbackCursor + step) % ALL_INDIA_PHOTOS.length];
                    if (!usedOnPage.has(cand)) {
                        replacement = cand;
                        break;
                    }
                }
                fallbackCursor++;
            }
            const finalImg = replacement || img || "/images/india/in-goa_agonda.jpg";
            usedOnPage.add(finalImg);
            return { ...safeItem, image: finalImg };
        });

        // Step 7: Save non-empty results in Redis in background (never blocks HTML render)
        if (listings.length > 0) {
            const finalCacheKey = `listings:v${cacheVersion}:${cityKey}:${type}:${price}:${sort}:${page}`;
            redis
                .set(
                    finalCacheKey,
                    JSON.stringify({ listings: listings, totalPages: totalPages, currentPage: page, coordsSafe: true }),
                    "EX",
                    600
                )
                .catch((cacheErr) => {
                    console.error("Listings cache write error:", cacheErr.message);
                });
        }

        return res.render("listings/listings", {
            title: city ? `Stays in ${city}` : "All Stays",
            listings: listings,
            currentPage: page,
            totalPages: totalPages,
            searchQuery: city,
            type: type,
            price: price,
            sort: sort,
            savedPropertyIds,
        });
    } catch (err) {
        return next(err);
    }
});

// 1B. GET /listings/map-states -> Always returns All-India state starting prices (1 single Redis key, ignores all filters)
lists.get("/map-states", async (req, res) => {
    try {
        const cacheVersion = await getListingsCacheVersion();
        const cacheKey = `listings:map:states:v${cacheVersion}`;

        let cachedValue = null;
        try {
            cachedValue = await redis.get(cacheKey);
        } catch (cacheErr) {
            console.error("Map states cache read error (falling back to MySQL):", cacheErr.message);
        }

        if (cachedValue) {
            return res.json(JSON.parse(cachedValue));
        }

        const [rows] = await db.execute(
            `SELECT
                TRIM(state) AS state,
                COUNT(*) AS stay_count,
                COUNT(DISTINCT city) AS city_count,
                MIN(price_per_night) AS min_price,
                AVG(CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND NOT (latitude = 0 AND longitude = 0) THEN latitude END) AS avg_lat,
                AVG(CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND NOT (latitude = 0 AND longitude = 0) THEN longitude END) AS avg_lng
             FROM properties
             WHERE verification_status = 'approved' AND deleted_at IS NULL
               AND state IS NOT NULL
               AND TRIM(state) <> ''
             GROUP BY TRIM(state)
             ORDER BY stay_count DESC, state ASC`
        );

        let totalStays = 0;
        const states = rows.map((row) => {
            const stayCount = Number(row.stay_count) || 0;
            totalStays += stayCount;
            return {
                state: row.state,
                stayCount,
                cityCount: Number(row.city_count) || 0,
                minPrice: Number(row.min_price) || 0,
                avgLat: row.avg_lat !== null && row.avg_lat !== undefined ? Number(row.avg_lat) : null,
                avgLng: row.avg_lng !== null && row.avg_lng !== undefined ? Number(row.avg_lng) : null,
            };
        });

        const payload = { totalStays, states };

        if (states.length > 0) {
            try {
                await redis.set(cacheKey, JSON.stringify(payload), "EX", 600);
            } catch (cacheErr) {
                console.error("Map states cache write error:", cacheErr.message);
            }
        }

        return res.json(payload);
    } catch (err) {
        console.error("Map states route error:", err);
        return res.status(500).json({ error: "Could not load All-India map data." });
    }
});

// 1C. GET /listings/map-state-stays -> Returns city breakdown & individual price pins for a clicked state/city
lists.get("/map-state-stays", async (req, res) => {
    try {
        const state = getCleanQueryText(req.query.state, 60);
        const city = getCleanQueryText(req.query.city, 60);

        if (!state) {
            return res.status(400).json({ error: "State is required." });
        }

        const cacheVersion = await getListingsCacheVersion();
        const stateKey = state.toLowerCase();
        const cityKey = city ? city.toLowerCase() : "all";
        const cacheKey = `listings:map:state:v${cacheVersion}:${stateKey}:${cityKey}`;

        const savedSet = await getSavedPropertyIds(req.user);
        const savedIds = Array.from(savedSet);

        let cachedValue = null;
        try {
            cachedValue = await redis.get(cacheKey);
        } catch (cacheErr) {
            console.error("Map state stays cache read error (falling back to MySQL):", cacheErr.message);
        }

        if (cachedValue) {
            const parsed = JSON.parse(cachedValue);
            return res.json({ ...parsed, savedIds });
        }

        const [cityRows] = await db.execute(
            `SELECT
                TRIM(city) AS city,
                COUNT(*) AS stay_count,
                MIN(price_per_night) AS min_price,
                AVG(CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND NOT (latitude = 0 AND longitude = 0) THEN latitude END) AS avg_lat,
                AVG(CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND NOT (latitude = 0 AND longitude = 0) THEN longitude END) AS avg_lng
             FROM properties
             WHERE verification_status = 'approved' AND deleted_at IS NULL
               AND TRIM(state) = ?
               AND city IS NOT NULL
               AND TRIM(city) <> ''
             GROUP BY TRIM(city)
             ORDER BY stay_count DESC, city ASC`,
            [state]
        );

        let totalInState = 0;
        const cities = cityRows.map((row) => {
            const stayCount = Number(row.stay_count) || 0;
            totalInState += stayCount;
            return {
                city: row.city,
                stayCount,
                minPrice: Number(row.min_price) || 0,
                avgLat: row.avg_lat !== null && row.avg_lat !== undefined ? Number(row.avg_lat) : null,
                avgLng: row.avg_lng !== null && row.avg_lng !== undefined ? Number(row.avg_lng) : null,
            };
        });

        let stays = [];
        const shouldLoadStays = Boolean(city) || cities.length <= 1;

        if (shouldLoadStays && totalInState > 0) {
            const whereClause = city
                ? `WHERE verification_status = 'approved' AND deleted_at IS NULL AND TRIM(state) = ? AND TRIM(city) = ?`
                : `WHERE verification_status = 'approved' AND deleted_at IS NULL AND TRIM(state) = ?`;
            const params = city ? [state, city] : [state];

            const [stayRows] = await db.execute(
                `SELECT ID, title, image, city, state, PROPERTY_TYPE, price_per_night, latitude, longitude
                 FROM properties
                 ${whereClause}
                 ORDER BY price_per_night ASC, ID ASC
                 LIMIT 45`,
                params
            );

            stays = stayRows.map((row) => {
                const approx = getApproximateCoords(row.ID, row.latitude, row.longitude);
                return {
                    id: row.ID,
                    title: row.title,
                    image: row.image,
                    city: row.city,
                    state: row.state,
                    type: row.PROPERTY_TYPE,
                    price: Number(row.price_per_night) || 0,
                    lat: approx.latitude,
                    lng: approx.longitude,
                };
            });
        }

        const publicPayload = {
            state,
            city: city || (cities.length === 1 ? cities[0].city : ""),
            totalInState,
            cities,
            stays,
        };

        if (totalInState > 0) {
            try {
                await redis.set(cacheKey, JSON.stringify(publicPayload), "EX", 600);
            } catch (cacheErr) {
                console.error("Map state stays cache write error:", cacheErr.message);
            }
        }

        return res.json({ ...publicPayload, savedIds });
    } catch (err) {
        console.error("Map state stays route error:", err);
        return res.status(500).json({ error: "Could not load stays for this state." });
    }
});

// 2. GET /listings/update/host -> Read-only route for unlogged-in "+ Become a Host" clicks
// Never changes database on GET! If user is logged out, isLoggedIn flashes "Please log in first."
lists.get("/update/host", isLoggedIn, (req, res) => {
    if (req.user.ROLE === "host") {
        return res.redirect("/host/dashboard");
    }
    if (req.user.ROLE === "admin") {
        req.flash("error", "Admin accounts cannot be switched to host accounts.");
        return res.redirect("/");
    }
    return res.redirect("/");
});

// 3. POST /listings/update/host -> Upgrades a logged-in guest to host (CSRF-protected!)
lists.post("/update/host", isLoggedIn, async (req, res, next) => {
    try {
        if (req.user.ROLE === "admin") {
            req.flash("error", "Admin accounts cannot be switched to host accounts.");
            return res.redirect("/");
        }

        if (req.user.ROLE !== "host") {
            await db.execute("UPDATE users SET ROLE = ? WHERE ID = ?", ["host", req.user.ID]);
            req.user.ROLE = "host";
            req.session.hostWelcome = {
                hostName: req.user.NAME || "",
            };

            // Send Welcome to Hosting email in the background (skip fake @stayora.dev seed addresses)
            const userEmail = String(req.user.EMAIL || "").trim();
            if (userEmail && !userEmail.toLowerCase().endsWith("@stayora.dev")) {
                sendHostWelcomeEmail(userEmail, req.user.NAME).catch((emailErr) => {
                    console.error("Host welcome email error:", emailErr);
                });
            }
        }

        return res.redirect("/host/dashboard");
    } catch (err) {
        return next(err);
    }
});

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

function buildPropertyMeta(property) {
    const price = Number(property.price_per_night || 0).toLocaleString("en-IN");
    const shortDesc = String(property.description || "").trim().slice(0, 120);
    return {
        ogTitle: `Demo: ${property.title}, ${property.city} | Stayora`,
        ogDescription: `Demo showcase only (not accepting real bookings). ${property.title} in ${property.city}, ${property.state} from ₹${price}/night. ${shortDesc}`.trim(),
        ogImage: property.image || undefined,
    };
}

function formatLocalDate(dateObj) {
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, "0");
    const day = String(dateObj.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

// 3B. GET /listings/:id/availability -> Public read-only room availability for the show page calendar
// Returns only anonymous booked date ranges (no guest PII) so visitors can check dates & prices without logging in.
lists.get("/:id/availability", async (req, res) => {
    try {
        const propertyId = req.params.id;
        if (!isValidUuid(propertyId)) {
            return res.status(404).json({ error: "Property not found." });
        }

        const [propertyRows] = await db.execute(
            `SELECT ID, AVAILABILITY_STATUS, check_in_time
             FROM properties
             WHERE ID = ? AND verification_status = 'approved'`,
            [propertyId]
        );
        if (propertyRows.length === 0) {
            return res.status(404).json({ error: "Property not found." });
        }

        const property = propertyRows[0];
        const [roomRows] = await db.execute(
            `SELECT ID, ROOM_TYPE, PRICE_PER_NIGHT, CAPACITY, TOTAL_ROOMS
             FROM rooms
             WHERE property_id = ?
             ORDER BY PRICE_PER_NIGHT ASC`,
            [propertyId]
        );

        const now = new Date();
        const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const todayStr = formatLocalDate(todayDate);

        // If today's check-in cutoff time has already passed, earliest check-in starts tomorrow
        const timeParts = String(property.check_in_time || "13:00:00").split(":");
        const todayCheckInCutoff = new Date(todayDate.getTime());
        todayCheckInCutoff.setHours(Number(timeParts[0]) || 13, Number(timeParts[1]) || 0, 0, 0);

        const earliestDate = new Date(todayDate.getTime());
        if (now >= todayCheckInCutoff) {
            earliestDate.setDate(earliestDate.getDate() + 1);
        }
        const earliestCheckIn = formatLocalDate(earliestDate);

        // Fetch upcoming active bookings & non-expired payment holds for all rooms of this property
        const [bookingRows] = await db.execute(
            `SELECT bookings.ROOM_ID, bookings.CHECK_IN_DATE, bookings.CHECK_OUT_DATE, bookings.rooms_count
             FROM bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             WHERE rooms.property_id = ? AND rooms.deleted_at IS NULL
               AND ${ACTIVE_BOOKING_HOLD_SQL}
               AND bookings.CHECK_OUT_DATE > ?`,
            [propertyId, todayStr]
        );

        const bookingsByRoom = new Map();
        for (const row of bookingRows) {
            if (!bookingsByRoom.has(row.ROOM_ID)) {
                bookingsByRoom.set(row.ROOM_ID, []);
            }
            bookingsByRoom.get(row.ROOM_ID).push({
                checkIn: row.CHECK_IN_DATE,
                checkOut: row.CHECK_OUT_DATE,
                roomsCount: Number(row.rooms_count || 1),
            });
        }

        const rooms = roomRows.map((room) => ({
            id: room.ID,
            roomType: room.ROOM_TYPE,
            pricePerNight: Number(room.PRICE_PER_NIGHT),
            capacity: Number(room.CAPACITY),
            totalRooms: Number(room.TOTAL_ROOMS),
            bookings: bookingsByRoom.get(room.ID) || [],
        }));

        res.set("Cache-Control", "no-store");
        return res.json({
            today: todayStr,
            earliestCheckIn,
            maxStayNights: 60,
            maxAdvanceDays: 365,
            propertyAvailable: property.AVAILABILITY_STATUS === "available",
            rooms,
        });
    } catch (err) {
        console.error("Availability check error:", err);
        return res.status(500).json({ error: "Unable to load room availability." });
    }
});

// 4. GET /listings/:id -> Show full details of a single approved property (kept last after static routes)
lists.get("/:id", async (req, res, next) => {
    try {
        const propertyId = req.params.id;

        // Reject invalid UUID format before querying Redis or MySQL
        if (!isValidUuid(propertyId)) {
            req.flash("error", "Property not found.");
            return res.redirect("/listings");
        }

        const cacheKey = `property:${propertyId}`;

        // Step 1: Check Redis cache first (fall back to MySQL if Redis is down)
        let cachedData = null;
        try {
            cachedData = await redis.get(cacheKey);
        } catch (cacheErr) {
            console.error("Property cache read error (falling back to MySQL):", cacheErr.message);
        }

        const savedPropertyIds = await getSavedPropertyIds(req.user);

        if (cachedData) {
            const parsedData = JSON.parse(cachedData);
            if (parsedData.coordsSafe && parsedData.roomsVerified && Array.isArray(parsedData.similarStays)) {
                return res.render("listings/show", {
                    title: parsedData.property.title,
                    ...buildPropertyMeta(parsedData.property),
                    property: parsedData.property,
                    host: parsedData.host,
                    propertyImages: parsedData.propertyImages,
                    propertyAmenities: parsedData.propertyAmenities,
                    rooms: parsedData.rooms,
                    reviews: parsedData.reviews,
                    avgRating: parsedData.avgRating,
                    similarStays: parsedData.similarStays,
                    savedPropertyIds,
                });
            }
        }

        // Step 2: Fetch approved property from MySQL
        const propertyResult = await db.execute(
            `SELECT * FROM properties WHERE ID = ? AND verification_status = 'approved'`,
            [propertyId]
        );
        if (propertyResult[0].length === 0) {
            req.flash("error", "Property not found.");
            return res.redirect("/listings");
        }
        const rawProperty = propertyResult[0][0];
        const approxCoords = getApproximateCoords(rawProperty.ID, rawProperty.latitude, rawProperty.longitude);
        const property = {
            ...rawProperty,
            latitude: approxCoords.latitude,
            longitude: approxCoords.longitude,
        };

        // Step 3: Fetch host info
        const hostResult = await db.execute(
            `SELECT NAME, avatar_url, is_host_verified FROM users WHERE ID = ?`,
            [property.HOST_ID]
        );
        let host = { NAME: "Stayora Host", avatar_url: null, is_host_verified: 0 };
        if (hostResult[0].length > 0) {
            host = hostResult[0][0];
        }

        // Step 4: Fetch gallery images, amenities, rooms, room images, and room amenities
        const imagesResult = await db.execute(
            `SELECT IMAGE_URL FROM property_images WHERE property_id = ?`,
            [propertyId]
        );
        const propertyImages = imagesResult[0];

        const amenitiesResult = await db.execute(
            `SELECT amenities.NAME
             FROM property_amenities
             JOIN amenities ON property_amenities.AMENITY_ID = amenities.ID
             WHERE property_amenities.property_id = ?`,
            [propertyId]
        );
        const propertyAmenities = amenitiesResult[0];

        const roomsResult = await db.execute(
            `SELECT * FROM rooms WHERE property_id = ? AND deleted_at IS NULL ORDER BY PRICE_PER_NIGHT ASC`,
            [propertyId]
        );
        const rooms = roomsResult[0];

        const roomImagesResult = await db.execute(
            `SELECT room_images.ROOM_ID, room_images.IMAGE_URL
             FROM room_images
             JOIN rooms ON room_images.ROOM_ID = rooms.ID
             WHERE rooms.property_id = ? AND rooms.deleted_at IS NULL`,
            [propertyId]
        );
        const roomImages = roomImagesResult[0];

        const roomAmenitiesResult = await db.execute(
            `SELECT room_amenities.ROOM_ID, amenities.NAME
             FROM room_amenities
             JOIN amenities ON room_amenities.AMENITY_ID = amenities.ID
             JOIN rooms ON room_amenities.ROOM_ID = rooms.ID
             WHERE rooms.property_id = ? AND rooms.deleted_at IS NULL`,
            [propertyId]
        );
        const roomAmenities = roomAmenitiesResult[0];

        // Attach each room's images and amenities to that room object.
        // Guarantee seeded/non-Cloudinary room photos are authentic Indian room interiors
        // and never repeat across rooms on the same stay page (host Cloudinary uploads stay untouched).
        const usedRoomUrls = new Set();
        const propertyCoverSet = new Set(
            [property.image, ...propertyImages.map((img) => img.IMAGE_URL)].filter(Boolean)
        );
        let fallbackIdx = 0;

        const pickUnusedRoomInterior = (preferredUrl) => {
            if (preferredUrl && !usedRoomUrls.has(preferredUrl) && !propertyCoverSet.has(preferredUrl)) {
                usedRoomUrls.add(preferredUrl);
                return preferredUrl;
            }
            for (let step = 0; step < ALL_ROOM_INTERIOR_PHOTOS.length; step++) {
                const cand = ALL_ROOM_INTERIOR_PHOTOS[(fallbackIdx + step) % ALL_ROOM_INTERIOR_PHOTOS.length];
                if (!usedRoomUrls.has(cand) && !propertyCoverSet.has(cand)) {
                    fallbackIdx = (fallbackIdx + step + 1) % ALL_ROOM_INTERIOR_PHOTOS.length;
                    usedRoomUrls.add(cand);
                    return cand;
                }
            }
            return preferredUrl || ALL_ROOM_INTERIOR_PHOTOS[0];
        };

        for (let room of rooms) {
            room.images = [];
            room.amenities = [];

            const expectedPrimary = getPrimaryRoomPhoto(room.ROOM_TYPE);
            const rawImgs = roomImages
                .filter((img) => img.ROOM_ID === room.ID)
                .sort((a, b) => {
                    const aPrimary = a.IMAGE_URL === expectedPrimary ? 0 : 1;
                    const bPrimary = b.IMAGE_URL === expectedPrimary ? 0 : 1;
                    return aPrimary - bPrimary;
                });

            if (rawImgs.length === 0) {
                const primary = pickUnusedRoomInterior(expectedPrimary);
                room.images.push({ ROOM_ID: room.ID, IMAGE_URL: primary });
            } else {
                for (let idx = 0; idx < rawImgs.length; idx++) {
                    const rawUrl = rawImgs[idx].IMAGE_URL || "";
                    if (rawUrl.includes("cloudinary.com")) {
                        usedRoomUrls.add(rawUrl);
                        room.images.push(rawImgs[idx]);
                        continue;
                    }
                    const isLocalRoomPhoto = rawUrl.startsWith("/images/rooms/");
                    if (isLocalRoomPhoto && !usedRoomUrls.has(rawUrl) && !propertyCoverSet.has(rawUrl)) {
                        usedRoomUrls.add(rawUrl);
                        room.images.push(rawImgs[idx]);
                    } else {
                        const preferred = idx === 0 ? expectedPrimary : null;
                        room.images.push({
                            ROOM_ID: room.ID,
                            IMAGE_URL: pickUnusedRoomInterior(preferred),
                        });
                    }
                }
            }

            for (let am of roomAmenities) {
                if (am.ROOM_ID === room.ID) {
                    room.amenities.push(am);
                }
            }
        }

        // Step 5: Fetch reviews (newest first) and calculate average rating
        const reviewsResult = await db.execute(
            `SELECT review.ID, review.RATING, review.COMMENT, users.NAME AS reviewer_name, users.avatar_url AS reviewer_avatar
             FROM review
             JOIN users ON review.USER_ID = users.ID
             WHERE review.property_id = ?
             ORDER BY review.CREATED_AT DESC`,
            [propertyId]
        );
        const reviews = reviewsResult[0];

        let totalRating = 0;
        for (let rev of reviews) {
            totalRating = totalRating + rev.RATING;
        }
        let avgRating = 0;
        if (reviews.length > 0) {
            avgRating = (totalRating / reviews.length).toFixed(1);
        }

        // Step 6: Fetch up to 4 similar approved stays ranked by relevance score with unique images
        const basePrice = Number(property.price_per_night) || 0;
        const [similarCandidates] = await db.execute(
            `SELECT
                 properties.ID,
                 properties.title,
                 properties.image,
                 properties.city,
                 properties.state,
                 properties.PROPERTY_TYPE,
                 properties.price_per_night,
                 ROUND(COALESCE(AVG(review.RATING), 0), 1) AS avg_rating,
                 COUNT(review.ID) AS review_count,
                 (
                     IF(properties.city = ?, 4, 0) +
                     IF(properties.PROPERTY_TYPE = ?, 3, 0) +
                     IF(properties.state = ?, 2, 0) +
                     IF(properties.price_per_night BETWEEN ? AND ?, 2, 0) +
                     IF(properties.AVAILABILITY_STATUS = 'available', 1, 0)
                 ) AS relevance_score
             FROM properties
             LEFT JOIN review ON properties.ID = review.property_id
             WHERE properties.verification_status = 'approved' AND properties.deleted_at IS NULL
               AND properties.ID != ?
             GROUP BY properties.ID
             ORDER BY
                 relevance_score DESC,
                 ABS(properties.price_per_night - ?) ASC,
                 avg_rating DESC,
                 properties.ID ASC
             LIMIT 24`,
            [
                property.city,
                property.PROPERTY_TYPE,
                property.state,
                Math.floor(basePrice * 0.65),
                Math.ceil(basePrice * 1.35),
                property.ID,
                basePrice,
            ]
        );

        const usedDetailImages = new Set(
            [
                property.image,
                ...propertyImages.map((img) => img.IMAGE_URL),
                ...rooms.flatMap((r) => r.images.map((img) => img.IMAGE_URL)),
            ].filter(Boolean)
        );
        const similarStays = [];
        for (const cand of similarCandidates) {
            if (similarStays.length >= 4) break;
            if (cand.image && usedDetailImages.has(cand.image)) continue;
            if (cand.image) usedDetailImages.add(cand.image);
            similarStays.push(cand);
        }

        // If same-city candidates exhausted all distinct photos for that city, fill remaining slots
        // with matching property-type stays from other Indian cities so zero photos repeat on the page.
        if (similarStays.length < 4) {
            const [crossCityCandidates] = await db.execute(
                `SELECT
                     properties.ID,
                     properties.title,
                     properties.image,
                     properties.city,
                     properties.state,
                     properties.PROPERTY_TYPE,
                     properties.price_per_night,
                     ROUND(COALESCE(AVG(review.RATING), 0), 1) AS avg_rating,
                     COUNT(review.ID) AS review_count
                 FROM properties
                 LEFT JOIN review ON properties.ID = review.property_id
                 WHERE properties.verification_status = 'approved' AND properties.deleted_at IS NULL
                   AND properties.ID != ?
                   AND properties.city != ?
                 GROUP BY properties.ID
                 ORDER BY
                     IF(properties.PROPERTY_TYPE = ?, 1, 0) DESC,
                     ABS(properties.price_per_night - ?) ASC,
                     avg_rating DESC
                 LIMIT 30`,
                [property.ID, property.city, property.PROPERTY_TYPE, basePrice]
            );
            for (const cand of crossCityCandidates) {
                if (similarStays.length >= 4) break;
                if (similarStays.some((s) => s.ID === cand.ID)) continue;
                if (cand.image && usedDetailImages.has(cand.image)) continue;
                if (cand.image) usedDetailImages.add(cand.image);
                similarStays.push(cand);
            }
        }

        for (const cand of similarCandidates) {
            if (similarStays.length >= 4) break;
            if (!similarStays.some((s) => s.ID === cand.ID)) similarStays.push(cand);
        }

        // Step 7: Save in Redis cache for 10 minutes
        const dataToCache = {
            coordsSafe: true,
            roomsVerified: true,
            property: property,
            host: host,
            propertyImages: propertyImages,
            propertyAmenities: propertyAmenities,
            rooms: rooms,
            reviews: reviews,
            avgRating: avgRating,
            similarStays: similarStays,
        };
        try {
            await redis.set(cacheKey, JSON.stringify(dataToCache), "EX", 600);
        } catch (cacheErr) {
            console.error("Property cache write error:", cacheErr.message);
        }

        return res.render("listings/show", {
            title: property.title,
            ...buildPropertyMeta(property),
            property: property,
            host: host,
            propertyImages: propertyImages,
            propertyAmenities: propertyAmenities,
            rooms: rooms,
            reviews: reviews,
            avgRating: avgRating,
            similarStays: similarStays,
            savedPropertyIds,
        });
    } catch (err) {
        return next(err);
    }
});

// Error handling middleware for listings routes
lists.use((err, req, res, next) => {
    console.error("Listings route error:", err);
    req.flash("error", "Some unexpected error occurred. Please try again!");
    return res.redirect("/");
});

export default lists;
