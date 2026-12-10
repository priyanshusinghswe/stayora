// Generates a modern single-page A4 Booking Voucher PDF in memory (zero temp disk writes)
// featuring Stayora's Cool Coastal Blue & Crisp White Pass design + offline QR code.

import PDFDocument from "pdfkit";
import QRCode from "qrcode";

const COLORS = {
    white: "#ffffff",
    coolSurface: "#f4f7fb",
    coolSurfaceAlt: "#f8fafc",
    ink: "#0f172a",
    inkSecondary: "#334155",
    inkMuted: "#64748b",
    brand: "#1b4d7e",
    brandTint: "#e0f2fe",
    brandSky: "#bae6fd",
    border: "#e2e8f0",
    borderSoft: "#edf2f7",
    emerald: "#059669",
    emeraldTint: "#ecfdf5",
};

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function buildShortBookingRef(bookingId) {
    const clean = String(bookingId || "")
        .replace(/[^a-zA-Z0-9]/g, "")
        .slice(0, 8)
        .toUpperCase();
    return clean ? `STY-${clean}` : "STY-BOOKING";
}

function parseIsoDateParts(dateStr) {
    const raw = String(dateStr || "").trim();
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) {
        return {
            dayMonth: raw || "-",
            weekdayYear: "",
            full: raw || "-",
        };
    }
    const year = Number(match[1]);
    const monthIdx = Number(match[2]) - 1;
    const day = Number(match[3]);
    const dt = new Date(Date.UTC(year, monthIdx, day));
    const month = MONTHS_SHORT[dt.getUTCMonth()] || "";
    const weekday = WEEKDAYS_SHORT[dt.getUTCDay()] || "";
    return {
        dayMonth: `${day} ${month}`,
        weekdayYear: `${weekday}, ${year}`,
        full: `${day} ${month} ${year}`,
    };
}

function formatTodayDisplay() {
    const now = new Date();
    return `${now.getDate()} ${MONTHS_SHORT[now.getMonth()]} ${now.getFullYear()}`;
}

function formatInrWhole(amount) {
    const num = Number(amount || 0);
    if (!Number.isFinite(num)) {
        return "INR 0";
    }
    const hasFraction = Math.abs(num - Math.round(num)) > 0.001;
    const formatted = num.toLocaleString("en-IN", {
        minimumFractionDigits: hasFraction ? 2 : 0,
        maximumFractionDigits: hasFraction ? 2 : 0,
    });
    return `INR ${formatted}`;
}

function formatPropertyTypeLabel(propertyType) {
    const raw = String(propertyType || "").trim();
    if (!raw) return "Verified Stay";
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

function cleanPolicyCopy(policy) {
    const raw = String(
        policy || "Flexible: Free cancellation up to 24 hours before check-in."
    )
        .replace(/\s*[—–]\s*/g, ": ")
        .replace(/\s+-\s+/g, ": ")
        .trim();
    const ended = /[.!?]$/.test(raw) ? raw : `${raw}.`;
    return `${ended} Locked at the time of booking.`;
}

function sanitizePdfText(value, fallback = "-") {
    const str = String(value ?? "")
        .replace(/[\r\n\t]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    return str || fallback;
}

function formatPdfPaymentSummary(paymentMethod) {
    switch (paymentMethod) {
        case "upi":
            return { isPaid: true, pillText: "Paid Online · UPI", qrLabel: "Paid online", totalLabel: "Total Paid (INR)" };
        case "card":
            return { isPaid: true, pillText: "Paid Online · Card", qrLabel: "Paid online", totalLabel: "Total Paid (INR)" };
        case "net_banking":
            return { isPaid: true, pillText: "Paid Online · Net Banking", qrLabel: "Paid online", totalLabel: "Total Paid (INR)" };
        case "wallet":
            return { isPaid: true, pillText: "Paid Online · Wallet", qrLabel: "Paid online", totalLabel: "Total Paid (INR)" };
        case "razorpay":
            return { isPaid: true, pillText: "Paid Online · Razorpay", qrLabel: "Paid online", totalLabel: "Total Paid (INR)" };
        default:
            return { isPaid: false, pillText: "Pay at Property", qrLabel: "Pay at property", totalLabel: "Total Due (INR)" };
    }
}

function buildVerificationQrText(info) {
    const lines = [
        "STAYORA CONFIRMED",
        `Ref: ${info.shortRef}`,
        `Guest: ${info.guestName}`,
        `Property: ${info.hotelName}`,
        `Room: ${info.roomType} (${info.roomsLabel})`,
        `Guests: ${info.guestsCount}`,
        `Check-in: ${info.checkIn.full} (${info.checkInTime})`,
        `Check-out: ${info.checkOut.full} (${info.checkOutTime})`,
        `Stay: ${info.nightsLabel}`,
        `Total: ${info.totalFormatted} (${info.qrPaymentLabel})`,
    ];
    return lines.join("\n");
}

function drawBrandMark(doc, x, y, width, color) {
    const scale = width / 44;
    doc.save();
    doc.translate(x, y);
    doc.scale(scale);
    doc.fillColor(color);
    doc.path("M9.6 30.8C9.9 21.4 13.1 14.4 18.8 11.1C15.2 15.2 13.4 21.7 13.2 30.8H9.6Z").fill();
    doc.path("M18.6 11.1C13.5 8.6 8.2 9.7 5 13.7C9.2 11.9 13.8 11.8 18 13Z").fill();
    doc.path("M18.3 11.1C20.2 7.4 23 6.9 25.5 8.3C22.8 8.7 20.5 10.1 18.8 12.6Z").fill();
    doc.path("M34.4 30.8C34.1 21.4 30.9 14.4 25.2 11.1C28.8 15.2 30.6 21.7 30.8 30.8H34.4Z").fill();
    doc.path("M25.4 11.1C30.5 8.6 35.8 9.7 39 13.7C34.8 11.9 30.2 11.8 26 13Z").fill();
    doc.path("M25.7 11.1C23.8 7.4 21 6.9 18.5 8.3C21.2 8.7 23.5 10.1 25.2 12.6Z").fill();
    doc.circle(22, 21.8, 3.6).fill();
    doc.roundedRect(7.5, 31.5, 29, 2.6, 1.3).fill();
    doc.restore();
}

function drawKeyValueRow(doc, { x, y, width, label, value, valueFont = "Helvetica", valueColor = COLORS.ink, divider = true, labelRatio = 0.42 }) {
    const labelWidth = Math.round(width * labelRatio);
    const valueWidth = width - labelWidth - 8;

    doc.font("Helvetica").fontSize(8.5).fillColor(COLORS.inkMuted);
    const labelHeight = doc.heightOfString(label, { width: labelWidth });
    doc.text(label, x, y, { width: labelWidth });

    doc.font(valueFont).fontSize(8.5).fillColor(valueColor);
    const valHeight = doc.heightOfString(value, { width: valueWidth });
    doc.text(value, x + labelWidth + 8, y, { width: valueWidth, align: "right" });

    const rowBottom = y + Math.max(13, labelHeight, valHeight) + 6;
    if (divider) {
        doc.save()
            .moveTo(x, rowBottom)
            .lineTo(x + width, rowBottom)
            .lineWidth(0.5)
            .strokeColor(COLORS.borderSoft)
            .stroke()
            .restore();
    }
    return rowBottom + 7;
}

/**
 * Builds a single-page modern A4 Stay Voucher PDF as a Buffer.
 * @param {object} booking
 * @returns {Promise<Buffer>}
 */
export async function generateBookingConfirmationPdf(booking) {
    const bookingId = sanitizePdfText(booking.bookingId, "N/A");
    const shortRef = buildShortBookingRef(bookingId);
    const hotelName = sanitizePdfText(booking.hotelName, "Stayora Property");
    const address = sanitizePdfText(booking.address, "");
    const roomType = sanitizePdfText(booking.roomType, "Standard Room");
    const roomsCount = Math.max(1, Number(booking.roomsCount || 1));
    const guestsCount = Math.max(1, Number(booking.guests || 1));
    const checkIn = parseIsoDateParts(booking.checkIn);
    const checkOut = parseIsoDateParts(booking.checkOut);
    const checkInTime = sanitizePdfText(booking.checkInTime, "12:00 PM");
    const checkOutTime = sanitizePdfText(booking.checkOutTime, "11:00 AM");
    const guestName = sanitizePdfText(booking.guestName, "Stayora Guest");
    const guestEmail = sanitizePdfText(booking.guestEmail, "-");
    const hostName = sanitizePdfText(booking.hostName, "Stayora Host");
    const hostEmail = sanitizePdfText(booking.hostEmail, process.env.SUPPORT_EMAIL || "support@bookstayora.in");
    const supportEmail = sanitizePdfText(process.env.SUPPORT_EMAIL, "support@bookstayora.in");
    const orderRef = sanitizePdfText(booking.orderRef, shortRef);
    const paymentId = sanitizePdfText(booking.paymentId, "");
    const paymentMeta = formatPdfPaymentSummary(booking.paymentMethod);
    const issuedOn = sanitizePdfText(booking.issuedOn, formatTodayDisplay());
    const policyCopy = cleanPolicyCopy(booking.cancellationPolicy);

    let nights = Number(booking.nights || 0);
    if (!Number.isFinite(nights) || nights < 1) {
        const d1 = new Date(`${booking.checkIn}T00:00:00Z`);
        const d2 = new Date(`${booking.checkOut}T00:00:00Z`);
        const diff = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
        nights = Number.isFinite(diff) && diff > 0 ? diff : 1;
    }

    const totalNum = Number(booking.totalPrice || 0);
    const totalFormatted = formatInrWhole(totalNum);
    const derivedRate =
        Number.isFinite(Number(booking.pricePerNight)) && Number(booking.pricePerNight) > 0
            ? Number(booking.pricePerNight)
            : Math.round(totalNum / (nights * roomsCount));

    const roomsLabel = `${roomsCount} ${roomsCount === 1 ? "Room" : "Rooms"}`;
    const nightsLabel = `${nights} ${nights === 1 ? "Night" : "Nights"}`;
    const guestsLabel = `${guestsCount} ${guestsCount === 1 ? "Guest" : "Guests"}`;
    const typeLabel = formatPropertyTypeLabel(booking.propertyType);
    const cityLabel = sanitizePdfText(booking.city, "");
    const locationBadge = cityLabel ? `${typeLabel} in ${cityLabel}` : typeLabel;

    const qrText = buildVerificationQrText({
        shortRef,
        guestName,
        hotelName,
        roomType,
        roomsLabel,
        guestsCount,
        checkIn,
        checkOut,
        checkInTime,
        checkOutTime,
        nightsLabel,
        totalFormatted,
        qrPaymentLabel: paymentMeta.qrLabel,
    });

    const qrBuffer = await QRCode.toBuffer(qrText, {
        errorCorrectionLevel: "M",
        margin: 1,
        width: 240,
        color: {
            dark: COLORS.ink,
            light: COLORS.white,
        },
    });

    return await new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: "A4",
            margins: { top: 32, bottom: 24, left: 36, right: 36 },
            info: {
                Title: `Stayora Stay Voucher - ${shortRef}`,
                Author: "Stayora",
                Subject: `Stay Voucher for ${hotelName}`,
                Creator: "Stayora",
            },
        });

        const chunks = [];
        doc.on("data", (chunk) => chunks.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);

        const pageW = doc.page.width;
        const pageH = doc.page.height;
        const left = 36;
        const right = pageW - 36;
        const contentW = right - left;

        // Crisp pure white canvas
        doc.rect(0, 0, pageW, pageH).fill(COLORS.white);

        // 1. Modern Coastal Blue Header Banner
        let y = 32;
        const headerH = 68;
        doc.roundedRect(left, y, contentW, headerH, 10).fill(COLORS.brand);

        drawBrandMark(doc, left + 18, y + 19, 28, COLORS.white);
        doc.font("Helvetica-Bold").fontSize(17).fillColor(COLORS.white);
        doc.text("Stayora", left + 54, y + 17, { lineBreak: false });
        doc.font("Helvetica").fontSize(8.5).fillColor(COLORS.brandSky);
        doc.text("bookstayora.in", left + 54, y + 38, { lineBreak: false });

        // Status pill + Reference on right of banner
        const pillText = "Confirmed";
        doc.font("Helvetica-Bold").fontSize(8);
        const pillW = doc.widthOfString(pillText) + 22;
        const pillX = right - 18 - pillW;
        const pillY = y + 14;
        doc.roundedRect(pillX, pillY, pillW, 18, 9).fill(COLORS.emeraldTint);
        doc.circle(pillX + 9, pillY + 9, 2.5).fill(COLORS.emerald);
        doc.fillColor(COLORS.emerald).text(pillText, pillX + 15, pillY + 5, { lineBreak: false });

        doc.font("Courier-Bold").fontSize(9.5).fillColor(COLORS.white);
        doc.text(`Ref: ${shortRef}`, left, y + 40, { width: contentW - 18, align: "right" });

        // 2. Hero Stay & Check-in/out Timeline Panel
        y += headerH + 16;
        const heroTop = y;
        const heroPad = 18;
        const heroLeftW = 248;
        const heroRightX = left + heroLeftW + 20;
        const heroRightW = right - heroRightX - heroPad;

        // Measure left text height first so background card wraps neatly
        let measureLeftY = heroTop + heroPad;
        doc.font("Helvetica-Bold").fontSize(8.5);
        measureLeftY += 20;
        doc.font("Helvetica-Bold").fontSize(17);
        measureLeftY += doc.heightOfString(hotelName, { width: heroLeftW - heroPad }) + 6;
        if (address) {
            doc.font("Helvetica").fontSize(8.5);
            measureLeftY += doc.heightOfString(address, { width: heroLeftW - heroPad }) + 8;
        }
        measureLeftY += 34;

        const heroH = Math.max(128, measureLeftY - heroTop + 12);
        doc.roundedRect(left, heroTop, contentW, heroH, 10)
            .fillAndStroke(COLORS.coolSurface, COLORS.border);

        let leftY = heroTop + heroPad;
        doc.font("Helvetica-Bold").fontSize(8);
        const catW = doc.widthOfString(locationBadge) + 14;
        doc.roundedRect(left + heroPad, leftY, catW, 16, 4).fill(COLORS.brandTint);
        doc.fillColor(COLORS.brand).text(locationBadge, left + heroPad + 7, leftY + 4.5, { lineBreak: false });
        leftY += 22;

        doc.font("Helvetica-Bold").fontSize(16.5).fillColor(COLORS.ink);
        doc.text(hotelName, left + heroPad, leftY, { width: heroLeftW - heroPad, lineGap: 1.5 });
        leftY = doc.y + 5;

        if (address) {
            doc.font("Helvetica").fontSize(8.5).fillColor(COLORS.inkMuted);
            doc.text(address, left + heroPad, leftY, { width: heroLeftW - heroPad, lineGap: 1.5 });
            leftY = doc.y + 7;
        }

        doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.inkSecondary);
        doc.text(`${roomType}  ·  ${roomsLabel}, ${guestsLabel}`, left + heroPad, leftY, { width: heroLeftW - heroPad });

        // Right sub-cards: Header row (Stay dates + Nights pill) above non-overlapping Check-in & Check-out cards
        const rightTopY = heroTop + 16;
        doc.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.inkMuted);
        doc.text("Stay dates", heroRightX, rightTopY + 3, { lineBreak: false });

        doc.font("Helvetica-Bold").fontSize(7.5);
        const nightsBadgeW = doc.widthOfString(nightsLabel) + 16;
        const nightsBadgeX = heroRightX + heroRightW - nightsBadgeW;
        doc.roundedRect(nightsBadgeX, rightTopY, nightsBadgeW, 16, 8)
            .fill(COLORS.brandTint);
        doc.fillColor(COLORS.brand).text(nightsLabel, nightsBadgeX, rightTopY + 4.5, {
            width: nightsBadgeW,
            align: "center",
            lineBreak: false,
        });

        const cardGap = 12;
        const dateCardW = Math.floor((heroRightW - cardGap) / 2);
        const dateCardY = rightTopY + 24;
        const dateCardH = heroH - (dateCardY - heroTop) - 16;
        const c1X = heroRightX;
        const c2X = heroRightX + dateCardW + cardGap;

        doc.roundedRect(c1X, dateCardY, dateCardW, dateCardH, 8)
            .fillAndStroke(COLORS.white, COLORS.border);
        doc.roundedRect(c2X, dateCardY, dateCardW, dateCardH, 8)
            .fillAndStroke(COLORS.white, COLORS.border);

        doc.font("Helvetica").fontSize(7.5).fillColor(COLORS.inkMuted);
        doc.text("Check-in", c1X + 10, dateCardY + 10, { width: dateCardW - 20 });
        doc.text("Check-out", c2X + 10, dateCardY + 10, { width: dateCardW - 20 });

        doc.font("Helvetica-Bold").fontSize(14).fillColor(COLORS.ink);
        doc.text(checkIn.dayMonth, c1X + 10, dateCardY + 22, { width: dateCardW - 20 });
        doc.text(checkOut.dayMonth, c2X + 10, dateCardY + 22, { width: dateCardW - 20 });

        doc.font("Helvetica").fontSize(7.5).fillColor(COLORS.inkSecondary);
        doc.text(checkIn.weekdayYear, c1X + 10, dateCardY + 41, { width: dateCardW - 20 });
        doc.text(checkOut.weekdayYear, c2X + 10, dateCardY + 41, { width: dateCardW - 20 });

        doc.font("Helvetica").fontSize(7.5).fillColor(COLORS.inkMuted);
        doc.text(`After ${checkInTime}`, c1X + 10, dateCardY + 53, { width: dateCardW - 20 });
        doc.text(`Before ${checkOutTime}`, c2X + 10, dateCardY + 53, { width: dateCardW - 20 });

        // 3. Two Side-by-Side Modern Bento Cards: Guest & Host | Payment Summary
        y = heroTop + heroH + 16;
        const colGap = 16;
        const colW = Math.floor((contentW - colGap) / 2);
        const rightColX = left + colW + colGap;
        const cardInnerPad = 16;
        const innerW = colW - cardInnerPad * 2;

        // Pre-compute heights to keep both bento cards visually aligned
        const bentoH = paymentId ? 212 : 188;
        doc.roundedRect(left, y, colW, bentoH, 10).fillAndStroke(COLORS.white, COLORS.border);
        doc.roundedRect(rightColX, y, colW, bentoH, 10).fillAndStroke(COLORS.white, COLORS.border);

        // Card Headers
        doc.roundedRect(left, y, colW, 32, 10).fill(COLORS.coolSurfaceAlt);
        doc.rect(left, y + 22, colW, 10).fill(COLORS.coolSurfaceAlt);
        doc.moveTo(left, y + 32).lineTo(left + colW, y + 32).lineWidth(0.6).strokeColor(COLORS.border).stroke();

        doc.roundedRect(rightColX, y, colW, 32, 10).fill(COLORS.coolSurfaceAlt);
        doc.rect(rightColX, y + 22, colW, 10).fill(COLORS.coolSurfaceAlt);
        doc.moveTo(rightColX, y + 32).lineTo(rightColX + colW, y + 32).lineWidth(0.6).strokeColor(COLORS.border).stroke();

        doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.ink);
        doc.text("Guest & Host Details", left + cardInnerPad, y + 11, { lineBreak: false });
        doc.text("Payment Summary", rightColX + cardInnerPad, y + 11, { lineBreak: false });

        // Payment badge on right card header
        doc.font("Helvetica-Bold").fontSize(7.5);
        const pmBadgeW = doc.widthOfString(paymentMeta.pillText) + 14;
        const pmBadgeX = rightColX + colW - cardInnerPad - pmBadgeW;
        doc.roundedRect(pmBadgeX, y + 8, pmBadgeW, 16, 8)
            .fill(paymentMeta.isPaid ? COLORS.emeraldTint : COLORS.brandTint);
        doc.fillColor(paymentMeta.isPaid ? COLORS.emerald : COLORS.brand)
            .text(paymentMeta.pillText, pmBadgeX, y + 12.5, { width: pmBadgeW, align: "center", lineBreak: false });

        // Left Card Rows
        let ly = y + 44;
        ly = drawKeyValueRow(doc, {
            x: left + cardInnerPad, y: ly, width: innerW,
            label: "Guest Name", value: guestName, valueFont: "Helvetica-Bold",
        });
        ly = drawKeyValueRow(doc, {
            x: left + cardInnerPad, y: ly, width: innerW,
            label: "Guest Email", value: guestEmail, valueFont: "Courier",
        });
        ly = drawKeyValueRow(doc, {
            x: left + cardInnerPad, y: ly, width: innerW,
            label: "Host Name", value: hostName, valueFont: "Helvetica-Bold",
        });
        ly = drawKeyValueRow(doc, {
            x: left + cardInnerPad, y: ly, width: innerW,
            label: "Host Email", value: hostEmail, valueFont: "Courier",
        });
        drawKeyValueRow(doc, {
            x: left + cardInnerPad, y: ly, width: innerW,
            label: "Issued On", value: issuedOn, valueFont: "Courier", divider: false,
        });

        // Right Card Rows
        let ry = y + 44;
        const rateLine = `${formatInrWhole(derivedRate)} x ${nights} ${nights === 1 ? "night" : "nights"} x ${roomsCount} ${roomsCount === 1 ? "room" : "rooms"}`;
        ry = drawKeyValueRow(doc, {
            x: rightColX + cardInnerPad, y: ry, width: innerW,
            label: rateLine, value: totalFormatted, valueFont: "Courier", labelRatio: 0.62,
        });
        ry = drawKeyValueRow(doc, {
            x: rightColX + cardInnerPad, y: ry, width: innerW,
            label: "Stayora Platform Fee", value: "INR 0", valueFont: "Courier", valueColor: COLORS.emerald, labelRatio: 0.62,
        });
        ry = drawKeyValueRow(doc, {
            x: rightColX + cardInnerPad, y: ry, width: innerW,
            label: "Order Reference", value: orderRef, valueFont: "Courier", valueColor: COLORS.inkSecondary, divider: Boolean(paymentId), labelRatio: 0.44,
        });
        if (paymentId) {
            drawKeyValueRow(doc, {
                x: rightColX + cardInnerPad, y: ry, width: innerW,
                label: "Transaction ID", value: paymentId, valueFont: "Courier", valueColor: COLORS.inkSecondary, divider: false, labelRatio: 0.44,
            });
        }

        // Highlighted Total Bar pinned cleanly at bottom of Right Card
        const totalBarH = 34;
        const totalBarY = y + bentoH - totalBarH;
        doc.roundedRect(rightColX, totalBarY, colW, totalBarH, 10)
            .fill(COLORS.coolSurface);
        doc.rect(rightColX, totalBarY, colW, 10).fill(COLORS.coolSurface);
        doc.moveTo(rightColX, totalBarY).lineTo(rightColX + colW, totalBarY).lineWidth(0.75).strokeColor(COLORS.border).stroke();

        doc.font("Helvetica-Bold").fontSize(9.5).fillColor(COLORS.ink);
        doc.text(paymentMeta.totalLabel, rightColX + cardInnerPad, totalBarY + 11, { width: 120, lineBreak: false });
        doc.font("Courier-Bold").fontSize(13).fillColor(COLORS.brand);
        doc.text(totalFormatted, rightColX + cardInnerPad, totalBarY + 9.5, { width: innerW, align: "right" });

        // 4. Bottom Section: Policy + Notes (Left) & Quick Check-in QR Pass (Right)
        y = y + bentoH + 18;
        const passH = 148;
        const qrPanelW = 198;
        const notesW = contentW - qrPanelW - 16;

        // Left: Cancellation Policy & Check-in Guidelines
        doc.roundedRect(left, y, notesW, passH, 10).fillAndStroke(COLORS.white, COLORS.border);
        let ny = y + 16;
        doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.ink);
        doc.text("Cancellation Policy", left + 16, ny, { width: notesW - 32 });
        ny += 14;
        doc.font("Helvetica").fontSize(8.5).fillColor(COLORS.inkSecondary);
        doc.text(policyCopy, left + 16, ny, { width: notesW - 32, lineGap: 2.5 });
        ny = doc.y + 12;

        doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.ink);
        doc.text("Check-in Guidelines", left + 16, ny, { width: notesW - 32 });
        ny += 14;
        doc.font("Helvetica").fontSize(8).fillColor(COLORS.inkMuted);
        const bullets = [
            "Carry a valid government photo ID for all guests at check-in.",
            "Early check-in or late check-out is subject to availability.",
            `Need help? Contact ${supportEmail}`,
        ];
        for (const bullet of bullets) {
            doc.circle(left + 19, ny + 3.5, 1.4).fill(COLORS.brand);
            doc.text(bullet, left + 26, ny, { width: notesW - 42, lineGap: 1.5 });
            ny = doc.y + 3;
        }

        // Right: Modern QR Pass Card
        const qrX = right - qrPanelW;
        doc.roundedRect(qrX, y, qrPanelW, passH, 10).fillAndStroke(COLORS.coolSurface, COLORS.border);

        const qrSize = 86;
        const qrFrameX = qrX + (qrPanelW - (qrSize + 14)) / 2;
        const qrFrameY = y + 14;
        doc.roundedRect(qrFrameX, qrFrameY, qrSize + 14, qrSize + 14, 8)
            .fillAndStroke(COLORS.white, COLORS.border);
        doc.image(qrBuffer, qrFrameX + 7, qrFrameY + 7, { width: qrSize, height: qrSize });

        doc.font("Helvetica-Bold").fontSize(8.5).fillColor(COLORS.ink);
        doc.text("Quick Check-in QR Pass", qrX + 12, qrFrameY + qrSize + 20, { width: qrPanelW - 24, align: "center" });
        doc.font("Courier").fontSize(7.5).fillColor(COLORS.inkMuted);
        doc.text(bookingId, qrX + 12, qrFrameY + qrSize + 33, { width: qrPanelW - 24, align: "center" });

        // 5. Clean Minimal Footer
        const footerY = pageH - 56;
        doc.moveTo(left, footerY).lineTo(right, footerY).lineWidth(0.5).strokeColor(COLORS.border).stroke();
        doc.font("Helvetica").fontSize(8).fillColor(COLORS.inkMuted);
        doc.text("Stayora Verified Stay Voucher", left, footerY + 10, { width: contentW / 2, lineBreak: false });
        doc.font("Courier").fontSize(8).fillColor(COLORS.brand);
        doc.text("bookstayora.in", left, footerY + 10, { width: contentW, align: "right", lineBreak: false });

        doc.end();
    });
}
