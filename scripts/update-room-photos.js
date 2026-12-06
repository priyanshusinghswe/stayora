import "dotenv/config";
import crypto from "crypto";
import db from "../config/db.js";
import redis from "../config/redis.js";
import { pickRoomPhotosForProperty } from "../utils/indianPhotos.js";

const CHUNK_SIZE = 500;

async function updateRoomPhotos() {
    const start = Date.now();
    const conn = await db.getConnection();

    try {
        // 1. Never overwrite rooms that already have host-uploaded Cloudinary photos
        const [cloudinaryRows] = await conn.query(
            `SELECT DISTINCT ROOM_ID FROM room_images WHERE IMAGE_URL LIKE '%cloudinary.com%'`
        );
        const protectedRoomIds = new Set(cloudinaryRows.map((r) => r.ROOM_ID));
        console.log(`Protected host-uploaded Cloudinary rooms skipped: ${protectedRoomIds.size}`);

        // 2. Fetch all rooms joined with their property type
        const [allRooms] = await conn.query(
            `SELECT r.ID, r.property_id, r.ROOM_TYPE, r.PRICE_PER_NIGHT, p.PROPERTY_TYPE
             FROM rooms r
             JOIN properties p ON r.property_id = p.ID
             ORDER BY r.property_id, r.PRICE_PER_NIGHT ASC, r.ID ASC`
        );

        const byProperty = new Map();
        const targetRoomIds = [];
        for (const room of allRooms) {
            if (protectedRoomIds.has(room.ID)) continue;
            targetRoomIds.push(room.ID);
            if (!byProperty.has(room.property_id)) {
                byProperty.set(room.property_id, { propertyType: room.PROPERTY_TYPE, rooms: [] });
            }
            byProperty.get(room.property_id).rooms.push(room);
        }

        const insertRows = [];
        for (const [propId, group] of byProperty.entries()) {
            const photoSets = pickRoomPhotosForProperty(group.rooms, group.propertyType, propId);
            for (let i = 0; i < group.rooms.length; i++) {
                const room = group.rooms[i];
                const urls = photoSets[i] || [];
                for (const url of urls) {
                    insertRows.push([crypto.randomUUID(), room.ID, url]);
                }
            }
        }

        console.log(
            `Updating ${targetRoomIds.length} rooms across ${byProperty.size} properties (${insertRows.length} room_images rows)...`
        );

        await conn.beginTransaction();

        for (let i = 0; i < targetRoomIds.length; i += CHUNK_SIZE) {
            const chunk = targetRoomIds.slice(i, i + CHUNK_SIZE);
            await conn.query(
                `DELETE FROM room_images WHERE ROOM_ID IN (?) AND IMAGE_URL NOT LIKE '%cloudinary.com%'`,
                [chunk]
            );
        }

        for (let i = 0; i < insertRows.length; i += CHUNK_SIZE) {
            const chunk = insertRows.slice(i, i + CHUNK_SIZE);
            await conn.query(
                `INSERT INTO room_images (ID, ROOM_ID, IMAGE_URL) VALUES ?`,
                [chunk]
            );
        }

        await conn.commit();
        console.log(`MySQL room_images updated cleanly in ${((Date.now() - start) / 1000).toFixed(2)}s.`);

        // 3. Flush cached property:* keys in Redis so live pages show new photos immediately
        let cursor = "0";
        let deletedKeys = 0;
        do {
            const [nextCursor, keys] = await redis.scan(cursor, "MATCH", "property:*", "COUNT", 200);
            cursor = nextCursor;
            if (keys.length > 0) {
                await redis.del(...keys);
                deletedKeys += keys.length;
            }
        } while (cursor !== "0");
        await redis.incr("stayora:listings:version");
        console.log(`Redis flushed ${deletedKeys} cached property:* keys and bumped listings cache version.`);
    } catch (err) {
        await conn.rollback();
        console.error("Room photo update failed, rolled back:", err);
        process.exitCode = 1;
    } finally {
        conn.release();
        await db.end();
        redis.disconnect();
    }
}

updateRoomPhotos();
