import express from "express";
import { v4 as uuidv4 } from "uuid";
import db from "../config/db.js";
import redis from "../config/redis.js";
import { isRazorpayConfigured } from "../config/razorpay.js";
import { isLoggedIn, isGuest, isValidUuid } from "../middlewares/auth.js";
import { sendBookingCancellation } from "../utils/mailer.js";
import { reviewSchema } from "../utils/validator.js";
import { atomicIncrWithExpiry, invalidatePropertyCache } from "../utils/redisHelpers.js";
import {
    calculateCancellationDetails,
    formatDisplayDate,
} from "../utils/cancellationPolicy.js";
import {
    issueRazorpayRefund,
    reconcilePendingOrders,
} from "../utils/razorpayService.js";

const guestRouter = express.Router();

// Protect all /guest/* routes: only guests and hosts can view/manage personal trips (admins blocked)
guestRouter.use(isLoggedIn, isGuest);

function formatLocalSqlTimestamp(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    const hh = String(dateObj.getHours()).padStart(2, "0");
    const mm = String(dateObj.getMinutes()).padStart(2, "0");
    const ss = String(dateObj.getSeconds()).padStart(2, "0");
    return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

// 1. GET /guest/dashboard -> Show logged-in user's personal bookings with KPIs, tabs, and pagination
guestRouter.get("/dashboard", async (req, res, next) => {
    try {
        const userId = req.user.ID;

        // Reconcile pending holds only on normal dashboard loads; skip blocking right after fresh booking confirmation
        if (!req.session.bookingConfirmed) {
            await reconcilePendingOrders({ userId, checkActiveUserOrders: true });
        }

        // Step 1: Auto-sync completed stays using consistent Node local timestamp (avoids DB/Node timezone drift)
        const nowTimestamp = formatLocalSqlTimestamp(new Date());
        await db.execute(
            `UPDATE bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             JOIN properties ON rooms.property_id = properties.ID
             SET bookings.STATUS = 'completed'
             WHERE bookings.USER_ID = ?
               AND bookings.STATUS = 'confirmed'
               AND TIMESTAMP(bookings.CHECK_OUT_DATE, COALESCE(properties.check_out_time, '11:00:00')) <= ?`,
            [userId, nowTimestamp]
        );

        // Fetch any active unpaid checkout holds so the guest can resume or release them
        const [rawPendingHolds] = await db.execute(
            `SELECT bookings.ID,
                    bookings.ROOM_ID,
                    bookings.CHECK_IN_DATE,
                    bookings.CHECK_OUT_DATE,
                    bookings.GUESTS,
                    bookings.rooms_count,
                    bookings.TOTAL_AMOUNT,
                    TIMESTAMPDIFF(SECOND, NOW(), bookings.hold_expires_at) AS seconds_left,
                    rooms.ROOM_TYPE,
                    properties.title AS property_title,
                    properties.city AS property_city,
                    properties.state AS property_state
             FROM bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             JOIN properties ON rooms.property_id = properties.ID
             WHERE bookings.USER_ID = ?
               AND bookings.STATUS = 'pending'
               AND bookings.hold_expires_at > NOW()
             ORDER BY bookings.CREATED_AT DESC`,
            [userId]
        );
        const pendingHolds = rawPendingHolds.map((h) => ({
            ...h,
            checkInDisplay: formatDisplayDate(h.CHECK_IN_DATE),
            checkOutDisplay: formatDisplayDate(h.CHECK_OUT_DATE),
            minutesLeft: Math.max(1, Math.ceil(Number(h.seconds_left || 0) / 60)),
        }));

        // Step 2: Read optional tab filter (?status=all | upcoming | completed | cancelled)
        let status = typeof req.query.status === "string" ? req.query.status : "all";
        if (status !== "upcoming" && status !== "completed" && status !== "cancelled") {
            status = "all";
        }

        // Step 3: Read page number safely (10 bookings per page)
        let page = parseInt(typeof req.query.page === "string" ? req.query.page : "1", 10);
        if (!Number.isInteger(page) || page < 1) {
            page = 1;
        }
        const limit = 10;

        // Step 4: Fetch KPI summary counts in parallel (confirmed/completed/cancelled only; unpaid holds & expired excluded)
        const [
            [upcomingCountRows],
            [completedCountRows],
            [cancelledCountRows],
        ] = await Promise.all([
            db.execute(`SELECT COUNT(*) AS total FROM bookings WHERE USER_ID = ? AND STATUS = 'confirmed'`, [userId]),
            db.execute(`SELECT COUNT(*) AS total FROM bookings WHERE USER_ID = ? AND STATUS = 'completed'`, [userId]),
            db.execute(`SELECT COUNT(*) AS total FROM bookings WHERE USER_ID = ? AND STATUS = 'cancelled'`, [userId]),
        ]);

        const stats = {
            upcoming: Number(upcomingCountRows[0].total),
            completed: Number(completedCountRows[0].total),
            cancelled: Number(cancelledCountRows[0].total),
        };
        stats.all = stats.upcoming + stats.completed + stats.cancelled;

        let activeTotal = stats.all;
        if (status === "upcoming") activeTotal = stats.upcoming;
        else if (status === "completed") activeTotal = stats.completed;
        else if (status === "cancelled") activeTotal = stats.cancelled;

        const totalPages = Math.max(1, Math.ceil(activeTotal / limit));
        if (page > totalPages) {
            page = totalPages;
        }
        const offset = (page - 1) * limit;

        let statusCondition = "AND bookings.STATUS IN ('confirmed', 'completed', 'cancelled')";
        if (status === "upcoming") {
            statusCondition = "AND bookings.STATUS = 'confirmed'";
        } else if (status === "completed") {
            statusCondition = "AND bookings.STATUS = 'completed'";
        } else if (status === "cancelled") {
            statusCondition = "AND bookings.STATUS = 'cancelled'";
        }

        // Use snapshotted bookings.cancellation_policy (fallback to properties.cancellation_policy for legacy rows)
        const [rawBookings] = await db.execute(
            `SELECT bookings.ID,
                    bookings.ROOM_ID,
                    bookings.CHECK_IN_DATE,
                    bookings.CHECK_OUT_DATE,
                    bookings.GUESTS,
                    bookings.rooms_count,
                    bookings.TOTAL_AMOUNT,
                    bookings.STATUS,
                    bookings.CREATED_AT,
                    COALESCE(bookings.cancellation_policy, properties.cancellation_policy) AS cancellation_policy,
                    rooms.ROOM_TYPE,
                    rooms.PRICE_PER_NIGHT,
                    properties.ID AS property_id,
                    properties.title AS property_title,
                    properties.image AS property_image,
                    properties.location AS property_location,
                    properties.city AS property_city,
                    properties.state AS property_state,
                    properties.pincode AS property_pincode,
                    properties.latitude AS property_latitude,
                    properties.longitude AS property_longitude,
                    properties.check_in_time,
                    properties.check_out_time,
                    users.NAME AS host_name,
                    users.EMAIL AS host_email,
                    review.ID AS review_id,
                    review.RATING AS review_rating,
                    latest_payment.PAYMENT_METHOD AS payment_method,
                    latest_payment.PAYMENT_STATUS AS payment_status,
                    latest_payment.TRANSACTION_ID AS transaction_id,
                    latest_payment.refund_id AS refund_id,
                    latest_payment.refund_amount AS refund_amount
             FROM bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             JOIN properties ON rooms.property_id = properties.ID
             JOIN users ON properties.HOST_ID = users.ID
             LEFT JOIN review ON bookings.ID = review.BOOKING_ID
             LEFT JOIN payments latest_payment ON latest_payment.ID = (
                 SELECT p2.ID
                 FROM payments p2
                 WHERE p2.BOOKING_ID = bookings.ID
                 ORDER BY p2.CREATED_AT DESC
                 LIMIT 1
             )
             WHERE bookings.USER_ID = ?
               ${statusCondition}
             ORDER BY bookings.CREATED_AT DESC
             LIMIT ? OFFSET ?`,
            [userId, String(limit), String(offset)]
        );

        const bookings = rawBookings.map((item) => {
            const diffMs = new Date(`${item.CHECK_OUT_DATE}T00:00:00`) - new Date(`${item.CHECK_IN_DATE}T00:00:00`);
            const nights = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
            const cancellation = calculateCancellationDetails(item);
            const hasCoords =
                item.property_latitude !== null &&
                item.property_latitude !== undefined &&
                item.property_longitude !== null &&
                item.property_longitude !== undefined &&
                Number.isFinite(Number(item.property_latitude)) &&
                Number.isFinite(Number(item.property_longitude));
            const mapsQuery = hasCoords
                ? `${Number(item.property_latitude)},${Number(item.property_longitude)}`
                : [item.property_title, item.property_location, item.property_city, item.property_state]
                      .filter(Boolean)
                      .join(", ");
            const directionsUrl = mapsQuery
                ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`
                : "";

            return {
                ...item,
                nights,
                checkInDisplay: formatDisplayDate(item.CHECK_IN_DATE),
                checkOutDisplay: formatDisplayDate(item.CHECK_OUT_DATE),
                cancellation,
                directionsUrl,
            };
        });

        const bookingConfirmed = req.session.bookingConfirmed || null;
        if (req.session.bookingConfirmed) {
            delete req.session.bookingConfirmed;
        }

        return res.render("guest/dashboard", {
            title: "My Bookings",
            stats,
            status,
            bookings,
            pendingHolds,
            currentPage: page,
            totalPages,
            bookingConfirmed,
        });
    } catch (err) {
        return next(err);
    }
});

// 2. PATCH /guest/bookings/:bookingId/cancel -> Atomically cancel booking & auto-refund Razorpay payments
guestRouter.patch("/bookings/:bookingId/cancel", async (req, res, next) => {
    const bookingId = req.params.bookingId;
    if (!isValidUuid(bookingId)) {
        req.flash("error", "Invalid booking reference.");
        return res.redirect("/guest/dashboard");
    }

    const userId = req.user.ID;
    const cancelLockKey = `cancel:lock:${bookingId}`;
    let lockAcquired = false;
    let connection;

    try {
        // Prevent duplicate concurrent cancel requests from triggering two Razorpay refunds
        const lockSet = await redis.set(cancelLockKey, "1", "EX", 30, "NX");
        if (!lockSet) {
            req.flash("error", "Cancellation is already in progress. Please wait a moment.");
            return res.redirect("/guest/dashboard");
        }
        lockAcquired = true;

        connection = await db.getConnection();
        await connection.beginTransaction();

        // Step 1: Lock booking & check eligibility + payment state
        const [rows] = await connection.execute(
            `SELECT bookings.ID,
                    bookings.USER_ID,
                    bookings.CHECK_IN_DATE,
                    bookings.CHECK_OUT_DATE,
                    bookings.GUESTS,
                    bookings.rooms_count,
                    bookings.TOTAL_AMOUNT,
                    bookings.STATUS,
                    rooms.ROOM_TYPE,
                    properties.title AS property_title,
                    properties.check_in_time,
                    properties.check_out_time,
                    COALESCE(bookings.cancellation_policy, properties.cancellation_policy) AS cancellation_policy
             FROM bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             JOIN properties ON rooms.property_id = properties.ID
             WHERE bookings.ID = ? AND bookings.USER_ID = ?
             FOR UPDATE`,
            [bookingId, userId]
        );

        if (rows.length === 0) {
            await connection.rollback();
            req.flash("error", "Booking not found or you do not have permission to cancel it.");
            return res.redirect("/guest/dashboard");
        }

        const booking = rows[0];
        const cancellation = calculateCancellationDetails(booking);

        if (!cancellation.canCancel) {
            await connection.rollback();
            req.flash("error", cancellation.refundNote);
            return res.redirect("/guest/dashboard");
        }

        const [paymentRows] = await connection.execute(
            `SELECT ID, PAYMENT_METHOD, PAYMENT_STATUS, TRANSACTION_ID, razorpay_order_id
             FROM payments
             WHERE BOOKING_ID = ?
             ORDER BY CREATED_AT DESC
             LIMIT 1
             FOR UPDATE`,
            [bookingId]
        );
        const payment = paymentRows[0] || null;

        const isOnlineCaptured = Boolean(
            payment &&
                payment.PAYMENT_STATUS === "success" &&
                payment.PAYMENT_METHOD !== "cash" &&
                String(payment.TRANSACTION_ID || "").startsWith("pay_")
        );

        let refundResult = null;

        if (isOnlineCaptured && cancellation.refundAmount > 0) {
            if (!isRazorpayConfigured()) {
                await connection.rollback();
                req.flash("error", "Online refund service is temporarily unavailable. Please try again shortly.");
                return res.redirect("/guest/dashboard");
            }

            // Release DB lock BEFORE calling Razorpay Refund API
            await connection.commit();
            connection.release();
            connection = null;

            try {
                refundResult = await issueRazorpayRefund({
                    paymentId: payment.TRANSACTION_ID,
                    bookingId: booking.ID,
                    orderId: payment.razorpay_order_id || "",
                    amountInr: cancellation.refundAmount,
                    reason: "guest_cancellation",
                });
            } catch (rzpRefundErr) {
                console.error("Razorpay cancellation refund failed:", rzpRefundErr);
                req.flash("error", "Unable to initiate Razorpay refund right now. Your booking was not cancelled—please try again.");
                return res.redirect("/guest/dashboard");
            }

            // Re-acquire short lock to finalize booking cancellation + refund record
            connection = await db.getConnection();
            await connection.beginTransaction();

            const [updateResult] = await connection.execute(
                `UPDATE bookings
                 SET STATUS = 'cancelled'
                 WHERE ID = ? AND USER_ID = ? AND STATUS IN ('pending', 'confirmed')`,
                [bookingId, userId]
            );

            if (updateResult.affectedRows === 0) {
                await connection.rollback();
                req.flash("error", "This booking has already been cancelled or completed.");
                return res.redirect("/guest/dashboard");
            }

            await connection.execute(
                `UPDATE payments
                 SET PAYMENT_STATUS = 'refunded',
                     refund_id = ?,
                     refund_amount = ?,
                     refunded_at = NOW()
                 WHERE ID = ?`,
                [refundResult.refundId, refundResult.amountInr, payment.ID]
            );

            await connection.commit();
        } else {
            const [updateResult] = await connection.execute(
                `UPDATE bookings
                 SET STATUS = 'cancelled'
                 WHERE ID = ? AND USER_ID = ? AND STATUS IN ('pending', 'confirmed')`,
                [bookingId, userId]
            );

            if (updateResult.affectedRows === 0) {
                await connection.rollback();
                req.flash("error", "This booking has already been cancelled or completed.");
                return res.redirect("/guest/dashboard");
            }

            if (payment && payment.PAYMENT_STATUS === "pending") {
                await connection.execute(
                    `UPDATE payments SET PAYMENT_STATUS = 'failed' WHERE ID = ?`,
                    [payment.ID]
                );
            }

            await connection.commit();
        }

        sendBookingCancellation(req.user.EMAIL, {
            bookingId: booking.ID,
            hotelName: booking.property_title,
            roomType: booking.ROOM_TYPE,
            roomsCount: Number(booking.rooms_count || 1),
            checkIn: formatDisplayDate(booking.CHECK_IN_DATE),
            checkOut: formatDisplayDate(booking.CHECK_OUT_DATE),
            totalPrice: booking.TOTAL_AMOUNT,
            refundPercent: cancellation.refundPercent,
            refundAmount: cancellation.refundAmount,
            refundNote: cancellation.refundNote,
            refundId: refundResult?.refundId || "",
            paymentMethod: payment?.PAYMENT_METHOD || "cash",
        }).catch((emailErr) => {
            console.error("Booking cancellation email error:", emailErr);
        });

        if (refundResult) {
            req.flash(
                "success",
                `Booking at "${booking.property_title}" cancelled. Razorpay refund of ₹${cancellation.refundAmount.toLocaleString("en-IN")} (${cancellation.refundPercent}%) initiated (Ref: ${refundResult.refundId}).`
            );
        } else if (!isOnlineCaptured) {
            req.flash(
                "success",
                `Booking at "${booking.property_title}" has been cancelled. No online charge was collected. A confirmation email has been sent.`
            );
        } else {
            req.flash(
                "success",
                `Booking at "${booking.property_title}" has been cancelled (non-refundable per property policy). A confirmation email has been sent.`
            );
        }

        return res.redirect("/guest/dashboard?status=cancelled");
    } catch (err) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rbErr) {
                console.error("Guest cancel rollback error:", rbErr);
            }
        }
        return next(err);
    } finally {
        if (connection) {
            connection.release();
        }
        if (lockAcquired) {
            redis.del(cancelLockKey).catch(() => {});
        }
    }
});

// Rate limiter for review submissions: max 10 reviews per 15 minutes per user
async function reviewRateLimiter(req, res, next) {
    try {
        const redisKey = `review:user:${req.user.ID}`;
        const attempts = await atomicIncrWithExpiry(redisKey, 900);
        if (attempts > 10) {
            req.flash("error", "Too many review submissions. Please try again after 15 minutes.");
            return res.redirect("/guest/dashboard?status=completed");
        }
        return next();
    } catch (err) {
        return next(err);
    }
}

// 3. POST /guest/bookings/:bookingId/review -> Submit 1 final verified review for a completed stay
guestRouter.post("/bookings/:bookingId/review", reviewRateLimiter, async (req, res, next) => {
    try {
        const bookingId = req.params.bookingId;
        const userId = req.user.ID;

        // Step 1: Validate booking ID format
        if (!isValidUuid(bookingId)) {
            req.flash("error", "Invalid booking reference.");
            return res.redirect("/guest/dashboard?status=completed");
        }

        // Step 2: Validate star rating (1 to 5) and review comment using Zod
        const validation = reviewSchema.safeParse(req.body);
        if (!validation.success) {
            req.flash("error", validation.error.issues[0].message);
            return res.redirect("/guest/dashboard?status=completed");
        }

        const rating = validation.data.rating;
        const comment = validation.data.comment;

        // Step 3: Verify this booking belongs to the logged-in user and fetch its property
        const [bookingRows] = await db.execute(
            `SELECT bookings.ID, bookings.STATUS, rooms.property_id, properties.title
             FROM bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             JOIN properties ON rooms.property_id = properties.ID
             WHERE bookings.ID = ? AND bookings.USER_ID = ?`,
            [bookingId, userId]
        );

        if (bookingRows.length === 0) {
            req.flash("error", "Booking not found or you do not have permission to review it.");
            return res.redirect("/guest/dashboard?status=completed");
        }

        const booking = bookingRows[0];

        // Step 4: Only completed stays can be reviewed
        if (booking.STATUS !== "completed") {
            req.flash("error", "You can only review a stay after it is completed.");
            return res.redirect("/guest/dashboard");
        }

        // Step 5: Allow only 1 final review per booking
        const [existingReviews] = await db.execute(
            `SELECT ID FROM review WHERE BOOKING_ID = ?`,
            [bookingId]
        );

        if (existingReviews.length > 0) {
            req.flash("error", "You have already reviewed this booking.");
            return res.redirect("/guest/dashboard?status=completed");
        }

        // Step 6: Save verified review in MySQL
        const reviewId = uuidv4();
        await db.execute(
            `INSERT INTO review (ID, USER_ID, property_id, BOOKING_ID, RATING, COMMENT)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [reviewId, userId, booking.property_id, bookingId, rating, comment]
        );

        // Step 7: Clear property & listings cache so the new review and rating appear right away
        await invalidatePropertyCache(booking.property_id);

        req.flash("success", `Thank you! Your ${rating}-star review for "${booking.title}" has been published.`);
        return res.redirect("/guest/dashboard?status=completed");
    } catch (err) {
        // Catch duplicate submit race condition cleanly (BOOKING_ID has UNIQUE constraint in DB)
        if (err && err.code === "ER_DUP_ENTRY") {
            req.flash("error", "You have already reviewed this booking.");
            return res.redirect("/guest/dashboard?status=completed");
        }
        return next(err);
    }
});

// Rate limiter for wishlist toggles (max 40 toggles per minute per user)
async function wishlistRateLimiter(req, res, next) {
    try {
        const key = `ratelimit:wishlist:${req.user.ID}`;
        const count = await atomicIncrWithExpiry(key, 60);
        if (count > 40) {
            return res.status(429).json({ error: "Too many requests. Please wait a moment." });
        }
        return next();
    } catch (err) {
        return next();
    }
}

// 4. GET /guest/wishlist -> Show logged-in user's saved stays (newest first)
guestRouter.get("/wishlist", async (req, res, next) => {
    try {
        const userId = req.user.ID;

        const [savedStays] = await db.execute(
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
                 wishlists.CREATED_AT AS saved_at
             FROM wishlists
             JOIN properties ON wishlists.property_id = properties.ID
             LEFT JOIN review ON properties.ID = review.property_id
             WHERE wishlists.USER_ID = ?
               AND properties.verification_status = 'approved'
               AND properties.deleted_at IS NULL
             GROUP BY properties.ID, wishlists.CREATED_AT
             ORDER BY wishlists.CREATED_AT DESC`,
            [userId]
        );

        return res.render("guest/wishlist", {
            title: "Saved Stays",
            savedStays,
        });
    } catch (err) {
        return next(err);
    }
});

// 5. POST /guest/wishlist/:propertyId/toggle -> Save or remove a stay in user's wishlist (JSON)
guestRouter.post("/wishlist/:propertyId/toggle", wishlistRateLimiter, async (req, res) => {
    try {
        const propertyId = req.params.propertyId;
        const userId = req.user.ID;

        if (!isValidUuid(propertyId)) {
            return res.status(400).json({ error: "Invalid property reference." });
        }

        const [existing] = await db.execute(
            `SELECT property_id FROM wishlists WHERE USER_ID = ? AND property_id = ?`,
            [userId, propertyId]
        );

        if (existing.length > 0) {
            await db.execute(
                `DELETE FROM wishlists WHERE USER_ID = ? AND property_id = ?`,
                [userId, propertyId]
            );
            return res.status(200).json({ saved: false, propertyId });
        }

        const [propRows] = await db.execute(
            `SELECT ID FROM properties WHERE ID = ? AND verification_status = 'approved' AND deleted_at IS NULL`,
            [propertyId]
        );

        if (propRows.length === 0) {
            return res.status(404).json({ error: "Stay not found." });
        }

        await db.execute(
            `INSERT IGNORE INTO wishlists (USER_ID, property_id) VALUES (?, ?)`,
            [userId, propertyId]
        );

        return res.status(200).json({ saved: true, propertyId });
    } catch (err) {
        console.error("Wishlist toggle error:", err);
        return res.status(500).json({ error: "Could not update saved stays." });
    }
});

// Error-handling middleware for guest routes
guestRouter.use((err, req, res, next) => {
    console.error("Guest route error:", err);
    req.flash("error", "Something went wrong. Please try again.");
    return res.redirect("/");
});

export default guestRouter;
