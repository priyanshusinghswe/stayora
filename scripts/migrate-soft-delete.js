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
        await addColumnIfMissing(
            "properties",
            "deleted_at",
            `ALTER TABLE properties ADD COLUMN deleted_at TIMESTAMP NULL AFTER walkthrough_video_url`
        );
        await addIndexIfMissing(
            "properties",
            "idx_properties_active",
            `ALTER TABLE properties ADD INDEX idx_properties_active (deleted_at, verification_status)`
        );

        await addColumnIfMissing(
            "rooms",
            "deleted_at",
            `ALTER TABLE rooms ADD COLUMN deleted_at TIMESTAMP NULL AFTER CREATED_AT`
        );
        await addIndexIfMissing(
            "rooms",
            "idx_rooms_active",
            `ALTER TABLE rooms ADD INDEX idx_rooms_active (property_id, deleted_at)`
        );

        console.log("Soft-delete schema migration complete.");
    } catch (err) {
        console.error("Soft-delete migration failed:", err);
        process.exitCode = 1;
    } finally {
        await db.end();
    }
}

migrate();
