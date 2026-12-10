import crypto from "crypto";
import db from "../config/db.js";
import {
    getRazorpayClient,
    getRazorpayKeySecret,
    getRazorpayWebhookSecret,
} from "../config/razorpay.js";
import { sendBookingConfirmation, sendBookingCancellation } from "./mailer.js";
import { buildShortBookingRef } from "./bookingPdf.js";
import { formatDisplayDate } from "./cancellationPolicy.js";

/**
 * Shared SQL predicate for bookings that currently occupy room inventory:
 * confirmed bookings, plus pending holds whose 10-minute timer has not expired.
 */
export const ACTIVE_BOOKING_HOLD_SQL =
    "(bookings.STATUS = 'confirmed' OR (bookings.STATUS = 'pending' AND (bookings.hold_expires_at IS NULL OR bookings.hold_expires_at > NOW())))";

let isReconcilingGlobal = false;
let reconciliationInterval = null;
let reconciliationStartupTimer = null;

export function formatLocalDate(dateObj) {
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, "0");
    const day = String(dateObj.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function formatTime12Hour(timeString, fallback = "13:00:00") {
    const raw = String(timeString || fallback);
    const parts = raw.split(":");
    const hour24 = Number(parts[0]);
    const minute = String(Number(parts[1]) || 0).padStart(2, "0");

    if (!Number.isFinite(hour24)) {
        return raw;
    }

    const period = hour24 >= 12 ? "PM" : "AM";
    const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
    return `${hour12}:${minute} ${period}`;
}

export function getPeakNightlyOccupancy(overlappingBookings, checkInStr, nights) {
    const currentDate = new Date(`${checkInStr}T00:00:00`);
    let busiestNightCount = 0;

    for (let i = 0; i < nights; i++) {
        const currentNight = formatLocalDate(currentDate);
        let roomsUsedThisNight = 0;

        for (const booking of overlappingBookings) {
            if (booking.CHECK_IN_DATE <= currentNight && booking.CHECK_OUT_DATE > currentNight) {
                roomsUsedThisNight += Number(booking.rooms_count || 1);
            }
        }

        if (roomsUsedThisNight > busiestNightCount) {
            busiestNightCount = roomsUsedThisNight;
        }

        currentDate.setDate(currentDate.getDate() + 1);
    }

    return busiestNightCount;
}

export function mapRazorpayMethod(method) {
    const normalized = String(method || "").trim().toLowerCase();
    if (normalized === "upi") return "upi";
    if (normalized === "card") return "card";
    if (normalized === "netbanking" || normalized === "net_banking") return "net_banking";
    if (normalized === "wallet") return "wallet";
    return "card";
}

function safeTimingEqualHex(a, b) {
    if (typeof a !== "string" || typeof b !== "string") {
        return false;
    }
    const cleanA = a.trim().toLowerCase();
    const cleanB = b.trim().toLowerCase();
    if (!cleanA || cleanA.length !== cleanB.length) {
        return false;
    }
    return crypto.timingSafeEqual(Buffer.from(cleanA, "utf8"), Buffer.from(cleanB, "utf8"));
}

/**
 * Verifies Razorpay Checkout callback signature:
 * HMAC_SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)
 */
export function verifyRazorpayPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature) {
    const secret = getRazorpayKeySecret();
    if (!secret || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
        return false;
    }

    const expected = crypto
        .createHmac("sha256", secret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest("hex");

    return safeTimingEqualHex(expected, razorpaySignature);
}

/**
 * Verifies X-Razorpay-Signature against the exact raw webhook request body.
 */
export function verifyRazorpayWebhookSignature(rawBodyBuffer, signatureHeader) {
    const webhookSecret = getRazorpayWebhookSecret();
    if (!webhookSecret || !rawBodyBuffer || !signatureHeader) {
        return false;
    }

    const expected = crypto
        .createHmac("sha256", webhookSecret)
        .update(rawBodyBuffer)
        .digest("hex");

    return safeTimingEqualHex(expected, signatureHeader);
}

/**
 * Fetches Razorpay payment method safely (best-effort; never blocks confirmation if API hiccups).
 */
export async function fetchRazorpayPaymentMethod(paymentId) {
    const razorpay = getRazorpayClient();
    if (!razorpay || !paymentId) {
        return null;
    }
    try {
        const details = await razorpay.payments.fetch(paymentId);
        return details?.method || null;
    } catch (err) {
        console.warn("Could not fetch Razorpay payment method (using fallback):", err.message);
        return null;
    }
}

/**
 * Issues a Razorpay refund in paise for the given payment ID.
 */
export async function issueRazorpayRefund({ paymentId, bookingId, orderId = "", amountInr, reason = "cancellation" }) {
    const razorpay = getRazorpayClient();
    if (!razorpay) {
        throw new Error("Razorpay is not configured to issue refunds.");
    }
    const paise = Math.round(Number(amountInr || 0) * 100);
    if (paise <= 0) {
        throw new Error("Refund amount must be positive.");
    }

    const refund = await razorpay.payments.refund(paymentId, {
        amount: paise,
        notes: {
            bookingId: String(bookingId || ""),
            orderId: String(orderId || ""),
            reason: String(reason || "cancellation"),
        },
    });

    return {
        refundId: refund.id,
        status: refund.status,
        amountInr: Number((paise / 100).toFixed(2)),
    };
}

/**
 * Loads full reservation details and dispatches confirmation email + PDF voucher.
 */
export async function dispatchBookingConfirmationEmail(bookingId) {
    try {
        const [rows] = await db.execute(
            `SELECT bookings.*,
                    rooms.ROOM_TYPE,
                    rooms.PRICE_PER_NIGHT,
                    properties.title AS property_title,
                    properties.image AS property_image,
                    properties.PROPERTY_TYPE AS property_type,
                    properties.location AS property_location,
                    properties.city AS property_city,
                    properties.state AS property_state,
                    properties.pincode AS property_pincode,
                    properties.latitude AS property_latitude,
                    properties.longitude AS property_longitude,
                    properties.check_in_time,
                    properties.check_out_time,
                    properties.HOST_ID,
                    guest.NAME AS guest_name,
                    guest.EMAIL AS guest_email,
                    host.NAME AS host_name,
                    host.EMAIL AS host_email,
                    payments.PAYMENT_METHOD AS payment_method,
                    payments.TRANSACTION_ID AS transaction_id,
                    payments.razorpay_order_id AS razorpay_order_id
             FROM bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             JOIN properties ON rooms.property_id = properties.ID
             JOIN users guest ON bookings.USER_ID = guest.ID
             LEFT JOIN users host ON properties.HOST_ID = host.ID
             LEFT JOIN payments ON payments.BOOKING_ID = bookings.ID
             WHERE bookings.ID = ?
             ORDER BY payments.CREATED_AT DESC
             LIMIT 1`,
            [bookingId]
        );

        if (rows.length === 0) return;
        const row = rows[0];

        const diffMs = new Date(`${row.CHECK_OUT_DATE}T00:00:00`) - new Date(`${row.CHECK_IN_DATE}T00:00:00`);
        const nights = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));

        const hasCoords =
            row.property_latitude !== null &&
            row.property_latitude !== undefined &&
            row.property_longitude !== null &&
            row.property_longitude !== undefined &&
            Number.isFinite(Number(row.property_latitude)) &&
            Number.isFinite(Number(row.property_longitude));

        const fullAddress = [
            row.property_location,
            row.property_city,
            row.property_state,
            row.property_pincode,
        ]
            .filter(Boolean)
            .join(", ");

        const mapsQuery = hasCoords
            ? `${Number(row.property_latitude)},${Number(row.property_longitude)}`
            : [row.property_title, fullAddress].filter(Boolean).join(", ");

        const directionsUrl = mapsQuery
            ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`
            : "";

        const siteBase = (process.env.APP_URL || "https://bookstayora.in").trim().replace(/\/+$/, "");
        const publicSiteBase = /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(siteBase)
            ? "https://bookstayora.in"
            : siteBase;
        const rawPropImg = String(row.property_image || "").trim();
        let propertyImage = rawPropImg
            ? /^https?:\/\//i.test(rawPropImg)
                ? rawPropImg
                : `${publicSiteBase}${rawPropImg.startsWith("/") ? "" : "/"}${rawPropImg}`
            : "";
        if (propertyImage.includes("res.cloudinary.com/") && propertyImage.includes("/upload/") && !propertyImage.includes("/upload/f_auto")) {
            propertyImage = propertyImage.replace("/upload/", "/upload/f_auto,q_auto:good,w_1200,c_limit/");
        }

        await sendBookingConfirmation(row.guest_email, {
            bookingId: row.ID,
            hotelName: row.property_title,
            propertyImage,
            propertyType: row.property_type,
            city: row.property_city,
            address: fullAddress,
            directionsUrl,
            roomType: row.ROOM_TYPE,
            roomsCount: Number(row.rooms_count || 1),
            nights,
            pricePerNight: Number(row.PRICE_PER_NIGHT),
            checkIn: row.CHECK_IN_DATE,
            checkOut: row.CHECK_OUT_DATE,
            checkInDisplay: formatDisplayDate(row.CHECK_IN_DATE),
            checkOutDisplay: formatDisplayDate(row.CHECK_OUT_DATE),
            checkInTime: formatTime12Hour(row.check_in_time, "12:00:00"),
            checkOutTime: formatTime12Hour(row.check_out_time, "11:00:00"),
            guests: Number(row.GUESTS || 1),
            totalPrice: Number(row.TOTAL_AMOUNT),
            guestName: row.guest_name,
            guestEmail: row.guest_email,
            hostName: row.host_name || "Stayora Host",
            hostEmail: row.host_email || process.env.SUPPORT_EMAIL || "support@bookstayora.in",
            cancellationPolicy:
                row.cancellation_policy || "Flexible - Free cancellation up to 24 hours before check-in",
            orderRef: row.razorpay_order_id || buildShortBookingRef(row.ID),
            paymentMethod: row.payment_method || "cash",
            paymentId: row.transaction_id || "",
        });
    } catch (err) {
        console.error("Dispatch confirmation email error:", err);
    }
}

async function dispatchAutoRefundEmail(bookingId, refundId, refundAmount) {
    try {
        const [rows] = await db.execute(
            `SELECT bookings.ID,
                    bookings.CHECK_IN_DATE,
                    bookings.CHECK_OUT_DATE,
                    bookings.rooms_count,
                    bookings.TOTAL_AMOUNT,
                    rooms.ROOM_TYPE,
                    properties.title AS property_title,
                    guest.EMAIL AS guest_email
             FROM bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             JOIN properties ON rooms.property_id = properties.ID
             JOIN users guest ON bookings.USER_ID = guest.ID
             WHERE bookings.ID = ?
             LIMIT 1`,
            [bookingId]
        );
        if (rows.length === 0) return;
        const row = rows[0];
        await sendBookingCancellation(row.guest_email, {
            bookingId: row.ID,
            hotelName: row.property_title,
            roomType: row.ROOM_TYPE,
            roomsCount: Number(row.rooms_count || 1),
            checkIn: formatDisplayDate(row.CHECK_IN_DATE),
            checkOut: formatDisplayDate(row.CHECK_OUT_DATE),
            totalPrice: row.TOTAL_AMOUNT,
            refundPercent: 100,
            refundAmount: Number(refundAmount),
            refundNote: `A full refund of ₹${Number(refundAmount).toLocaleString("en-IN")} (100%) has been initiated automatically.`,
            refundId,
            paymentMethod: "razorpay",
            isAutoRefund: true,
        });
    } catch (err) {
        console.error("Auto-refund email dispatch error:", err);
    }
}

/**
 * Idempotently confirms a Razorpay-paid booking (used by /bookings/payment/verify,
 * /webhooks/razorpay, and reconciliation). Handles late captures after hold expiry
 * by rescuing if inventory is still available or auto-refunding if sold out.
 */
export async function confirmRazorpayPayment({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature = null,
    paymentMethod = null,
    expectedUserId = null,
}) {
    if (!razorpayOrderId || !razorpayPaymentId) {
        return { ok: false, status: "invalid", reason: "Missing Razorpay order or payment reference." };
    }

    const mappedMethod = paymentMethod ? mapRazorpayMethod(paymentMethod) : null;
    let connection;
    let needsAutoRefund = null;
    let confirmedBookingInfo = null;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        // Step 1: Lock the payment row by unique razorpay_order_id
        const [paymentRows] = await connection.execute(
            `SELECT * FROM payments WHERE razorpay_order_id = ? FOR UPDATE`,
            [razorpayOrderId]
        );
        if (paymentRows.length === 0) {
            await connection.rollback();
            return { ok: false, status: "order_not_found", reason: "Payment order not found." };
        }
        const payment = paymentRows[0];

        // Step 2: Lock booking & room row
        const [bookingRows] = await connection.execute(
            `SELECT bookings.*,
                    rooms.TOTAL_ROOMS,
                    rooms.ROOM_TYPE,
                    rooms.property_id,
                    rooms.deleted_at AS room_deleted_at,
                    properties.title AS property_title,
                    properties.AVAILABILITY_STATUS,
                    properties.verification_status,
                    properties.deleted_at AS property_deleted_at
             FROM bookings
             JOIN rooms ON bookings.ROOM_ID = rooms.ID
             JOIN properties ON rooms.property_id = properties.ID
             WHERE bookings.ID = ?
             FOR UPDATE`,
            [payment.BOOKING_ID]
        );
        if (bookingRows.length === 0) {
            await connection.rollback();
            return { ok: false, status: "booking_not_found", reason: "Booking record not found." };
        }
        const booking = bookingRows[0];

        // IDOR check when called from an authenticated user route
        if (expectedUserId && booking.USER_ID !== expectedUserId) {
            await connection.rollback();
            return { ok: false, status: "forbidden", reason: "You do not have permission for this payment." };
        }

        // Step 3: Idempotent handling if already confirmed or already refunded
        if (booking.STATUS === "confirmed" || booking.STATUS === "completed") {
            if (payment.PAYMENT_STATUS !== "success" || (!payment.TRANSACTION_ID && razorpayPaymentId)) {
                await connection.execute(
                    `UPDATE payments
                     SET PAYMENT_STATUS = 'success',
                         TRANSACTION_ID = COALESCE(TRANSACTION_ID, ?),
                         PAYMENT_METHOD = COALESCE(?, PAYMENT_METHOD, 'card'),
                         razorpay_signature = COALESCE(razorpay_signature, ?)
                     WHERE ID = ?`,
                    [razorpayPaymentId, mappedMethod, razorpaySignature, payment.ID]
                );
            } else if (mappedMethod && payment.PAYMENT_METHOD !== mappedMethod) {
                await connection.execute(
                    `UPDATE payments SET PAYMENT_METHOD = ? WHERE ID = ?`,
                    [mappedMethod, payment.ID]
                );
            }
            await connection.commit();
            return {
                ok: true,
                status: "already_confirmed",
                bookingId: booking.ID,
                booking,
            };
        }

        if (payment.PAYMENT_STATUS === "refunded") {
            await connection.commit();
            return {
                ok: false,
                status: "already_refunded",
                refunded: true,
                bookingId: booking.ID,
                reason: "This payment was already refunded.",
            };
        }

        // Step 4: Check live room availability (critical if hold expired or booking was pending/expired)
        const diffMs = new Date(`${booking.CHECK_OUT_DATE}T00:00:00`) - new Date(`${booking.CHECK_IN_DATE}T00:00:00`);
        const nights = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
        const roomsRequested = Number(booking.rooms_count || 1);

        let canConfirm =
            (booking.STATUS === "pending" || booking.STATUS === "expired") &&
            booking.verification_status === "approved" &&
            booking.AVAILABILITY_STATUS === "available" &&
            !booking.property_deleted_at &&
            !booking.room_deleted_at;

        if (canConfirm) {
            const [overlapRows] = await connection.execute(
                `SELECT CHECK_IN_DATE, CHECK_OUT_DATE, rooms_count
                 FROM bookings
                 WHERE ROOM_ID = ?
                   AND ID != ?
                   AND ${ACTIVE_BOOKING_HOLD_SQL}
                   AND CHECK_IN_DATE < ?
                   AND CHECK_OUT_DATE > ?`,
                [booking.ROOM_ID, booking.ID, booking.CHECK_OUT_DATE, booking.CHECK_IN_DATE]
            );
            const peakOccupied = getPeakNightlyOccupancy(overlapRows, booking.CHECK_IN_DATE, nights);
            const availableRooms = Number(booking.TOTAL_ROOMS) - peakOccupied;
            if (roomsRequested > availableRooms) {
                canConfirm = false;
            }
        }

        if (canConfirm) {
            const [updateRes] = await connection.execute(
                `UPDATE bookings
                 SET STATUS = 'confirmed', hold_expires_at = NULL
                 WHERE ID = ? AND STATUS IN ('pending', 'expired')`,
                [booking.ID]
            );

            await connection.execute(
                `UPDATE payments
                 SET PAYMENT_STATUS = 'success',
                     PAYMENT_METHOD = COALESCE(?, PAYMENT_METHOD, 'card'),
                     TRANSACTION_ID = ?,
                     razorpay_signature = COALESCE(?, razorpay_signature)
                 WHERE ID = ?`,
                [mappedMethod, razorpayPaymentId, razorpaySignature, payment.ID]
            );

            await connection.commit();

            if (updateRes.affectedRows === 1) {
                confirmedBookingInfo = {
                    booking,
                    nights,
                };
                // Fire-and-forget confirmation email + PDF (only winner sends)
                dispatchBookingConfirmationEmail(booking.ID);
            }

            return {
                ok: true,
                status: "confirmed",
                bookingId: booking.ID,
                booking,
                nights,
            };
        }

        // Step 5: Hold expired & room sold out (or booking was cancelled) -> release lock FIRST, then auto-refund
        if (booking.STATUS === "pending") {
            await connection.execute(
                `UPDATE bookings SET STATUS = 'expired', hold_expires_at = NULL WHERE ID = ?`,
                [booking.ID]
            );
        }
        await connection.execute(
            `UPDATE payments
             SET TRANSACTION_ID = COALESCE(TRANSACTION_ID, ?),
                 PAYMENT_METHOD = COALESCE(?, PAYMENT_METHOD, 'card'),
                 razorpay_signature = COALESCE(?, razorpay_signature)
             WHERE ID = ?`,
            [razorpayPaymentId, mappedMethod, razorpaySignature, payment.ID]
        );
        await connection.commit();

        needsAutoRefund = {
            paymentRowId: payment.ID,
            bookingId: booking.ID,
            orderId: razorpayOrderId,
            paymentId: razorpayPaymentId,
            amountInr: Number(booking.TOTAL_AMOUNT),
        };
    } catch (err) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rbErr) {
                console.error("confirmRazorpayPayment rollback error:", rbErr);
            }
        }
        throw err;
    } finally {
        if (connection) connection.release();
    }

    // Perform external Razorpay refund outside the DB lock
    if (needsAutoRefund) {
        try {
            const refundRes = await issueRazorpayRefund({
                paymentId: needsAutoRefund.paymentId,
                bookingId: needsAutoRefund.bookingId,
                orderId: needsAutoRefund.orderId,
                amountInr: needsAutoRefund.amountInr,
                reason: "late_capture_room_unavailable",
            });

            await db.execute(
                `UPDATE payments
                 SET PAYMENT_STATUS = 'refunded',
                     refund_id = ?,
                     refund_amount = ?,
                     refunded_at = NOW()
                 WHERE ID = ?`,
                [refundRes.refundId, refundRes.amountInr, needsAutoRefund.paymentRowId]
            );

            dispatchAutoRefundEmail(
                needsAutoRefund.bookingId,
                refundRes.refundId,
                refundRes.amountInr
            );

            return {
                ok: false,
                status: "auto_refunded",
                refunded: true,
                refundId: refundRes.refundId,
                bookingId: needsAutoRefund.bookingId,
                reason: "Your checkout hold expired before payment completed and the room is no longer available. A full refund has been automatically initiated.",
            };
        } catch (refundErr) {
            console.error("Auto-refund failed after late capture:", refundErr);
            return {
                ok: false,
                status: "refund_pending_manual",
                refunded: false,
                bookingId: needsAutoRefund.bookingId,
                reason: "The room is no longer available and automatic refund could not be completed right now. Our support team will refund your payment shortly.",
            };
        }
    }

    return { ok: true, status: "confirmed", bookingId: confirmedBookingInfo?.booking?.ID };
}

/**
 * Releases a pending booking hold immediately when the guest cancels checkout or clicks "Release hold".
 * Checks Razorpay first if an order was created so a just-captured payment is never silently abandoned.
 */
export async function releasePendingHold(bookingId, userId = null) {
    const [rows] = await db.execute(
        `SELECT bookings.ID, bookings.USER_ID, bookings.STATUS, payments.razorpay_order_id
         FROM bookings
         LEFT JOIN payments ON payments.BOOKING_ID = bookings.ID
         WHERE bookings.ID = ?
         ORDER BY payments.CREATED_AT DESC
         LIMIT 1`,
        [bookingId]
    );

    if (rows.length === 0) {
        return { released: false, reason: "not_found" };
    }

    const row = rows[0];
    if (userId && row.USER_ID !== userId) {
        return { released: false, reason: "forbidden" };
    }
    if (row.STATUS !== "pending") {
        return { released: false, reason: "not_pending", status: row.STATUS };
    }

    // Safety check: if a Razorpay order existed, verify nothing was captured before releasing
    if (row.razorpay_order_id) {
        const razorpay = getRazorpayClient();
        if (razorpay) {
            try {
                const orderPayments = await razorpay.orders.fetchPayments(row.razorpay_order_id);
                const captured = (orderPayments?.items || []).find((p) => p.status === "captured");
                if (captured) {
                    const confirmRes = await confirmRazorpayPayment({
                        razorpayOrderId: row.razorpay_order_id,
                        razorpayPaymentId: captured.id,
                        paymentMethod: captured.method || null,
                    });
                    return { released: false, rescued: confirmRes.ok, confirmRes };
                }
            } catch (err) {
                console.warn("Hold release Razorpay pre-check skipped:", err.message);
            }
        }
    }

    const [updateRes] = await db.execute(
        `UPDATE bookings
         SET STATUS = 'expired', hold_expires_at = NULL
         WHERE ID = ? AND STATUS = 'pending'`,
        [bookingId]
    );

    if (updateRes.affectedRows > 0) {
        await db.execute(
            `UPDATE payments
             SET PAYMENT_STATUS = 'failed'
             WHERE BOOKING_ID = ? AND PAYMENT_STATUS = 'pending'`,
            [bookingId]
        );
    }

    return { released: updateRes.affectedRows > 0 };
}

/**
 * Reconciles pending holds against Razorpay's Orders API:
 * - Expired holds with no razorpay_order_id -> expired immediately
 * - Expired holds (or active holds for a specific user) with razorpay_order_id -> check Razorpay:
 *     * captured -> confirmRazorpayPayment (confirms if room available, auto-refunds if sold out)
 *     * authorized -> leave pending for next sweep
 *     * failed / unpaid (and hold expired) -> mark expired + failed
 *     * API outage -> skip without expiring
 */
export async function reconcilePendingOrders({ userId = null, checkActiveUserOrders = false } = {}) {
    if (!userId && isReconcilingGlobal) {
        return { checked: 0, skipped: true };
    }
    if (!userId) {
        isReconcilingGlobal = true;
    }

    let checked = 0;
    try {
        let whereSql;
        const params = [];

        if (userId && checkActiveUserOrders) {
            whereSql = `bookings.USER_ID = ? AND bookings.STATUS = 'pending'`;
            params.push(userId);
        } else if (userId) {
            whereSql = `bookings.USER_ID = ? AND bookings.STATUS = 'pending' AND (bookings.hold_expires_at <= NOW() OR (bookings.hold_expires_at IS NULL AND bookings.CREATED_AT <= NOW() - INTERVAL 10 MINUTE))`;
            params.push(userId);
        } else {
            whereSql = `bookings.STATUS = 'pending' AND (bookings.hold_expires_at <= NOW() OR (bookings.hold_expires_at IS NULL AND bookings.CREATED_AT <= NOW() - INTERVAL 10 MINUTE))`;
        }

        const [pendingRows] = await db.execute(
            `SELECT bookings.ID AS booking_id,
                    bookings.hold_expires_at,
                    IF(bookings.hold_expires_at IS NULL OR bookings.hold_expires_at <= NOW(), 1, 0) AS is_expired,
                    payments.ID AS payment_row_id,
                    payments.razorpay_order_id
             FROM bookings
             LEFT JOIN payments ON payments.BOOKING_ID = bookings.ID
             WHERE ${whereSql}
             ORDER BY bookings.CREATED_AT ASC
             LIMIT 50`,
            params
        );

        const razorpay = getRazorpayClient();

        for (const row of pendingRows) {
            checked += 1;
            const isExpired = Number(row.is_expired) === 1;

            if (!row.razorpay_order_id) {
                if (isExpired) {
                    await db.execute(
                        `UPDATE bookings SET STATUS = 'expired', hold_expires_at = NULL WHERE ID = ? AND STATUS = 'pending'`,
                        [row.booking_id]
                    );
                    if (row.payment_row_id) {
                        await db.execute(
                            `UPDATE payments SET PAYMENT_STATUS = 'failed' WHERE ID = ? AND PAYMENT_STATUS = 'pending'`,
                            [row.payment_row_id]
                        );
                    }
                }
                continue;
            }

            if (!razorpay) {
                continue;
            }

            try {
                const orderPayments = await razorpay.orders.fetchPayments(row.razorpay_order_id);
                const items = orderPayments?.items || [];
                const captured = items.find((p) => p.status === "captured");

                if (captured) {
                    await confirmRazorpayPayment({
                        razorpayOrderId: row.razorpay_order_id,
                        razorpayPaymentId: captured.id,
                        paymentMethod: captured.method || null,
                    });
                    continue;
                }

                const authorized = items.find((p) => p.status === "authorized");
                if (authorized) {
                    // Payment authorized at bank; keep pending for capture settlement
                    continue;
                }

                if (isExpired) {
                    await db.execute(
                        `UPDATE bookings SET STATUS = 'expired', hold_expires_at = NULL WHERE ID = ? AND STATUS = 'pending'`,
                        [row.booking_id]
                    );
                    if (row.payment_row_id) {
                        await db.execute(
                            `UPDATE payments SET PAYMENT_STATUS = 'failed' WHERE ID = ? AND PAYMENT_STATUS = 'pending'`,
                            [row.payment_row_id]
                        );
                    }
                }
            } catch (apiErr) {
                // Do NOT expire if Razorpay API is unreachable; retry on next cycle
                console.warn(
                    `Razorpay reconciliation skipped for order ${row.razorpay_order_id}:`,
                    apiErr.message
                );
            }
        }
    } catch (err) {
        console.error("Pending order reconciliation error:", err);
    } finally {
        if (!userId) {
            isReconcilingGlobal = false;
        }
    }

    return { checked };
}

export function startReconciliationScheduler() {
    if (reconciliationInterval) return;

    // Initial sweep 8 seconds after boot to recover any holds left pending across downtime
    reconciliationStartupTimer = setTimeout(() => {
        reconcilePendingOrders().catch((err) => console.error("Startup reconciliation error:", err));
    }, 8000);
    reconciliationStartupTimer.unref();

    // Periodic sweep every 2 minutes
    reconciliationInterval = setInterval(() => {
        reconcilePendingOrders().catch((err) => console.error("Periodic reconciliation error:", err));
    }, 2 * 60 * 1000);
    reconciliationInterval.unref();
}

export function stopReconciliationScheduler() {
    if (reconciliationStartupTimer) {
        clearTimeout(reconciliationStartupTimer);
        reconciliationStartupTimer = null;
    }
    if (reconciliationInterval) {
        clearInterval(reconciliationInterval);
        reconciliationInterval = null;
    }
}
