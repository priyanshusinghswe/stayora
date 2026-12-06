// Single source of truth for Stayora's 101 visually verified local Indian photographs
// All files live under public/images/india/ and are served with 7-day static caching.

const P = (name) => `/images/india/${name}`;

// 4 static editorial slots on the homepage (3 collections + founder note)
// Kept strictly separate from destination heroes so homepage images never overlap.
export const HOME_EDITORIAL_PHOTOS = {
    collectionCoastal: P("goa-villa-pool.jpg"),
    collectionHeritage: P("jaipur-sandstone-hotel.jpg"),
    collectionNature: P("kerala-backwater-resort.jpg"),
    founderNote: P("mumbai-indian-loft.jpg"),
};

// 24 distinct city landmark / regional cover photos (1 unique photo per Indian city)
// Used on /destinations and the homepage "Explore India by setting" grid.
export const CITY_DESTINATION_HERO = {
    "Agra": P("in-agra_taj.jpg"),
    "Alibaug": P("alibaug-coastal-villa.jpg"),
    "Bengaluru": P("in-bengaluru3.jpg"),
    "Coorg": P("coorg-coffee-estate.jpg"),
    "Darjeeling": P("in-darjeeling.jpg"),
    "Gangtok": P("in-gangtok.jpg"),
    "Goa": P("in-goa_palolem.jpg"),
    "Hyderabad": P("in-hyd_falaknuma.jpg"),
    "Jaipur": P("in-jaipur2.jpg"),
    "Kochi": P("in-kochi4.jpg"),
    "Leh": P("in-leh2.jpg"),
    "Lonavala": P("in-lonavala_khandala.jpg"),
    "Manali": P("manali-himachal-chalet.jpg"),
    "Mumbai": P("in-mumbai.jpg"),
    "Munnar": P("munnar-tea-resort.jpg"),
    "Mussoorie": P("in-mussoorie_kempty.jpg"),
    "New Delhi": P("in-delhi3.jpg"),
    "Ooty": P("in-ooty_coonoor.jpg"),
    "Pondicherry": P("pondicherry-french-villa.jpg"),
    "Rishikesh": P("rishikesh-ganga-retreat.jpg"),
    "Shimla": P("in-shimla2.jpg"),
    "Srinagar": P("in-srinagar.jpg"),
    "Udaipur": P("udaipur-lake-haveli.jpg"),
    "Varanasi": P("in-varanasi_ghats.jpg"),
};

// City-matched stay photo pools (primary + regional Indian hospitality & landscape photography)
export const CITY_STAY_POOLS = {
    "Agra": [
        P("in-agra_yamuna.jpg"),
        P("in-agra_fatehpur.jpg"),
        P("in-agra_taj.jpg"),
        P("in-heritage3.jpg"),
        P("in-heritage7.jpg"),
        P("in-khajuraho_garden.jpg"),
    ],
    "Alibaug": [
        P("alibaug-coastal-villa.jpg"),
        P("in-goa_agonda.jpg"),
        P("in-goa_arambol.jpg"),
        P("in-lonavala_pawna.jpg"),
        P("in-mumbai2.jpg"),
    ],
    "Bengaluru": [
        P("in-blr_vidhana.jpg"),
        P("in-blr_glasshouse.jpg"),
        P("in-bengaluru3.jpg"),
        P("in-mysore_palace.jpg"),
        P("coorg-mist-cabin.jpg"),
    ],
    "Coorg": [
        P("coorg-mist-cabin.jpg"),
        P("in-coorg_kodagu.jpg"),
        P("coorg-coffee-estate.jpg"),
        P("in-ooty.jpg"),
        P("in-munnar_valley.jpg"),
    ],
    "Darjeeling": [
        P("in-darjeeling_hills.jpg"),
        P("in-darjeeling_kanchenjunga.jpg"),
        P("in-darjeeling3.jpg"),
        P("in-darjeeling.jpg"),
        P("in-gangtok_pelling.jpg"),
    ],
    "Gangtok": [
        P("in-gangtok_sikkim.jpg"),
        P("in-gangtok2.jpg"),
        P("in-gangtok3.jpg"),
        P("in-gangtok_pelling.jpg"),
        P("in-gangtok.jpg"),
    ],
    "Goa": [
        P("in-goa_agonda.jpg"),
        P("in-goa3.jpg"),
        P("in-goa_arambol.jpg"),
        P("in-goa_palolem.jpg"),
        P("alibaug-coastal-villa.jpg"),
    ],
    "Hyderabad": [
        P("in-hyd_chowmahalla.jpg"),
        P("in-hyd_golconda.jpg"),
        P("in-hyd_hussain.jpg"),
        P("in-hyd_falaknuma.jpg"),
        P("in-heritage7.jpg"),
    ],
    "Jaipur": [
        P("in-jaipur.jpg"),
        P("in-jaipur_jalmahal.jpg"),
        P("in-jaipur_nahargarh.jpg"),
        P("in-jaipur3.jpg"),
        P("in-jaipur_amer_lake.jpg"),
        P("in-jodhpur_mehrangarh.jpg"),
    ],
    "Kochi": [
        P("in-kochi_alleppey.jpg"),
        P("in-kochi_kumarakom.jpg"),
        P("in-kochi_varkala.jpg"),
        P("in-kochi4.jpg"),
        P("in-munnar_mattupetty.jpg"),
    ],
    "Leh": [
        P("leh-ladakh-stay.jpg"),
        P("in-leh.jpg"),
        P("in-leh_nubra.jpg"),
        P("in-leh_zanskar.jpg"),
        P("in-leh4.jpg"),
        P("in-leh2.jpg"),
    ],
    "Lonavala": [
        P("in-lonavala_pawna.jpg"),
        P("in-lonavala_khandala.jpg"),
        P("in-ooty_lake.jpg"),
        P("in-coorg_kodagu.jpg"),
        P("in-munnar_valley.jpg"),
    ],
    "Manali": [
        P("himalayas-cedar-chalet.jpg"),
        P("in-manali.jpg"),
        P("in-manali_beas.jpg"),
        P("in-manali_kullu.jpg"),
        P("in-manali_solang.jpg"),
        P("manali-himachal-chalet.jpg"),
    ],
    "Mumbai": [
        P("in-mumbai2.jpg"),
        P("in-mumbai3.jpg"),
        P("in-mumbai.jpg"),
        P("alibaug-coastal-villa.jpg"),
        P("in-goa3.jpg"),
    ],
    "Munnar": [
        P("in-munnar.jpg"),
        P("in-munnar_mattupetty.jpg"),
        P("in-munnar_valley.jpg"),
        P("munnar-tea-resort.jpg"),
        P("in-ooty_coonoor.jpg"),
    ],
    "Mussoorie": [
        P("in-mussoorie.jpg"),
        P("in-mussoorie_landour.jpg"),
        P("in-mussoorie_kempty.jpg"),
        P("in-shimla_hills.jpg"),
        P("himalayas-cedar-chalet.jpg"),
    ],
    "New Delhi": [
        P("in-delhi_lodhi.jpg"),
        P("in-delhi_lotus.jpg"),
        P("in-delhi_rashtrapati.jpg"),
        P("in-delhi3.jpg"),
        P("in-heritage3.jpg"),
    ],
    "Ooty": [
        P("in-ooty.jpg"),
        P("in-ooty_lake.jpg"),
        P("in-ooty_coonoor.jpg"),
        P("in-munnar.jpg"),
        P("coorg-mist-cabin.jpg"),
    ],
    "Pondicherry": [
        P("in-pondy_street.jpg"),
        P("in-pondy_auroville.jpg"),
        P("in-pondy_beach.jpg"),
        P("pondicherry-french-villa.jpg"),
        P("in-goa3.jpg"),
    ],
    "Rishikesh": [
        P("in-rishikesh_jhula.jpg"),
        P("in-rishikesh_ramjhula.jpg"),
        P("rishikesh-ganga-retreat.jpg"),
        P("in-mussoorie_landour.jpg"),
        P("in-manali_beas.jpg"),
    ],
    "Shimla": [
        P("in-shimla_christ.jpg"),
        P("in-shimla_hills.jpg"),
        P("in-shimla2.jpg"),
        P("in-mussoorie.jpg"),
        P("in-manali_kullu.jpg"),
    ],
    "Srinagar": [
        P("srinagar-kashmir-stay.jpg"),
        P("in-srinagar_gulmarg.jpg"),
        P("in-srinagar_pahalgam.jpg"),
        P("in-srinagar2.jpg"),
        P("in-srinagar.jpg"),
    ],
    "Udaipur": [
        P("udaipur-dusk-palace.jpg"),
        P("in-udaipur.jpg"),
        P("in-udaipur2.jpg"),
        P("in-udaipur3.jpg"),
        P("in-jaisalmer_fort.jpg"),
        P("udaipur-lake-haveli.jpg"),
    ],
    "Varanasi": [
        P("in-varanasi_assi.jpg"),
        P("in-varanasi_boats.jpg"),
        P("in-varanasi_ghats.jpg"),
        P("in-heritage7.jpg"),
        P("in-khajuraho_garden.jpg"),
    ],
};

// Complete master list of all 101 verified local Indian photos (for guaranteed unique fallback)
export const ALL_INDIA_PHOTOS = [
    ...new Set([
        ...Object.values(CITY_STAY_POOLS).flat(),
        ...Object.values(CITY_DESTINATION_HERO),
        ...Object.values(HOME_EDITORIAL_PHOTOS),
        P("in-heritage3.jpg"),
        P("in-heritage7.jpg"),
        P("in-jaisalmer_fort.jpg"),
        P("in-jodhpur_mehrangarh.jpg"),
        P("in-khajuraho_garden.jpg"),
        P("in-mysore_palace.jpg"),
    ]),
];

export function getCityDestinationHero(city) {
    if (!city) return P("in-goa_palolem.jpg");
    const direct = CITY_DESTINATION_HERO[city];
    if (direct) return direct;
    const lower = String(city).trim().toLowerCase();
    for (const [k, v] of Object.entries(CITY_DESTINATION_HERO)) {
        if (k.toLowerCase() === lower) return v;
    }
    return P("in-goa_palolem.jpg");
}

export function getCityStayPool(city) {
    if (!city) return ALL_INDIA_PHOTOS;
    if (CITY_STAY_POOLS[city]) return CITY_STAY_POOLS[city];
    const lower = String(city).trim().toLowerCase();
    for (const [k, v] of Object.entries(CITY_STAY_POOLS)) {
        if (k.toLowerCase() === lower) return v;
    }
    return ALL_INDIA_PHOTOS;
}

// ============================================================================
// DEDICATED INDIAN ROOM INTERIOR PHOTO CATALOG (21 visually verified photos)
// All files live under public/images/rooms/ (960px wide, ~80-195 KB JPGs).
// Strictly separate from exterior property cover photos so room galleries
// always show authentic Indian room interiors and never repeat on a stay page.
// ============================================================================

const R = (name) => `/images/rooms/${name}`;

// 1-to-1 primary interior photo for all 18 room categories
export const ROOM_TYPE_PHOTOS = {
    // Hotel
    "Superior Queen Room": R("hotel-superior-queen.jpg"),
    "Deluxe King Room": R("hotel-deluxe-king.jpg"),
    "Executive Suite": R("hotel-executive-suite.jpg"),

    // Resort
    "Garden Pavilion Room": R("resort-garden-pavilion.jpg"),
    "Poolside Luxury Suite": R("resort-poolside-suite.jpg"),
    "Signature Ocean/Valley Villa": R("resort-signature-villa.jpg"),

    // Hostel
    "6-Bed Mixed Dorm": R("hostel-mixed-dorm.jpg"),
    "4-Bed Female Dorm": R("hostel-female-dorm.jpg"),
    "Private En-Suite Room": R("hostel-private-room.jpg"),

    // Guesthouse
    "Standard Cozy Room": R("guesthouse-standard-cozy.jpg"),
    "Balcony Heritage Room": R("guesthouse-balcony-heritage.jpg"),
    "Family Attic Suite": R("guesthouse-family-attic.jpg"),

    // Villa
    "Master Pool-View Suite": R("villa-master-poolview.jpg"),
    "2-Bedroom Garden Wing": R("villa-garden-wing.jpg"),
    "Entire Private Villa": R("villa-entire-private.jpg"),

    // Apartment
    "Minimalist Studio Suite": R("apartment-minimalist-studio.jpg"),
    "1-Bedroom Designer Loft": R("apartment-designer-loft.jpg"),
    "2-Bedroom Penthouse Flat": R("apartment-penthouse-flat.jpg"),
};

// Extra interior detail shots (used as secondary photos so rooms on the same stay never overlap)
export const ROOM_EXTRA_INTERIOR_PHOTOS = [
    R("room-detail-luxury-king.jpg"),
    R("room-detail-sunlit-stay.jpg"),
    R("room-detail-warm-suite.jpg"),
];

// Master list of all 21 unique verified room interior photos
export const ALL_ROOM_INTERIOR_PHOTOS = [
    ...Object.values(ROOM_TYPE_PHOTOS),
    ...ROOM_EXTRA_INTERIOR_PHOTOS,
];

// Preferred secondary interior photos grouped by property type so thumbnails match the stay's aesthetic
const SECONDARY_BY_PROPERTY_TYPE = {
    hotel: [
        R("room-detail-luxury-king.jpg"),
        R("room-detail-sunlit-stay.jpg"),
        R("room-detail-warm-suite.jpg"),
        R("apartment-penthouse-flat.jpg"),
        R("guesthouse-family-attic.jpg"),
        R("apartment-designer-loft.jpg"),
    ],
    resort: [
        R("villa-master-poolview.jpg"),
        R("villa-entire-private.jpg"),
        R("room-detail-warm-suite.jpg"),
        R("room-detail-luxury-king.jpg"),
        R("villa-garden-wing.jpg"),
        R("guesthouse-balcony-heritage.jpg"),
    ],
    hostel: [
        R("room-detail-sunlit-stay.jpg"),
        R("guesthouse-standard-cozy.jpg"),
        R("apartment-minimalist-studio.jpg"),
        R("room-detail-warm-suite.jpg"),
        R("guesthouse-family-attic.jpg"),
        R("hotel-superior-queen.jpg"),
    ],
    guesthouse: [
        R("room-detail-warm-suite.jpg"),
        R("room-detail-sunlit-stay.jpg"),
        R("hotel-superior-queen.jpg"),
        R("villa-garden-wing.jpg"),
        R("hostel-private-room.jpg"),
        R("resort-garden-pavilion.jpg"),
    ],
    villa: [
        R("resort-poolside-suite.jpg"),
        R("resort-signature-villa.jpg"),
        R("resort-garden-pavilion.jpg"),
        R("room-detail-luxury-king.jpg"),
        R("room-detail-warm-suite.jpg"),
        R("guesthouse-balcony-heritage.jpg"),
    ],
    apartment: [
        R("room-detail-sunlit-stay.jpg"),
        R("room-detail-luxury-king.jpg"),
        R("room-detail-warm-suite.jpg"),
        R("hotel-executive-suite.jpg"),
        R("hotel-deluxe-king.jpg"),
        R("hostel-private-room.jpg"),
    ],
};

function simpleHash(text) {
    const str = String(text || "");
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return hash;
}

export function getPrimaryRoomPhoto(roomType) {
    if (!roomType) return ALL_ROOM_INTERIOR_PHOTOS[0];
    if (ROOM_TYPE_PHOTOS[roomType]) return ROOM_TYPE_PHOTOS[roomType];
    const lower = String(roomType).trim().toLowerCase();
    for (const [k, v] of Object.entries(ROOM_TYPE_PHOTOS)) {
        if (k.toLowerCase() === lower) return v;
    }
    // Keyword-based match for custom host room names
    if (lower.includes("female") && lower.includes("dorm")) return ROOM_TYPE_PHOTOS["4-Bed Female Dorm"];
    if (lower.includes("dorm") || lower.includes("bunk")) return ROOM_TYPE_PHOTOS["6-Bed Mixed Dorm"];
    if (lower.includes("penthouse")) return ROOM_TYPE_PHOTOS["2-Bedroom Penthouse Flat"];
    if (lower.includes("loft")) return ROOM_TYPE_PHOTOS["1-Bedroom Designer Loft"];
    if (lower.includes("studio")) return ROOM_TYPE_PHOTOS["Minimalist Studio Suite"];
    if (lower.includes("pool")) return ROOM_TYPE_PHOTOS["Poolside Luxury Suite"];
    if (lower.includes("villa")) return ROOM_TYPE_PHOTOS["Entire Private Villa"];
    if (lower.includes("balcony") || lower.includes("heritage")) return ROOM_TYPE_PHOTOS["Balcony Heritage Room"];
    if (lower.includes("family") || lower.includes("attic")) return ROOM_TYPE_PHOTOS["Family Attic Suite"];
    if (lower.includes("executive") || lower.includes("suite")) return ROOM_TYPE_PHOTOS["Executive Suite"];
    if (lower.includes("king") || lower.includes("deluxe")) return ROOM_TYPE_PHOTOS["Deluxe King Room"];
    if (lower.includes("garden")) return ROOM_TYPE_PHOTOS["Garden Pavilion Room"];
    if (lower.includes("queen") || lower.includes("superior")) return ROOM_TYPE_PHOTOS["Superior Queen Room"];
    return ALL_ROOM_INTERIOR_PHOTOS[simpleHash(lower) % ALL_ROOM_INTERIOR_PHOTOS.length];
}

// Assigns 2 unique Indian room interior photos per room for a property:
// - Every room gets its exact category-matched primary interior photo.
// - Every secondary photo is unique across ALL rooms of the same property.
export function pickRoomPhotosForProperty(rooms, propertyType = "", seedKey = "") {
    const usedOnProperty = new Set();
    const primaries = [];

    // Pass 1: Reserve each room's primary category-matched interior photo first
    for (let i = 0; i < rooms.length; i++) {
        const room = rooms[i];
        const roomType = room.ROOM_TYPE || room.type || "";
        let primary = getPrimaryRoomPhoto(roomType);

        if (usedOnProperty.has(primary)) {
            const offset = simpleHash(`${seedKey}:${room.ID || i}`);
            for (let step = 0; step < ALL_ROOM_INTERIOR_PHOTOS.length; step++) {
                const cand = ALL_ROOM_INTERIOR_PHOTOS[(offset + step) % ALL_ROOM_INTERIOR_PHOTOS.length];
                if (!usedOnProperty.has(cand)) {
                    primary = cand;
                    break;
                }
            }
        }
        usedOnProperty.add(primary);
        primaries.push(primary);
    }

    // Pass 2: Pick a distinct, aesthetic-matched secondary interior photo for each room
    const typeKey = String(propertyType || "").trim().toLowerCase();
    const preferredPool = SECONDARY_BY_PROPERTY_TYPE[typeKey] || ROOM_EXTRA_INTERIOR_PHOTOS;
    const baseOffset = simpleHash(seedKey || typeKey);

    return rooms.map((room, i) => {
        const primary = primaries[i];
        let secondary = null;

        // Try preferred pool first (rotated deterministically per property so stays vary)
        for (let step = 0; step < preferredPool.length; step++) {
            const cand = preferredPool[(baseOffset + i + step) % preferredPool.length];
            if (!usedOnProperty.has(cand)) {
                secondary = cand;
                break;
            }
        }

        // Fallback to any remaining unused room interior photo
        if (!secondary) {
            for (let step = 0; step < ALL_ROOM_INTERIOR_PHOTOS.length; step++) {
                const cand = ALL_ROOM_INTERIOR_PHOTOS[(baseOffset + i * 3 + step) % ALL_ROOM_INTERIOR_PHOTOS.length];
                if (!usedOnProperty.has(cand)) {
                    secondary = cand;
                    break;
                }
            }
        }

        if (secondary) {
            usedOnProperty.add(secondary);
            return [primary, secondary];
        }
        return [primary];
    });
}
