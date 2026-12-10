import "dotenv/config";
import db from "../config/db.js";

async function addColumnIfMissing(table, column, alterSql) {
    const [cols] = await db.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
    if (cols.length === 0) {
        await db.query(alterSql);
        console.log(`Added column: ${table}.${column}`);
    } else {
        console.log(`Column already exists: ${table}.${column}`);
    }
}

async function addIndexIfMissing(table, indexName, alterSql) {
    const [idxs] = await db.query(`SHOW INDEX FROM \`${table}\` WHERE Key_name = ?`, [indexName]);
    if (idxs.length === 0) {
        await db.query(alterSql);
        console.log(`Added index: ${table}.${indexName}`);
    } else {
        console.log(`Index already exists: ${table}.${indexName}`);
    }
}

async function migrate() {
    try {
        // 1. Expand bookings.STATUS ENUM to include 'expired' for timed-out payment holds
        const [statusCol] = await db.query(`SHOW COLUMNS FROM bookings LIKE 'STATUS'`);
        const statusType = String(statusCol[0]?.Type || "").toLowerCase();
        if (!statusType.includes("'expired'")) {
            await db.query(
                `ALTER TABLE bookings
                 MODIFY COLUMN STATUS ENUM('pending', 'confirmed', 'cancelled', 'completed', 'expired') DEFAULT 'pending'`
            );
            console.log("Updated bookings.STATUS ENUM with 'expired'");
        } else {
            console.log("bookings.STATUS ENUM already includes 'expired'");
        }

        // 2. Add hold_expires_at to bookings
        await addColumnIfMissing(
            "bookings",
            "hold_expires_at",
            `ALTER TABLE bookings ADD COLUMN hold_expires_at TIMESTAMP NULL AFTER STATUS`
        );

        // 3. Add composite indexes for fast availability & reconciliation lookups
        await addIndexIfMissing(
            "bookings",
            "idx_bookings_room_status_dates",
            `ALTER TABLE bookings ADD INDEX idx_bookings_room_status_dates (ROOM_ID, STATUS, CHECK_IN_DATE, CHECK_OUT_DATE)`
        );
        await addIndexIfMissing(
            "bookings",
            "idx_bookings_pending_hold",
            `ALTER TABLE bookings ADD INDEX idx_bookings_pending_hold (STATUS, hold_expires_at)`
        );

        // 4. Add Razorpay order/signature/refund tracking columns to payments
        await addColumnIfMissing(
            "payments",
            "razorpay_order_id",
            `ALTER TABLE payments ADD COLUMN razorpay_order_id VARCHAR(100) NULL AFTER TRANSACTION_ID`
        );
        await addIndexIfMissing(
            "payments",
            "uniq_payments_razorpay_order_id",
            `ALTER TABLE payments ADD UNIQUE INDEX uniq_payments_razorpay_order_id (razorpay_order_id)`
        );
        await addColumnIfMissing(
            "payments",
            "razorpay_signature",
            `ALTER TABLE payments ADD COLUMN razorpay_signature VARCHAR(255) NULL AFTER razorpay_order_id`
        );
        await addColumnIfMissing(
            "payments",
            "refund_id",
            `ALTER TABLE payments ADD COLUMN refund_id VARCHAR(100) NULL AFTER razorpay_signature`
        );
        await addColumnIfMissing(
            "payments",
            "refund_amount",
            `ALTER TABLE payments ADD COLUMN refund_amount DECIMAL(10, 2) NULL AFTER refund_id`
        );
        await addColumnIfMissing(
            "payments",
            "refunded_at",
            `ALTER TABLE payments ADD COLUMN refunded_at TIMESTAMP NULL AFTER refund_amount`
        );

        console.log("Razorpay schema migration complete.");
    } catch (err) {
        console.error("Razorpay migration failed:", err);
        process.exitCode = 1;
    } finally {
        await db.end();
    }
}

migrate();
