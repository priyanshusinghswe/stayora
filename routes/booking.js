import express from "express";
import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";
import db from "../config/db.js";
import redis from "../config/redis.js";
import {
    getRazorpayClient,
    getRazorpayKeyId,
    isRazorpayConfigured,
} from "../config/razorpay.js";
import { isLoggedIn, isGuest, isValidUuid } from "../middlewares/auth.js";
import { bookingSchema } from "../utils/validator.js";
import { atomicIncrWithExpiry } from "../utils/redisHelpers.js";
import { formatDisplayDate } from "../utils/cancellationPolicy.js";
import {
    ACTIVE_BOOKING_HOLD_SQL,
    confirmRazorpayPayment,
    dispatchBookingConfirmationEmail,
    fetchRazorpayPaymentMethod,
    formatLocalDate,
    formatTime12Hour,
    getPeakNightlyOccupancy,
    reconcilePendingOrders,
    releasePendingHold,
    verifyRazorpayPaymentSignature,
} from "../utils/razorpayService.js";

export { getPeakNightlyOccupancy };

const bookingRouter = express.Router();

const MAX_STAY_NIGHTS = 60;                // Max nights in a single booking
const MAX_ADVANCE_BOOKING_DAYS = 365;      // Cannot book more than 1 year in advance
const MAX_ACTIVE_BOOKINGS = 15;            // Max upcoming bookings allowed per user
const CHECKOUT_TTL_SECONDS = 600;          // 10 minutes to complete checkout

// Protect all /bookings/* routes: user must be logged in as a guest or host
bookingRouter.use(isLoggedIn, isGuest);

function formatInr(amount) {
    return Number(amount || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

function expectsJson(req) {
    return req.is("application/json") || req.get("x-requested-with") === "fetch";
}

function buildConfirmedSessionSummary(booking, roomTitle, roomType, nights, email, paymentMethod = "razorpay") {
    return {
        bookingRef: booking.ID.slice(0, 8).toUpperCase(),
        hotelName: roomTitle,
        roomType,
        roomsCount: Number(booking.rooms_count || 1),
        nights,
        guests: Number(booking.GUESTS || 1),
        checkIn: formatDisplayDate(booking.CHECK_IN_DATE),
        checkOut: formatDisplayDate(booking.CHECK_OUT_DATE),
        totalAmount: Number(booking.TOTAL_AMOUNT || 0).toLocaleString("en-IN"),
        email,
        paymentMethod,
    };
}

// Rate limiter: Max 10 booking/order attempts per 15 minutes per user
async function bookingRateLimiter(req, res, next) {
    try {
        const redisKey = `booking:create:${req.user.ID}:${req.ip}`;
        const attempts = await atomicIncrWithExpiry(redisKey, 900);

        if (attempts > 10) {
            if (expectsJson(req)) {
                return res.status(429).json({
                    ok: false,
                    error: "Too many booking attempts. Please wait 15 minutes before trying again.",
                });
            }
            req.flash("error", "Too many booking attempts. Please wait 15 minutes before trying again.");
            return res.redirect("/listings");
        }
        return next();
    } catch (err) {
        return next(err);
    }
}

// 1. GET /bookings/new/:roomId -> Show booking details page for a specific room
bookingRouter.get("/new/:roomId", async (req, res, next) => {
    try {
        const roomId = req.params.roomId;
        if (!isValidUuid(roomId)) {
            req.flash("error", "Room not found.");
            return res.redirect("/listings");
        }

        const roomResult = await db.execute(
            `SELECT rooms.*,
                    properties.ID AS property_id,
                    properties.title AS property_title,
                    properties.image AS property_image,
                    properties.location AS property_location,
                    properties.city AS property_city,
                    properties.state AS property_state,
                    properties.check_in_time,
                    properties.check_out_time,
                    properties.cancellation_policy,
                    properties.AVAILABILITY_STATUS,
                    properties.verification_status,
                    properties.HOST_ID
             FROM rooms
             JOIN properties ON rooms.property_id = properties.ID
             WHERE rooms.ID = ?
               AND rooms.deleted_at IS NULL
               AND properties.deleted_at IS NULL`,
            [roomId]
        );
        const roomRows = roomResult[0];

        if (roomRows.length === 0) {
            req.flash("error", "Room not found.");
            return res.redirect("/listings");
        }

        const room = roomRows[0];

        if (room.verification_status !== "approved") {
            req.flash("error", "This property is not available for booking.");
            return res.redirect("/listings");
        }

        if (room.AVAILABILITY_STATUS !== "available" || room.TOTAL_ROOMS < 1) {
            req.flash("error", "This property is currently unavailable for booking.");
            return res.redirect(`/listings/${room.property_id}`);
        }

        if (room.HOST_ID === req.user.ID) {
            req.flash("error", "You cannot book your own property.");
            return res.redirect(`/listings/${room.property_id}`);
        }

        const imageResult = await db.execute(
            `SELECT IMAGE_URL FROM room_images WHERE ROOM_ID = ? LIMIT 1`,
            [roomId]
        );

        let roomImage = room.property_image;
        if (imageResult[0].length > 0) {
            roomImage = imageResult[0][0].IMAGE_URL;
        }

        const today = formatLocalDate(new Date());

        return res.render("bookings/new", {
            title: `Book ${room.ROOM_TYPE}`,
            room,
            roomImage,
            today,
        });
    } catch (err) {
        return next(err);
    }
});

// 2. POST /bookings/new/:roomId -> Validate dates & room availability, then redirect to payment checkout
bookingRouter.post("/new/:roomId", async (req, res, next) => {
    try {
        const roomId = req.params.roomId;
        if (!isValidUuid(roomId)) {
            req.flash("error", "Invalid room selected.");
            return res.redirect("/listings");
        }

        const validation = bookingSchema.safeParse(req.body);
        if (!validation.success) {
            req.flash("error", validation.error.issues[0].message);
            return res.redirect(`/bookings/new/${roomId}`);
        }

        const { checkIn, checkOut, roomsCount, guests } = validation.data;

        const now = new Date();
        const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const checkInDate = new Date(`${checkIn}T00:00:00`);
        const checkOutDate = new Date(`${checkOut}T00:00:00`);

        if (checkInDate < todayDate) {
            req.flash("error", "Check-in date cannot be in the past.");
            return res.redirect(`/bookings/new/${roomId}`);
        }

        if (checkOutDate <= checkInDate) {
            req.flash("error", "Check-out date must be after check-in date.");
            return res.redirect(`/bookings/new/${roomId}`);
        }

        const oneDayMs = 1000 * 60 * 60 * 24;
        const nights = Math.round((checkOutDate - checkInDate) / oneDayMs);
        const daysInAdvance = Math.round((checkInDate - todayDate) / oneDayMs);

        if (nights > MAX_STAY_NIGHTS) {
            req.flash("error", `Stays cannot exceed ${MAX_STAY_NIGHTS} nights per booking.`);
            return res.redirect(`/bookings/new/${roomId}`);
        }

        if (daysInAdvance > MAX_ADVANCE_BOOKING_DAYS) {
            req.flash("error", `Bookings can only be made up to ${MAX_ADVANCE_BOOKING_DAYS} days in advance.`);
            return res.redirect(`/bookings/new/${roomId}`);
        }

        const roomResult = await db.execute(
            `SELECT rooms.*,
                    properties.title AS property_title,
                    properties.location AS property_location,
                    properties.city AS property_city,
                    properties.state AS property_state,
                    properties.AVAILABILITY_STATUS,
                    properties.verification_status,
                    properties.HOST_ID,
                    properties.check_in_time,
                    properties.check_out_time,
                    properties.cancellation_policy
             FROM rooms
             JOIN properties ON rooms.property_id = properties.ID
             WHERE rooms.ID = ?
               AND rooms.deleted_at IS NULL
               AND properties.deleted_at IS NULL`,
            [roomId]
        );

        if (roomResult[0].length === 0) {
            req.flash("error", "Room not found.");
            return res.redirect("/listings");
        }

        const room = roomResult[0][0];

        if (room.verification_status !== "approved" || room.AVAILABILITY_STATUS !== "available" || room.TOTAL_ROOMS < 1) {
            req.flash("error", "This property is currently not available for booking.");
            return res.redirect(`/listings/${room.property_id}`);
        }

        if (room.HOST_ID === req.user.ID) {
            req.flash("error", "You cannot book your own property.");
            return res.redirect(`/listings/${room.property_id}`);
        }

        const timeParts = String(room.check_in_time || "13:00:00").split(":");
        const checkInDateTime = new Date(checkInDate.getTime());
        checkInDateTime.setHours(Number(timeParts[0]) || 13, Number(timeParts[1]) || 0, 0, 0);

        if (now >= checkInDateTime) {
            req.flash("error", "Check-in time for today has already passed. Please select a future date.");
            return res.redirect(`/bookings/new/${roomId}`);
        }

        const maxGuests = Number(room.CAPACITY) * roomsCount;
        if (guests > maxGuests) {
            req.flash("error", `Maximum ${maxGuests} guests are allowed for ${roomsCount} room(s).`);
            return res.redirect(`/bookings/new/${roomId}`);
        }

        // If user already has an active pending hold for this exact room & dates, resume it instead of blocking them
        const [existingHoldRows] = await db.execute(
            `SELECT ID FROM bookings
             WHERE USER_ID = ?
               AND ROOM_ID = ?
               AND CHECK_IN_DATE = ?
               AND CHECK_OUT_DATE = ?
               AND rooms_count = ?
               AND GUESTS = ?
               AND STATUS = 'pending'
               AND hold_expires_at > NOW()
             ORDER BY CREATED_AT DESC
             LIMIT 1`,
            [req.user.ID, roomId, checkIn, checkOut, roomsCount, guests]
        );
        if (existingHoldRows.length > 0) {
            return res.redirect(`/bookings/resume/${existingHoldRows[0].ID}`);
        }

        // Prevent one user from hoarding too many active upcoming bookings / holds
        const userActiveResult = await db.execute(
            `SELECT COUNT(*) AS activeCount
             FROM bookings
             WHERE USER_ID = ?
               AND ${ACTIVE_BOOKING_HOLD_SQL}
               AND CHECK_OUT_DATE >= ?`,
            [req.user.ID, formatLocalDate(todayDate)]
        );
        if (Number(userActiveResult[0][0].activeCount) >= MAX_ACTIVE_BOOKINGS) {
            req.flash("error", `You already have ${MAX_ACTIVE_BOOKINGS} active bookings. Please complete or cancel one first.`);
            return res.redirect("/guest/dashboard");
        }

        // Prevent accidental duplicate confirmed booking within 2 minutes
        const duplicateResult = await db.execute(
            `SELECT ID FROM bookings
             WHERE USER_ID = ?
               AND ROOM_ID = ?
               AND CHECK_IN_DATE = ?
               AND CHECK_OUT_DATE = ?
               AND STATUS = 'confirmed'
               AND CREATED_AT >= (NOW() - INTERVAL 2 MINUTE)
             LIMIT 1`,
            [req.user.ID, roomId, checkIn, checkOut]
        );
        if (duplicateResult[0].length > 0) {
            req.flash("error", "A matching booking was just confirmed. Please check your dashboard.");
            return res.redirect("/guest/dashboard");
        }

        // Check peak room occupancy across every single night in [checkIn, checkOut)
        const overlapResult = await db.execute(
            `SELECT CHECK_IN_DATE, CHECK_OUT_DATE, rooms_count
             FROM bookings
             WHERE ROOM_ID = ?
               AND ${ACTIVE_BOOKING_HOLD_SQL}
               AND CHECK_IN_DATE < ?
               AND CHECK_OUT_DATE > ?`,
            [roomId, checkOut, checkIn]
        );

        const peakOccupied = getPeakNightlyOccupancy(overlapResult[0], checkIn, nights);
        const availableRooms = Number(room.TOTAL_ROOMS) - peakOccupied;
        if (roomsCount > availableRooms) {
            const message =
                availableRooms <= 0
                    ? "Sorry, this room is sold out for one or more of the selected dates. Please try different dates."
                    : `Only ${availableRooms} room(s) available for the selected dates. Please select fewer rooms or try different dates.`;
            req.flash("error", message);
            return res.redirect(`/bookings/new/${roomId}`);
        }

        // Save temporary checkout summary in Redis (10 min TTL) and redirect to payment gateway page
        const totalAmount = Number((nights * Number(room.PRICE_PER_NIGHT) * roomsCount).toFixed(2));
        const checkoutToken = crypto.randomBytes(16).toString("hex");
        const orderId = `STY-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
        const checkoutKey = `checkout:${req.user.ID}:${checkoutToken}`;
        const locationLabel = [room.property_city || room.property_location, room.property_state]
            .filter(Boolean)
            .join(", ");

        const checkoutData = {
            token: checkoutToken,
            orderId,
            roomId,
            propertyId: room.property_id,
            propertyTitle: room.property_title,
            propertyLocation: locationLabel,
            roomType: room.ROOM_TYPE,
            pricePerNight: Number(room.PRICE_PER_NIGHT),
            checkIn,
            checkOut,
            checkInTime: room.check_in_time || "13:00:00",
            checkOutTime: room.check_out_time || "11:00:00",
            nights,
            roomsCount,
            guests,
            totalAmount,
            cancellationPolicy:
                room.cancellation_policy || "Flexible - Free cancellation up to 24 hours before check-in",
            bookingId: null,
            razorpayOrderId: null,
        };

        await redis.set(checkoutKey, JSON.stringify(checkoutData), "EX", CHECKOUT_TTL_SECONDS);

        return res.redirect(`/bookings/checkout/${checkoutToken}`);
    } catch (err) {
        return next(err);
    }
});

// 2B. GET /bookings/resume/:bookingId -> Rebuild checkout session for an active pending hold
bookingRouter.get("/resume/:bookingId", async (req, res, next) => {
    try {
        const bookingId = req.params.bookingId;
        if (!isValidUuid(bookingId)) {
            req.flash("error", "Invalid booking reference.");
            return res.redirect("/guest/dashboard");
        }

        // First reconcile in case payment actually captured in background
        await reconcilePendingOrders({ userId: req.user.ID, checkActiveUserOrders: true });

        const [rows] = await db.execute(
            `SELECT bookings.*,
                    TIMESTAMPDIFF(SECOND, NOW(), bookings.hold_expires_at) AS seconds_left,
                    rooms.ROOM_TYPE,
                    rooms.PRICE_PER_NIGHT,
                    properties.ID AS property_id,
                    properties.title AS property_title,
                    properties.location AS property_location,
                    properties.city AS property_city,
                    properties.state AS property_state,
                    properties.check_in_time,
                    properties.check_out_time,
                    payments.razorpay_order_id
             FROM bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             JOIN properties ON rooms.property_id = properties.ID
             LEFT JOIN payments ON payments.BOOKING_ID = bookings.ID
             WHERE bookings.ID = ? AND bookings.USER_ID = ?
             ORDER BY payments.CREATED_AT DESC
             LIMIT 1`,
            [bookingId, req.user.ID]
        );

        if (rows.length === 0) {
            req.flash("error", "Reservation not found.");
            return res.redirect("/guest/dashboard");
        }

        const row = rows[0];
        if (row.STATUS === "confirmed") {
            req.flash("success", `Your booking at "${row.property_title}" is already confirmed!`);
            return res.redirect("/guest/dashboard");
        }

        const secondsLeft = Number(row.seconds_left || 0);
        if (row.STATUS !== "pending" || secondsLeft <= 0) {
            req.flash("error", "Your 10-minute checkout hold has expired. Please select your dates again.");
            return res.redirect(`/bookings/new/${row.ROOM_ID}`);
        }

        const diffMs = new Date(`${row.CHECK_OUT_DATE}T00:00:00`) - new Date(`${row.CHECK_IN_DATE}T00:00:00`);
        const nights = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
        const checkoutToken = crypto.randomBytes(16).toString("hex");
        const orderId = `STY-${row.ID.slice(0, 8).toUpperCase()}`;
        const checkoutKey = `checkout:${req.user.ID}:${checkoutToken}`;
        const locationLabel = [row.property_city || row.property_location, row.property_state]
            .filter(Boolean)
            .join(", ");

        const checkoutData = {
            token: checkoutToken,
            orderId,
            roomId: row.ROOM_ID,
            propertyId: row.property_id,
            propertyTitle: row.property_title,
            propertyLocation: locationLabel,
            roomType: row.ROOM_TYPE,
            pricePerNight: Number(row.PRICE_PER_NIGHT),
            checkIn: row.CHECK_IN_DATE,
            checkOut: row.CHECK_OUT_DATE,
            checkInTime: row.check_in_time || "13:00:00",
            checkOutTime: row.check_out_time || "11:00:00",
            nights,
            roomsCount: Number(row.rooms_count || 1),
            guests: Number(row.GUESTS || 1),
            totalAmount: Number(row.TOTAL_AMOUNT),
            cancellationPolicy:
                row.cancellation_policy || "Flexible - Free cancellation up to 24 hours before check-in",
            bookingId: row.ID,
            razorpayOrderId: row.razorpay_order_id || null,
        };

        await redis.set(checkoutKey, JSON.stringify(checkoutData), "EX", secondsLeft);
        return res.redirect(`/bookings/checkout/${checkoutToken}`);
    } catch (err) {
        return next(err);
    }
});

// 3. GET /bookings/checkout/:token -> Render standalone Checkout page (Razorpay + Pay on Arrival)
bookingRouter.get("/checkout/:token", async (req, res, next) => {
    try {
        const checkoutKey = `checkout:${req.user.ID}:${req.params.token}`;
        const rawData = await redis.get(checkoutKey);

        if (!rawData) {
            req.flash("error", "Your checkout session is invalid or has expired. Please try again.");
            return res.redirect("/listings");
        }

        const pending = JSON.parse(rawData);
        let remainingSeconds = await redis.ttl(checkoutKey);

        if (pending.bookingId) {
            const [holdRows] = await db.execute(
                `SELECT STATUS,
                        TIMESTAMPDIFF(SECOND, NOW(), hold_expires_at) AS seconds_left
                 FROM bookings
                 WHERE ID = ? AND USER_ID = ?
                 LIMIT 1`,
                [pending.bookingId, req.user.ID]
            );
            if (holdRows.length > 0) {
                const hold = holdRows[0];
                if (hold.STATUS === "confirmed") {
                    await redis.del(checkoutKey);
                    req.flash("success", `Your booking at "${pending.propertyTitle}" is confirmed!`);
                    return res.redirect("/guest/dashboard");
                }
                if (hold.STATUS !== "pending" || Number(hold.seconds_left || 0) <= 0) {
                    await redis.del(checkoutKey);
                    req.flash("error", "Your checkout hold has expired. Please select your dates again.");
                    return res.redirect(`/bookings/new/${pending.roomId}`);
                }
                remainingSeconds = Number(hold.seconds_left);
            }
        }

        return res.render("bookings/checkout", {
            layout: false,
            title: "Secure Checkout",
            checkout: pending,
            remainingSeconds: remainingSeconds > 0 ? remainingSeconds : CHECKOUT_TTL_SECONDS,
            formattedTotal: formatInr(pending.totalAmount),
            formattedRate: Number(pending.pricePerNight).toLocaleString("en-IN"),
            checkInDisplay: formatDisplayDate(pending.checkIn),
            checkOutDisplay: formatDisplayDate(pending.checkOut),
            checkInTimeDisplay: formatTime12Hour(pending.checkInTime, "13:00:00"),
            checkOutTimeDisplay: formatTime12Hour(pending.checkOutTime, "11:00:00"),
            razorpayEnabled: isRazorpayConfigured(),
            razorpayKeyId: getRazorpayKeyId(),
        });
    } catch (err) {
        return next(err);
    }
});

// 4. POST /bookings/checkout/:token/cancel -> Release any active DB hold, clear Redis, return to booking page
bookingRouter.post("/checkout/:token/cancel", async (req, res, next) => {
    try {
        const checkoutKey = `checkout:${req.user.ID}:${req.params.token}`;
        const rawData = await redis.get(checkoutKey);

        if (!rawData) {
            return res.redirect("/listings");
        }

        const pending = JSON.parse(rawData);
        if (pending.bookingId) {
            const releaseRes = await releasePendingHold(pending.bookingId, req.user.ID);
            if (releaseRes.rescued) {
                await redis.del(checkoutKey);
                req.flash("success", "Your payment was captured and your booking is confirmed!");
                return res.redirect("/guest/dashboard");
            }
        }

        await redis.del(checkoutKey);
        return res.redirect(`/bookings/new/${pending.roomId}`);
    } catch (err) {
        return next(err);
    }
});

// 4B. POST /bookings/hold/:bookingId/release -> Guest releases an incomplete payment hold from dashboard
bookingRouter.post("/hold/:bookingId/release", async (req, res, next) => {
    try {
        const bookingId = req.params.bookingId;
        if (!isValidUuid(bookingId)) {
            req.flash("error", "Invalid booking hold.");
            return res.redirect("/guest/dashboard");
        }

        const releaseRes = await releasePendingHold(bookingId, req.user.ID);
        if (releaseRes.rescued) {
            req.flash("success", "Payment was already captured—your booking has been confirmed!");
        } else if (releaseRes.released) {
            req.flash("success", "Payment hold released. The room is now available for others.");
        } else {
            req.flash("error", "This payment hold has already expired or been completed.");
        }
        return res.redirect("/guest/dashboard");
    } catch (err) {
        return next(err);
    }
});

// 5. POST /bookings/checkout/:token/create-order -> Lock inventory (~5ms FOR UPDATE), create 10-min hold, create Razorpay order
bookingRouter.post("/checkout/:token/create-order", bookingRateLimiter, async (req, res, next) => {
    if (!isRazorpayConfigured()) {
        return res.status(503).json({
            ok: false,
            error: "Online payment gateway is currently unavailable. Please choose Pay on Arrival.",
        });
    }

    const checkoutKey = `checkout:${req.user.ID}:${req.params.token}`;
    let pending;
    try {
        const rawData = await redis.get(checkoutKey);
        if (!rawData) {
            return res.status(410).json({
                ok: false,
                error: "Your checkout session has expired. Please select your dates again.",
                redirectUrl: "/listings",
            });
        }
        pending = JSON.parse(rawData);
    } catch (err) {
        return next(err);
    }

    // Reuse existing active hold & Razorpay order if user dismissed modal and clicked Pay again
    if (pending.bookingId && pending.razorpayOrderId) {
        try {
            const [existingRows] = await db.execute(
                `SELECT bookings.ID,
                        bookings.STATUS,
                        bookings.TOTAL_AMOUNT,
                        TIMESTAMPDIFF(SECOND, NOW(), bookings.hold_expires_at) AS seconds_left,
                        payments.razorpay_order_id
                 FROM bookings
                 JOIN payments ON payments.BOOKING_ID = bookings.ID
                 WHERE bookings.ID = ? AND bookings.USER_ID = ?
                 ORDER BY payments.CREATED_AT DESC
                 LIMIT 1`,
                [pending.bookingId, req.user.ID]
            );
            if (existingRows.length > 0) {
                const existing = existingRows[0];
                if (existing.STATUS === "confirmed") {
                    await redis.del(checkoutKey);
                    return res.json({
                        ok: true,
                        alreadyConfirmed: true,
                        redirectUrl: "/guest/dashboard",
                    });
                }
                if (existing.STATUS === "pending" && Number(existing.seconds_left || 0) > 5 && existing.razorpay_order_id) {
                    return res.json({
                        ok: true,
                        keyId: getRazorpayKeyId(),
                        orderId: existing.razorpay_order_id,
                        amount: Math.round(Number(existing.TOTAL_AMOUNT) * 100),
                        currency: "INR",
                        bookingId: existing.ID,
                        stayoraOrderRef: pending.orderId,
                        remainingSeconds: Number(existing.seconds_left),
                        prefill: {
                            name: req.user.NAME || "",
                            email: req.user.EMAIL || "",
                            contact: req.user.phone || "",
                        },
                    });
                }
            }
        } catch (reuseErr) {
            console.warn("Existing hold check error:", reuseErr.message);
        }
    }

    const { roomId, checkIn, checkOut, roomsCount, guests, nights } = pending;
    const now = new Date();
    const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const checkInDate = new Date(`${checkIn}T00:00:00`);

    let connection;
    let bookingId = null;
    let paymentRowId = null;
    let totalAmount = 0;
    let propertyId = pending.propertyId;

    // Step 1: Acquire ~5ms MySQL row lock, validate availability, insert 10-min pending hold, commit!
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [roomRows] = await connection.execute(
            `SELECT rooms.*,
                    properties.title AS property_title,
                    properties.AVAILABILITY_STATUS,
                    properties.verification_status,
                    properties.HOST_ID,
                    properties.check_in_time,
                    properties.cancellation_policy
             FROM rooms
             JOIN properties ON rooms.property_id = properties.ID
             WHERE rooms.ID = ?
               AND rooms.deleted_at IS NULL
               AND properties.deleted_at IS NULL
             FOR UPDATE`,
            [roomId]
        );

        if (roomRows.length === 0) {
            await connection.rollback();
            await redis.del(checkoutKey);
            return res.status(404).json({ ok: false, error: "Room not found.", redirectUrl: "/listings" });
        }

        const room = roomRows[0];
        propertyId = room.property_id;

        if (room.verification_status !== "approved" || room.AVAILABILITY_STATUS !== "available" || room.TOTAL_ROOMS < 1) {
            await connection.rollback();
            await redis.del(checkoutKey);
            return res.status(409).json({
                ok: false,
                error: "This property is currently not available for booking.",
                redirectUrl: `/listings/${room.property_id}`,
            });
        }

        if (room.HOST_ID === req.user.ID) {
            await connection.rollback();
            await redis.del(checkoutKey);
            return res.status(403).json({
                ok: false,
                error: "You cannot book your own property.",
                redirectUrl: `/listings/${room.property_id}`,
            });
        }

        const timeParts = String(room.check_in_time || "13:00:00").split(":");
        const checkInDateTime = new Date(checkInDate.getTime());
        checkInDateTime.setHours(Number(timeParts[0]) || 13, Number(timeParts[1]) || 0, 0, 0);

        if (now >= checkInDateTime) {
            await connection.rollback();
            await redis.del(checkoutKey);
            return res.status(400).json({
                ok: false,
                error: "Check-in time for today has already passed. Please select a future date.",
                redirectUrl: `/bookings/new/${roomId}`,
            });
        }

        const maxGuests = Number(room.CAPACITY) * roomsCount;
        if (guests > maxGuests) {
            await connection.rollback();
            await redis.del(checkoutKey);
            return res.status(400).json({
                ok: false,
                error: `Maximum ${maxGuests} guests are allowed for ${roomsCount} room(s).`,
                redirectUrl: `/bookings/new/${roomId}`,
            });
        }

        const [activeCountRows] = await connection.execute(
            `SELECT COUNT(*) AS activeCount
             FROM bookings
             WHERE USER_ID = ?
               AND ${ACTIVE_BOOKING_HOLD_SQL}
               AND CHECK_OUT_DATE >= ?`,
            [req.user.ID, formatLocalDate(todayDate)]
        );
        if (Number(activeCountRows[0].activeCount) >= MAX_ACTIVE_BOOKINGS) {
            await connection.rollback();
            await redis.del(checkoutKey);
            return res.status(409).json({
                ok: false,
                error: `You already have ${MAX_ACTIVE_BOOKINGS} active bookings. Please complete or cancel one first.`,
                redirectUrl: "/guest/dashboard",
            });
        }

        const [overlapRows] = await connection.execute(
            `SELECT CHECK_IN_DATE, CHECK_OUT_DATE, rooms_count
             FROM bookings
             WHERE ROOM_ID = ?
               AND ${ACTIVE_BOOKING_HOLD_SQL}
               AND CHECK_IN_DATE < ?
               AND CHECK_OUT_DATE > ?`,
            [roomId, checkOut, checkIn]
        );

        const peakOccupied = getPeakNightlyOccupancy(overlapRows, checkIn, nights);
        const availableRooms = Number(room.TOTAL_ROOMS) - peakOccupied;
        if (roomsCount > availableRooms) {
            await connection.rollback();
            await redis.del(checkoutKey);
            const message =
                availableRooms <= 0
                    ? "Sorry, this room was just reserved by another guest for your dates. Please try different dates."
                    : `Only ${availableRooms} room(s) left for your selected dates. Please select fewer rooms.`;
            return res.status(409).json({
                ok: false,
                soldOut: true,
                error: message,
                redirectUrl: `/bookings/new/${roomId}`,
            });
        }

        totalAmount = Number((nights * Number(room.PRICE_PER_NIGHT) * roomsCount).toFixed(2));
        bookingId = uuidv4();
        paymentRowId = uuidv4();
        const policySnapshot =
            room.cancellation_policy || "Flexible - Free cancellation up to 24 hours before check-in";

        await connection.execute(
            `INSERT INTO bookings (ID, USER_ID, ROOM_ID, CHECK_IN_DATE, CHECK_OUT_DATE, GUESTS, rooms_count, TOTAL_AMOUNT, STATUS, hold_expires_at, cancellation_policy)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', DATE_ADD(NOW(), INTERVAL ? SECOND), ?)`,
            [bookingId, req.user.ID, roomId, checkIn, checkOut, guests, roomsCount, totalAmount, CHECKOUT_TTL_SECONDS, policySnapshot]
        );

        await connection.execute(
            `INSERT INTO payments (ID, BOOKING_ID, AMOUNT, PAYMENT_METHOD, PAYMENT_STATUS, TRANSACTION_ID, razorpay_order_id)
             VALUES (?, ?, ?, 'card', 'pending', NULL, NULL)`,
            [paymentRowId, bookingId, totalAmount]
        );

        await connection.commit();
    } catch (err) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rbErr) {
                console.error("Create-order rollback error:", rbErr);
            }
        }
        return next(err);
    } finally {
        if (connection) connection.release();
    }

    // Step 2: Call Razorpay Orders API outside the DB lock
    const razorpay = getRazorpayClient();
    let rzpOrder;
    try {
        rzpOrder = await razorpay.orders.create({
            amount: Math.round(totalAmount * 100),
            currency: "INR",
            receipt: bookingId,
            notes: {
                bookingId,
                userId: req.user.ID,
                propertyId,
            },
        });
    } catch (rzpErr) {
        console.error("Razorpay orders.create failed:", rzpErr);
        // Clean up the pending hold immediately since modal never opened
        await db.execute(
            `UPDATE bookings SET STATUS = 'expired', hold_expires_at = NULL WHERE ID = ? AND STATUS = 'pending'`,
            [bookingId]
        );
        await db.execute(
            `UPDATE payments SET PAYMENT_STATUS = 'failed' WHERE ID = ? AND PAYMENT_STATUS = 'pending'`,
            [paymentRowId]
        );
        return res.status(502).json({
            ok: false,
            error: "Could not initialize Razorpay checkout right now. Please try again or use Pay on Arrival.",
        });
    }

    // Step 3: Persist razorpay_order_id in MySQL and Redis
    try {
        await db.execute(
            `UPDATE payments SET razorpay_order_id = ? WHERE ID = ?`,
            [rzpOrder.id, paymentRowId]
        );

        pending.bookingId = bookingId;
        pending.razorpayOrderId = rzpOrder.id;
        pending.totalAmount = totalAmount;
        await redis.set(checkoutKey, JSON.stringify(pending), "EX", CHECKOUT_TTL_SECONDS);
    } catch (saveErr) {
        console.error("Failed to save razorpay_order_id:", saveErr);
        return res.status(500).json({
            ok: false,
            error: "Unable to prepare payment session. Please refresh and try again.",
        });
    }

    // Step 4: Return public Key ID + locked Order ID to open Razorpay overlay
    return res.json({
        ok: true,
        keyId: getRazorpayKeyId(),
        orderId: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
        bookingId,
        stayoraOrderRef: pending.orderId,
        remainingSeconds: CHECKOUT_TTL_SECONDS,
        prefill: {
            name: req.user.NAME || "",
            email: req.user.EMAIL || "",
            contact: req.user.phone || "",
        },
    });
});

// 6. POST /bookings/payment/verify -> Verify HMAC-SHA256 signature & confirm booking atomically
bookingRouter.post("/payment/verify", async (req, res, next) => {
    try {
        const {
            razorpay_order_id: razorpayOrderId,
            razorpay_payment_id: razorpayPaymentId,
            razorpay_signature: razorpaySignature,
            checkoutToken,
        } = req.body || {};

        if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
            return res.status(400).json({
                ok: false,
                error: "Incomplete payment verification payload.",
            });
        }

        const isValid = verifyRazorpayPaymentSignature(
            String(razorpayOrderId),
            String(razorpayPaymentId),
            String(razorpaySignature)
        );

        if (!isValid) {
            console.warn(`Invalid Razorpay signature for order=${razorpayOrderId} user=${req.user.ID}`);
            return res.status(400).json({
                ok: false,
                error: "Payment signature verification failed. Please contact support if your account was debited.",
            });
        }

        // Cap payment-method lookup so a slow Razorpay API call never stalls redirect after capture; webhook/sync reconciles if timed out
        const paymentMethod = await Promise.race([
            fetchRazorpayPaymentMethod(String(razorpayPaymentId)),
            new Promise((resolve) => setTimeout(() => resolve(null), 450)),
        ]);

        const result = await confirmRazorpayPayment({
            razorpayOrderId: String(razorpayOrderId),
            razorpayPaymentId: String(razorpayPaymentId),
            razorpaySignature: String(razorpaySignature),
            paymentMethod,
            expectedUserId: req.user.ID,
        });

        if (checkoutToken && typeof checkoutToken === "string") {
            await redis.del(`checkout:${req.user.ID}:${checkoutToken}`);
        }

        if (!result.ok) {
            if (result.refunded) {
                req.flash("error", result.reason);
            }
            return res.status(result.status === "forbidden" ? 403 : 409).json({
                ok: false,
                refunded: Boolean(result.refunded),
                error: result.reason || "Could not confirm reservation.",
                redirectUrl: result.refunded ? "/guest/dashboard" : undefined,
            });
        }

        if (result.booking) {
            const diffMs =
                new Date(`${result.booking.CHECK_OUT_DATE}T00:00:00`) -
                new Date(`${result.booking.CHECK_IN_DATE}T00:00:00`);
            const nights = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
            req.session.bookingConfirmed = buildConfirmedSessionSummary(
                result.booking,
                result.booking.property_title,
                result.booking.ROOM_TYPE,
                nights,
                req.user.EMAIL,
                paymentMethod || "razorpay"
            );
        }

        return res.json({
            ok: true,
            status: result.status,
            redirectUrl: "/guest/dashboard",
        });
    } catch (err) {
        return next(err);
    }
});

// 7. POST /bookings/checkout/:token/confirm -> Pay on Arrival confirmation (reuses active hold if one exists)
bookingRouter.post("/checkout/:token/confirm", bookingRateLimiter, async (req, res, next) => {
    const checkoutKey = `checkout:${req.user.ID}:${req.params.token}`;
    let pending;

    try {
        const rawData = await redis.get(checkoutKey);
        if (!rawData) {
            req.flash("error", "Your checkout session is invalid or has expired. Please book again.");
            return res.redirect("/listings");
        }
        pending = JSON.parse(rawData);
    } catch (err) {
        return next(err);
    }

    if (req.body.paymentMethod !== "cash") {
        req.flash("error", "Please complete online payment via the Razorpay button or select Pay on Arrival.");
        return res.redirect(`/bookings/checkout/${pending.token}`);
    }

    if (req.body.agreeTerms !== "on") {
        req.flash("error", "Please confirm the pay-on-arrival agreement before completing your booking.");
        return res.redirect(`/bookings/checkout/${pending.token}`);
    }

    const { roomId, checkIn, checkOut, roomsCount, guests, nights, orderId } = pending;
    const now = new Date();
    const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const checkInDate = new Date(`${checkIn}T00:00:00`);

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [roomRows] = await connection.execute(
            `SELECT rooms.*,
                    properties.title AS property_title,
                    properties.PROPERTY_TYPE AS property_type,
                    properties.AVAILABILITY_STATUS,
                    properties.verification_status,
                    properties.HOST_ID,
                    properties.check_in_time,
                    properties.check_out_time,
                    properties.cancellation_policy
             FROM rooms
             JOIN properties ON rooms.property_id = properties.ID
             WHERE rooms.ID = ?
               AND rooms.deleted_at IS NULL
               AND properties.deleted_at IS NULL
             FOR UPDATE`,
            [roomId]
        );

        if (roomRows.length === 0) {
            await connection.rollback();
            await redis.del(checkoutKey);
            req.flash("error", "Room not found.");
            return res.redirect("/listings");
        }

        const room = roomRows[0];

        if (room.verification_status !== "approved" || room.AVAILABILITY_STATUS !== "available" || room.TOTAL_ROOMS < 1) {
            await connection.rollback();
            await redis.del(checkoutKey);
            req.flash("error", "This property is currently not available for booking.");
            return res.redirect(`/listings/${room.property_id}`);
        }

        if (room.HOST_ID === req.user.ID) {
            await connection.rollback();
            await redis.del(checkoutKey);
            req.flash("error", "You cannot book your own property.");
            return res.redirect(`/listings/${room.property_id}`);
        }

        const timeParts = String(room.check_in_time || "13:00:00").split(":");
        const checkInDateTime = new Date(checkInDate.getTime());
        checkInDateTime.setHours(Number(timeParts[0]) || 13, Number(timeParts[1]) || 0, 0, 0);

        if (now >= checkInDateTime) {
            await connection.rollback();
            await redis.del(checkoutKey);
            req.flash("error", "Check-in time for today has already passed. Please select a future date.");
            return res.redirect(`/bookings/new/${roomId}`);
        }

        const maxGuests = Number(room.CAPACITY) * roomsCount;
        if (guests > maxGuests) {
            await connection.rollback();
            await redis.del(checkoutKey);
            req.flash("error", `Maximum ${maxGuests} guests are allowed for ${roomsCount} room(s).`);
            return res.redirect(`/bookings/new/${roomId}`);
        }

        // Check if this checkout session already created a pending hold for this user (e.g., opened Razorpay then switched to POA)
        let reusableBookingId = null;
        if (pending.bookingId) {
            const [holdRows] = await connection.execute(
                `SELECT ID, STATUS FROM bookings WHERE ID = ? AND USER_ID = ? FOR UPDATE`,
                [pending.bookingId, req.user.ID]
            );
            if (holdRows.length > 0) {
                if (holdRows[0].STATUS === "confirmed") {
                    await connection.commit();
                    await redis.del(checkoutKey);
                    req.flash("success", "Your online payment was already confirmed!");
                    return res.redirect("/guest/dashboard");
                }
                if (holdRows[0].STATUS === "pending") {
                    reusableBookingId = holdRows[0].ID;
                }
            }
        }

        const [userActiveRows] = await connection.execute(
            `SELECT COUNT(*) AS activeCount
             FROM bookings
             WHERE USER_ID = ?
               AND ID != COALESCE(?, '')
               AND ${ACTIVE_BOOKING_HOLD_SQL}
               AND CHECK_OUT_DATE >= ?`,
            [req.user.ID, reusableBookingId, formatLocalDate(todayDate)]
        );
        if (Number(userActiveRows[0].activeCount) >= MAX_ACTIVE_BOOKINGS) {
            await connection.rollback();
            await redis.del(checkoutKey);
            req.flash("error", `You already have ${MAX_ACTIVE_BOOKINGS} active bookings. Please complete or cancel one first.`);
            return res.redirect("/guest/dashboard");
        }

        const [duplicateRows] = await connection.execute(
            `SELECT ID FROM bookings
             WHERE USER_ID = ?
               AND ROOM_ID = ?
               AND CHECK_IN_DATE = ?
               AND CHECK_OUT_DATE = ?
               AND STATUS = 'confirmed'
               AND CREATED_AT >= (NOW() - INTERVAL 2 MINUTE)
             LIMIT 1`,
            [req.user.ID, roomId, checkIn, checkOut]
        );
        if (duplicateRows.length > 0) {
            await connection.rollback();
            await redis.del(checkoutKey);
            req.flash("error", "A matching booking was just confirmed. Please check your dashboard.");
            return res.redirect("/guest/dashboard");
        }

        const [overlapRows] = await connection.execute(
            `SELECT CHECK_IN_DATE, CHECK_OUT_DATE, rooms_count
             FROM bookings
             WHERE ROOM_ID = ?
               AND ID != COALESCE(?, '')
               AND ${ACTIVE_BOOKING_HOLD_SQL}
               AND CHECK_IN_DATE < ?
               AND CHECK_OUT_DATE > ?`,
            [roomId, reusableBookingId, checkOut, checkIn]
        );

        const peakOccupied = getPeakNightlyOccupancy(overlapRows, checkIn, nights);
        const availableRooms = Number(room.TOTAL_ROOMS) - peakOccupied;
        if (roomsCount > availableRooms) {
            await connection.rollback();
            await redis.del(checkoutKey);
            const message =
                availableRooms <= 0
                    ? "Sorry, this room was just booked by another guest for your dates. Please try different dates."
                    : `Only ${availableRooms} room(s) left for your selected dates. Please select fewer rooms or try different dates.`;
            req.flash("error", message);
            return res.redirect(`/bookings/new/${roomId}`);
        }

        const totalAmount = Number((nights * Number(room.PRICE_PER_NIGHT) * roomsCount).toFixed(2));
        const policySnapshot =
            room.cancellation_policy || "Flexible - Free cancellation up to 24 hours before check-in";

        let bookingId;
        if (reusableBookingId) {
            bookingId = reusableBookingId;
            await connection.execute(
                `UPDATE bookings
                 SET STATUS = 'confirmed',
                     hold_expires_at = NULL,
                     TOTAL_AMOUNT = ?,
                     cancellation_policy = ?
                 WHERE ID = ?`,
                [totalAmount, policySnapshot, bookingId]
            );
            await connection.execute(
                `UPDATE payments
                 SET AMOUNT = ?,
                     PAYMENT_METHOD = 'cash',
                     PAYMENT_STATUS = 'pending',
                     TRANSACTION_ID = ?,
                     razorpay_order_id = NULL
                 WHERE BOOKING_ID = ?`,
                [totalAmount, orderId, bookingId]
            );
        } else {
            bookingId = uuidv4();
            const paymentId = uuidv4();
            await connection.execute(
                `INSERT INTO bookings (ID, USER_ID, ROOM_ID, CHECK_IN_DATE, CHECK_OUT_DATE, GUESTS, rooms_count, TOTAL_AMOUNT, STATUS, hold_expires_at, cancellation_policy)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', NULL, ?)`,
                [bookingId, req.user.ID, roomId, checkIn, checkOut, guests, roomsCount, totalAmount, policySnapshot]
            );
            await connection.execute(
                `INSERT INTO payments (ID, BOOKING_ID, AMOUNT, PAYMENT_METHOD, PAYMENT_STATUS, TRANSACTION_ID)
                 VALUES (?, ?, ?, 'cash', 'pending', ?)`,
                [paymentId, bookingId, totalAmount, orderId]
            );
        }

        await connection.commit();
        await redis.del(checkoutKey);

        dispatchBookingConfirmationEmail(bookingId);

        req.session.bookingConfirmed = {
            bookingRef: bookingId.slice(0, 8).toUpperCase(),
            hotelName: room.property_title,
            roomType: room.ROOM_TYPE,
            roomsCount,
            nights,
            guests,
            checkIn: formatDisplayDate(checkIn),
            checkOut: formatDisplayDate(checkOut),
            totalAmount: totalAmount.toLocaleString("en-IN"),
            email: req.user.EMAIL,
            paymentMethod: "cash",
        };
        return res.redirect("/guest/dashboard");
    } catch (err) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rbErr) {
                console.error("Booking rollback error:", rbErr);
            }
        }
        return next(err);
    } finally {
        if (connection) connection.release();
    }
});

// Error-handling middleware for booking routes
bookingRouter.use((err, req, res, next) => {
    console.error("Booking route error:", err);
    if (expectsJson(req)) {
        return res.status(500).json({
            ok: false,
            error: "Something went wrong with your booking. Please try again.",
        });
    }
    req.flash("error", "Something went wrong with your booking. Please try again.");
    return res.redirect("/listings");
});

export default bookingRouter;
