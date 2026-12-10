import "dotenv/config";
import { buildShortBookingRef, generateBookingConfirmationPdf } from "./bookingPdf.js";

const RESEND_API_URL = "https://api.resend.com/emails";
const DEFAULT_FROM = "Stayora <noreply@bookstayora.in>";
const DEFAULT_SUPPORT_EMAIL = "support@bookstayora.in";

const FONT_DISPLAY =
    "Georgia, 'Newsreader', 'Times New Roman', serif";
const FONT_TEXT =
    "'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const FONT_MONO =
    "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

const TOKENS = {
    primary: "#1b4d7e",
    primaryFocus: "#143b61",
    primaryOnDark: "#7dd3fc",
    ink: "#0f172a",
    bodyOnDark: "#ffffff",
    bodyMuted: "#cbd5e1",
    inkMuted80: "#334155",
    inkMuted48: "#64748b",
    dividerSoft: "#eef2f7",
    hairline: "#e2e8f0",
    canvas: "#ffffff",
    canvasParchment: "#f4f7fb",
    surfacePearl: "#f8fafc",
    surfaceNav: "#1b4d7e",
    surfaceTile1: "#0f172a",
    surfaceTileBorder: "#1e293b",
    surfaceTile2: "#1e293b",
    surfaceTile3: "#0f172a",
    surfaceBlack: "#1b4d7e",
    onPrimary: "#ffffff",
    onDark: "#ffffff",
    goldSoft: "#e0f2fe",
    emerald: "#059669",
    emeraldSoft: "#ecfdf5",
};

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function sanitizeHeaderText(value) {
    return String(value ?? "").replace(/[\r\n]+/g, " ").trim();
}

function getSupportEmail() {
    return process.env.SUPPORT_EMAIL || DEFAULT_SUPPORT_EMAIL;
}

function renderEyebrow(text, onDark = false) {
    const color = onDark ? TOKENS.primaryOnDark : TOKENS.primary;
    return `
        <p style="margin: 0 0 12px; font-family: ${FONT_MONO}; font-size: 12px; font-weight: 500; line-height: 16px; letter-spacing: 0.02em; color: ${color};">
            ${escapeHtml(text)}
        </p>
    `;
}

function renderPrimaryPill(href, label, align = "center") {
    const marginStyle = align === "left" ? "margin: 0;" : "margin: 0 auto;";
    return `
        <table role="presentation" border="0" cellspacing="0" cellpadding="0" style="${marginStyle}">
            <tr>
                <td align="center" style="border-radius: 8px; background-color: ${TOKENS.primary};">
                    <a href="${href}" target="_blank" rel="noopener noreferrer" style="display: inline-block; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 500; line-height: 20px; letter-spacing: 0; color: ${TOKENS.onPrimary}; text-decoration: none; padding: 12px 24px; border-radius: 8px;">
                        ${escapeHtml(label)}
                    </a>
                </td>
            </tr>
        </table>
    `;
}

function renderUtilityCard({ sectionTitle = "", rows = [] }) {
    const visibleRows = rows.filter(Boolean);
    const renderedRows = visibleRows
        .map((row, idx) => {
            const isLast = idx === visibleRows.length - 1;
            const isEmphasis = Boolean(row.emphasis);
            const borderTop = row.dividerTop ? `border-top: 1px solid ${TOKENS.hairline};` : "";
            const borderBottom =
                !isLast && !visibleRows[idx + 1]?.dividerTop
                    ? `border-bottom: 1px solid ${TOKENS.dividerSoft};`
                    : "";
            const padding = isEmphasis ? "16px 24px" : "12px 24px";
            const labelColor = isEmphasis ? TOKENS.ink : TOKENS.inkMuted48;
            const labelWeight = isEmphasis ? "500" : "400";
            const labelSize = isEmphasis ? "15px" : "14px";
            const valueColor = row.valueColor || TOKENS.ink;
            const valueWeight = isEmphasis ? "600" : row.valueWeight || "400";
            const valueSize = isEmphasis ? "16px" : "14px";
            const valueFont = row.mono ? FONT_MONO : FONT_TEXT;

            return `
                <tr>
                    <td style="padding: ${padding}; ${borderTop} ${borderBottom} font-family: ${FONT_TEXT}; font-size: ${labelSize}; font-weight: ${labelWeight}; line-height: 20px; letter-spacing: 0; color: ${labelColor}; vertical-align: top;">
                        ${row.label}
                    </td>
                    <td align="right" style="padding: ${padding}; ${borderTop} ${borderBottom} font-family: ${valueFont}; font-size: ${valueSize}; font-weight: ${valueWeight}; line-height: 20px; letter-spacing: 0; color: ${valueColor}; font-variant-numeric: tabular-nums; vertical-align: top;">
                        ${row.value}
                    </td>
                </tr>
            `;
        })
        .join("");

    return `
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: ${TOKENS.canvas}; border: 1px solid ${TOKENS.hairline}; border-radius: 12px; border-collapse: separate; overflow: hidden;">
            ${sectionTitle ? `
            <tr>
                <td colspan="2" style="padding: 16px 24px 12px; border-bottom: 1px solid ${TOKENS.dividerSoft}; font-family: ${FONT_MONO}; font-size: 12px; font-weight: 500; line-height: 16px; letter-spacing: 0.02em; color: ${TOKENS.inkMuted48};">
                    ${escapeHtml(sectionTitle)}
                </td>
            </tr>
            ` : ""}
            ${renderedRows}
        </table>
    `;
}

function renderUtilityNoteCard({ title = "", bodyHtml }) {
    return `
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: ${TOKENS.canvas}; border: 1px solid ${TOKENS.hairline}; border-radius: 12px; border-collapse: separate;">
            <tr>
                <td style="padding: 20px 24px; text-align: left;">
                    ${title ? `
                    <p style="margin: 0 0 8px; font-family: ${FONT_MONO}; font-size: 12px; font-weight: 500; line-height: 16px; letter-spacing: 0.02em; color: ${TOKENS.inkMuted48};">
                        ${escapeHtml(title)}
                    </p>
                    ` : ""}
                    <div style="margin: 0; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 24px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                        ${bodyHtml}
                    </div>
                </td>
            </tr>
        </table>
    `;
}

function renderTile({ bg = TOKENS.canvas, padding = "40px 40px", contentHtml, borderTop = "" }) {
    const borderRule = borderTop ? `border-top: 1px solid ${borderTop};` : "";
    return `
        <tr>
            <td class="email-tile" style="background-color: ${bg}; padding: ${padding}; ${borderRule}">
                ${contentHtml}
            </td>
        </tr>
    `;
}

function renderEmailLayout({
    title,
    preheader = "",
    navStatus = "",
    navStatusAccent = false,
    maxWidth = 600,
    tilesHtml,
    footerNoteHtml = "",
}) {
    const safeTitle = escapeHtml(title);
    const safePreheader = escapeHtml(preheader);
    const safeNavStatus = escapeHtml(navStatus);
    const supportEmail = getSupportEmail();
    const safeSupportEmail = escapeHtml(supportEmail);
    const year = new Date().getFullYear();

    const defaultFooterNote = `This is an automated message from Stayora. Need help? Contact <a href="mailto:${safeSupportEmail}" style="color: ${TOKENS.primary}; text-decoration: none;">${safeSupportEmail}</a>.`;
    const navStatusColor = navStatusAccent ? TOKENS.goldSoft : "#d8e2ec";

    return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="x-apple-disable-message-reformatting">
    <meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no">
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    <title>${safeTitle}</title>
    <style>
        html, body {
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            background-color: ${TOKENS.canvasParchment} !important;
            -webkit-font-smoothing: antialiased;
            -moz-osx-font-smoothing: grayscale;
        }
        a[x-apple-data-detectors] {
            color: inherit !important;
            text-decoration: none !important;
            font-size: inherit !important;
            font-family: inherit !important;
            font-weight: inherit !important;
            line-height: inherit !important;
        }
        @media only screen and (max-width: 600px) {
            .email-shell {
                padding: 0 !important;
            }
            .email-container {
                border-radius: 0 !important;
                border-left: 0 !important;
                border-right: 0 !important;
            }
            .email-nav {
                padding: 0 24px !important;
            }
            .email-tile {
                padding: 32px 24px !important;
            }
            .email-footer {
                padding: 28px 24px 32px !important;
            }
            .email-headline {
                font-size: 26px !important;
                line-height: 32px !important;
            }
            .email-otp {
                font-size: 32px !important;
                letter-spacing: 8px !important;
                padding-left: 8px !important;
            }
        }
    </style>
</head>
<body style="margin: 0; padding: 0; background-color: ${TOKENS.canvasParchment}; font-family: ${FONT_TEXT}; color: ${TOKENS.ink}; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%;">
    ${safePreheader ? `
    <div style="display: none; max-height: 0; max-width: 0; opacity: 0; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; color: ${TOKENS.canvasParchment};">
        ${safePreheader}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
    </div>
    ` : ""}

    <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: ${TOKENS.canvasParchment};">
        <tr>
            <td align="center" class="email-shell" style="padding: 28px 16px 36px;">
                <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="email-container" style="max-width: ${maxWidth}px; background-color: ${TOKENS.canvas}; border: 1px solid ${TOKENS.hairline}; border-radius: 16px; border-collapse: separate; overflow: hidden;">
                    <tr>
                        <td class="email-nav" height="52" style="background-color: ${TOKENS.surfaceNav}; padding: 0 32px; height: 52px;">
                            <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                                <tr>
                                    <td align="left" valign="middle" style="font-family: ${FONT_TEXT}; font-size: 18px; font-weight: 700; line-height: 20px; letter-spacing: -0.02em; color: #ffffff;">
                                        Stayora
                                    </td>
                                    ${safeNavStatus ? `
                                    <td align="right" valign="middle" style="font-family: ${FONT_MONO}; font-size: 12px; font-weight: 400; line-height: 16px; letter-spacing: 0.02em; color: ${navStatusColor};">
                                        ${safeNavStatus}
                                    </td>
                                    ` : ""}
                                </tr>
                            </table>
                        </td>
                    </tr>

                    ${tilesHtml}

                    <tr>
                        <td class="email-footer" style="background-color: ${TOKENS.surfacePearl}; padding: 28px 40px 32px; border-top: 1px solid ${TOKENS.hairline};">
                            <p style="margin: 0 0 8px; font-family: ${FONT_TEXT}; font-size: 13px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                                ${footerNoteHtml || defaultFooterNote}
                            </p>
                            <p style="margin: 0; font-family: ${FONT_MONO}; font-size: 12px; font-weight: 400; line-height: 16px; letter-spacing: 0; color: ${TOKENS.inkMuted48};">
                                &copy; ${year} Stayora &middot; bookstayora.in
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>`;
}

async function sendEmail({ to, subject, html, replyTo, attachments = [] }) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
        throw new Error("RESEND_API_KEY is not configured in environment variables");
    }

    const payload = {
        from: process.env.EMAIL_FROM || DEFAULT_FROM,
        to: Array.isArray(to) ? to : [to],
        subject: sanitizeHeaderText(subject),
        html,
    };

    if (replyTo) {
        payload.reply_to = replyTo;
    }

    if (Array.isArray(attachments) && attachments.length > 0) {
        payload.attachments = attachments;
    }

    const response = await fetch(RESEND_API_URL, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            `Resend API error (${response.status}): ${data.message || response.statusText}`
        );
    }

    return data;
}

export const sendOtpEmail = async (toEmail, otp, refCode = "") => {
    const safeOtp = escapeHtml(otp);
    const safeRef = escapeHtml(refCode);
    const subjectRef = refCode ? ` (Ref: ${sanitizeHeaderText(refCode)})` : "";

    const tilesHtml = [
        renderTile({
            bg: TOKENS.canvas,
            padding: "48px 40px 40px",
            contentHtml: `
                <div style="text-align: center;">
                    ${renderEyebrow("Account Verification", false)}
                    <h1 class="email-headline" style="margin: 0 0 14px; font-family: ${FONT_DISPLAY}; font-size: 30px; font-weight: 400; line-height: 36px; letter-spacing: -0.01em; color: ${TOKENS.ink};">
                        Verify your account.
                    </h1>
                    <p style="margin: 0 auto; max-width: 440px; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 24px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                        Enter the 6-digit verification code below to continue on Stayora.
                    </p>
                </div>
            `,
        }),
        renderTile({
            bg: TOKENS.surfaceTile1,
            padding: "44px 40px",
            contentHtml: `
                <div style="text-align: center;">
                    <p style="margin: 0 0 12px; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.bodyMuted};">
                        Verification Code
                    </p>
                    <p class="email-otp" style="margin: 0 0 16px; font-family: ${FONT_MONO}; font-size: 40px; font-weight: 600; line-height: 44px; letter-spacing: 10px; padding-left: 10px; color: ${TOKENS.bodyOnDark}; font-variant-numeric: tabular-nums;">
                        ${safeOtp}
                    </p>
                    <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.bodyMuted};">
                        Valid for <strong style="font-weight: 600; color: ${TOKENS.bodyOnDark};">10 minutes</strong>${safeRef ? ` &middot; Ref <span style="font-family: ${FONT_MONO}; color: ${TOKENS.primaryOnDark};">${safeRef}</span>` : ""}
                    </p>
                </div>
            `,
        }),
        renderTile({
            bg: TOKENS.canvas,
            padding: "28px 40px",
            contentHtml: `
                <p style="margin: 0; text-align: center; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted48};">
                    If you didn&rsquo;t request this code, you can safely ignore this email.
                </p>
            `,
        }),
    ].join("");

    return await sendEmail({
        to: toEmail,
        subject: `Stayora - Your Verification Code${subjectRef}`,
        html: renderEmailLayout({
            title: "Stayora Verification Code",
            preheader: `Your Stayora verification code is ${otp}. Valid for 10 minutes.`,
            navStatus: "Account Security",
            maxWidth: 600,
            tilesHtml,
        }),
    });
};

export const sendBookingConfirmation = async (toEmail, booking) => {
    const shortRef = buildShortBookingRef(booking.bookingId);
    const safe = {
        bookingId: escapeHtml(booking.bookingId),
        shortRef: escapeHtml(shortRef),
        hotelName: escapeHtml(booking.hotelName),
        city: booking.city ? escapeHtml(booking.city) : "",
        address: booking.address ? escapeHtml(booking.address) : "",
        directionsUrl: booking.directionsUrl ? escapeHtml(booking.directionsUrl) : "",
        roomType: escapeHtml(booking.roomType),
        roomsCount: escapeHtml(booking.roomsCount || 1),
        guests: escapeHtml(booking.guests || 1),
        checkIn: escapeHtml(booking.checkInDisplay || booking.checkIn),
        checkOut: escapeHtml(booking.checkOutDisplay || booking.checkOut),
        checkInTime: escapeHtml(booking.checkInTime || "12:00 PM"),
        checkOutTime: escapeHtml(booking.checkOutTime || "11:00 AM"),
        totalPrice: escapeHtml(Number(booking.totalPrice || 0).toLocaleString("en-IN")),
        hostName: escapeHtml(booking.hostName || "Stayora Host"),
        hostEmail: escapeHtml(booking.hostEmail || getSupportEmail()),
        policy: escapeHtml(
            booking.cancellationPolicy || "Flexible: Free cancellation up to 24 hours before check-in."
        ),
    };
    const rawImg = String(booking.propertyImage || "").trim();
    const safePropertyImg = /^https?:\/\//i.test(rawImg) ? escapeHtml(rawImg) : "";

    const paymentMethodLabels = {
        upi: "Paid via UPI",
        card: "Paid via Card",
        net_banking: "Paid via Net Banking",
        wallet: "Paid via Wallet",
        razorpay: "Paid Online",
        cash: "Pay on Arrival (Cash)",
    };
    const isPaidOnline = Boolean(booking.paymentMethod && booking.paymentMethod !== "cash");
    const paymentLabel = paymentMethodLabels[booking.paymentMethod] || "Pay on Arrival (Cash)";
    const safePaymentId = booking.paymentId ? escapeHtml(booking.paymentId) : "";
    const supportEmail = getSupportEmail();
    const safeSupportEmail = escapeHtml(supportEmail);
    const roomsNum = Number(booking.roomsCount || 1);
    const guestsNum = Number(booking.guests || 1);

    const tilesHtml = [
        renderTile({
            bg: TOKENS.canvas,
            padding: "36px 40px 28px",
            contentHtml: `
                <h1 class="email-headline" style="margin: 0 0 8px; font-family: ${FONT_TEXT}; font-size: 26px; font-weight: 700; line-height: 32px; letter-spacing: -0.02em; color: ${TOKENS.ink};">
                    Your reservation is confirmed
                </h1>
                <p style="margin: 0 0 22px; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 23px; color: ${TOKENS.inkMuted80};">
                    ${safe.city ? `You&rsquo;re going to <strong style="font-weight: 600; color: ${TOKENS.ink};">${safe.city}</strong>. ` : ""}Your PDF stay voucher and QR pass are attached to this email.
                </p>

                <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="border: 1px solid ${TOKENS.hairline}; border-radius: 12px; border-collapse: separate; overflow: hidden; background-color: ${TOKENS.canvasParchment};">
                    ${safePropertyImg ? `
                    <tr>
                        <td style="padding: 0; line-height: 0; background-color: #dbeafe;">
                            <img src="${safePropertyImg}" alt="${safe.hotelName}" width="520" style="display: block; width: 100%; max-height: 220px; object-fit: cover; border: 0;">
                        </td>
                    </tr>
                    ` : ""}
                    <tr>
                        <td style="padding: 16px 20px; background-color: ${TOKENS.canvasParchment}; ${safePropertyImg ? `border-top: 1px solid ${TOKENS.hairline};` : ""}">
                            <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                                <tr>
                                    <td valign="middle" style="padding-right: 12px;">
                                        <p style="margin: 0 0 4px; font-family: ${FONT_TEXT}; font-size: 16px; font-weight: 700; line-height: 22px; color: ${TOKENS.ink};">
                                            ${safe.hotelName}
                                        </p>
                                        <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 13px; font-weight: 400; line-height: 18px; color: ${TOKENS.inkMuted48};">
                                            ${safe.roomType} &middot; ${roomsNum} ${roomsNum === 1 ? "Room" : "Rooms"} &middot; ${guestsNum} ${guestsNum === 1 ? "Guest" : "Guests"}
                                        </p>
                                    </td>
                                    <td align="right" valign="middle" style="white-space: nowrap;">
                                        <span style="display: inline-block; padding: 5px 10px; border-radius: 6px; background-color: #dbeafe; font-family: ${FONT_MONO}; font-size: 12px; font-weight: 600; color: ${TOKENS.primary};">
                                            ${safe.shortRef}
                                        </span>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>
                </table>
            `,
        }),
        renderTile({
            bg: TOKENS.surfaceTile1,
            padding: "26px 40px",
            contentHtml: `
                <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                    <tr>
                        <td width="50%" style="padding-right: 20px; border-right: 1px solid ${TOKENS.surfaceTileBorder}; vertical-align: top;">
                            <p style="margin: 0 0 6px; font-family: ${FONT_TEXT}; font-size: 12px; font-weight: 500; line-height: 16px; color: #94a3b8;">
                                Check-in
                            </p>
                            <p style="margin: 0 0 4px; font-family: ${FONT_TEXT}; font-size: 19px; font-weight: 700; line-height: 25px; color: ${TOKENS.bodyOnDark}; font-variant-numeric: tabular-nums;">
                                ${safe.checkIn}
                            </p>
                            <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 12px; font-weight: 500; line-height: 16px; color: ${TOKENS.primaryOnDark};">
                                After ${safe.checkInTime}
                            </p>
                        </td>
                        <td width="50%" style="padding-left: 24px; vertical-align: top;">
                            <p style="margin: 0 0 6px; font-family: ${FONT_TEXT}; font-size: 12px; font-weight: 500; line-height: 16px; color: #94a3b8;">
                                Check-out
                            </p>
                            <p style="margin: 0 0 4px; font-family: ${FONT_TEXT}; font-size: 19px; font-weight: 700; line-height: 25px; color: ${TOKENS.bodyOnDark}; font-variant-numeric: tabular-nums;">
                                ${safe.checkOut}
                            </p>
                            <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 12px; font-weight: 500; line-height: 16px; color: ${TOKENS.primaryOnDark};">
                                Before ${safe.checkOutTime}
                            </p>
                        </td>
                    </tr>
                </table>
            `,
        }),
        renderTile({
            bg: TOKENS.canvasParchment,
            padding: "28px 40px 36px",
            contentHtml: `
                <div style="margin-bottom: 16px;">
                    ${renderUtilityCard({
                        sectionTitle: "Reservation & Payment",
                        rows: [
                            { label: "Booking Reference", value: `#${safe.bookingId}`, mono: true, valueWeight: "600" },
                            safe.address ? { label: "Address", value: safe.address } : null,
                            {
                                label: "Payment Status",
                                value: escapeHtml(paymentLabel),
                                valueWeight: "600",
                                valueColor: isPaidOnline ? TOKENS.emerald : TOKENS.primary,
                            },
                            safePaymentId ? { label: "Transaction ID", value: safePaymentId, mono: true } : null,
                            {
                                label: isPaidOnline ? "Total Paid" : "Amount Due at Check-in",
                                value: `&#8377;${safe.totalPrice}`,
                                emphasis: true,
                                dividerTop: true,
                                valueColor: TOKENS.primary,
                            },
                        ],
                    })}
                </div>
                <div style="margin-bottom: 16px;">
                    ${renderUtilityCard({
                        sectionTitle: "Host Contact",
                        rows: [
                            { label: "Host Name", value: safe.hostName, valueWeight: "600" },
                            {
                                label: "Host Email",
                                value: `<a href="mailto:${safe.hostEmail}" style="color: ${TOKENS.primary}; text-decoration: none; font-weight: 500;">${safe.hostEmail}</a>`,
                            },
                        ],
                    })}
                </div>
                <p style="margin: 0 0 22px; font-family: ${FONT_TEXT}; font-size: 12.5px; font-weight: 400; line-height: 19px; color: ${TOKENS.inkMuted48};">
                    <strong style="color: ${TOKENS.ink};">Cancellation policy:</strong> ${safe.policy}
                </p>
                ${safe.directionsUrl ? `
                <div style="text-align: center;">
                    ${renderPrimaryPill(safe.directionsUrl, "Get Directions", "center")}
                </div>
                ` : ""}
            `,
        }),
    ].join("");

    let attachments = [];
    try {
        const pdfBuffer = await generateBookingConfirmationPdf(booking);
        const shortRef = buildShortBookingRef(booking.bookingId);
        attachments.push({
            filename: `Stayora-Booking-${shortRef}.pdf`,
            content: pdfBuffer.toString("base64"),
            content_type: "application/pdf",
        });
    } catch (pdfErr) {
        console.error("Booking confirmation PDF generation failed (sending HTML email without attachment):", pdfErr);
    }

    return await sendEmail({
        to: toEmail,
        replyTo: supportEmail,
        subject: `Booking Confirmed: ${sanitizeHeaderText(booking.hotelName)} (${sanitizeHeaderText(booking.bookingId)})`,
        html: renderEmailLayout({
            title: "Booking Confirmed",
            preheader: `Your reservation at ${booking.hotelName} (${booking.checkIn} to ${booking.checkOut}) is confirmed.`,
            navStatus: "Confirmed",
            navStatusAccent: true,
            maxWidth: 600,
            tilesHtml,
            footerNoteHtml: `Need to make changes or have questions? Reply to this email or contact <a href="mailto:${safeSupportEmail}" style="color: ${TOKENS.primary}; text-decoration: none;">${safeSupportEmail}</a>.`,
        }),
        attachments,
    });
};

export const sendBookingCancellation = async (toEmail, booking) => {
    const safe = {
        bookingId: escapeHtml(booking.bookingId),
        hotelName: escapeHtml(booking.hotelName),
        roomType: booking.roomType ? escapeHtml(booking.roomType) : "",
        roomsCount: escapeHtml(booking.roomsCount || 1),
        checkIn: escapeHtml(booking.checkIn),
        checkOut: escapeHtml(booking.checkOut),
        totalPrice: escapeHtml(booking.totalPrice),
        refundNote: booking.refundNote ? escapeHtml(booking.refundNote) : "",
        refundAmount: typeof booking.refundAmount === "number" ? booking.refundAmount : null,
        refundPercent: typeof booking.refundPercent === "number" ? booking.refundPercent : 0,
        refundId: booking.refundId ? escapeHtml(booking.refundId) : "",
    };
    const isCashPayment = !booking.paymentMethod || booking.paymentMethod === "cash";
    const isAutoRefund = Boolean(booking.isAutoRefund);
    const supportEmail = getSupportEmail();
    const safeSupportEmail = escapeHtml(supportEmail);

    let refundCopy;
    if (isCashPayment && !isAutoRefund) {
        refundCopy = "No online payment was charged for this Pay on Arrival reservation.";
    } else if (safe.refundNote) {
        refundCopy = `${safe.refundNote}${safe.refundAmount > 0 ? ` Your refund will settle back to your original payment method within <strong style="font-weight: 600; color: ${TOKENS.ink};">5-7 business days</strong>.` : ""}`;
    } else {
        refundCopy = `If you are eligible for a refund, it will be processed back to your original payment method within <strong style="font-weight: 600; color: ${TOKENS.ink};">5-7 business days</strong>.`;
    }
    if (safe.refundId) {
        refundCopy += ` Razorpay Refund ID: <strong style="font-family: monospace; font-weight: 600; color: ${TOKENS.ink};">${safe.refundId}</strong>.`;
    }

    const headlineText = isAutoRefund
        ? "Payment automatically refunded."
        : "Your booking has been cancelled.";
    const introText = isAutoRefund
        ? `Your checkout hold for <strong style="font-weight: 600; color: ${TOKENS.ink};">${safe.hotelName}</strong> expired before payment confirmation arrived and the room was no longer available, so a full refund has been initiated automatically.`
        : `Your reservation at <strong style="font-weight: 600; color: ${TOKENS.ink};">${safe.hotelName}</strong> has been cancelled as requested.`;

    const tilesHtml = [
        renderTile({
            bg: TOKENS.canvas,
            padding: "48px 40px 40px",
            contentHtml: `
                ${renderEyebrow(isAutoRefund ? "Automatic Refund" : "Reservation Update", false)}
                <h1 class="email-headline" style="margin: 0 0 12px; font-family: ${FONT_DISPLAY}; font-size: 30px; font-weight: 400; line-height: 36px; letter-spacing: -0.01em; color: ${TOKENS.ink};">
                    ${headlineText}
                </h1>
                <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 24px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                    ${introText}
                </p>
            `,
        }),
        renderTile({
            bg: TOKENS.canvasParchment,
            padding: "32px 40px 40px",
            borderTop: TOKENS.hairline,
            contentHtml: `
                <div style="margin-bottom: 16px;">
                    ${renderUtilityNoteCard({
                        title: "Refund Information",
                        bodyHtml: refundCopy,
                    })}
                </div>
                ${renderUtilityCard({
                    sectionTitle: "Cancellation Summary",
                    rows: [
                        { label: "Booking Reference", value: `#${safe.bookingId}`, mono: true, valueWeight: "600" },
                        { label: "Property", value: safe.hotelName },
                        safe.roomType ? { label: "Room Category", value: safe.roomType } : null,
                        safe.roomType ? { label: "Rooms", value: safe.roomsCount } : null,
                        { label: "Check-In", value: safe.checkIn },
                        { label: "Check-Out", value: safe.checkOut },
                        {
                            label: "Total Amount",
                            value: `&#8377;${safe.totalPrice}`,
                            emphasis: true,
                            dividerTop: true,
                        },
                        safe.refundAmount !== null
                            ? {
                                  label: "Eligible Refund",
                                  value: `&#8377;${escapeHtml(safe.refundAmount)}${safe.refundPercent > 0 ? ` (${escapeHtml(safe.refundPercent)}%)` : " (Non-refundable)"}`,
                                  emphasis: true,
                                  valueColor: safe.refundAmount > 0 ? TOKENS.primary : TOKENS.inkMuted48,
                              }
                            : null,
                    ],
                })}
            `,
        }),
    ].join("");

    return await sendEmail({
        to: toEmail,
        replyTo: supportEmail,
        subject: `Booking Cancelled: ${sanitizeHeaderText(booking.hotelName)} (${sanitizeHeaderText(booking.bookingId)})`,
        html: renderEmailLayout({
            title: "Booking Cancelled",
            preheader: `Your reservation #${booking.bookingId} at ${booking.hotelName} has been cancelled.`,
            navStatus: "Cancelled",
            maxWidth: 600,
            tilesHtml,
            footerNoteHtml: `If you didn&rsquo;t request this cancellation or have questions, reply to this email or contact <a href="mailto:${safeSupportEmail}" style="color: ${TOKENS.primary}; text-decoration: none;">${safeSupportEmail}</a>.`,
        }),
    });
};

export const resetPassEmail = async (toEmail, message) => {
    const trimmed = String(message ?? "").trim();
    const isResetLink = /^https?:\/\//i.test(trimmed);
    const safeMessage = escapeHtml(trimmed);

    const subject = isResetLink
        ? "Stayora - Reset Your Password"
        : "Stayora - Regarding Password Reset";

    const tilesHtml = isResetLink
        ? [
              renderTile({
                  bg: TOKENS.canvas,
                  padding: "48px 40px 44px",
                  contentHtml: `
                      <div style="text-align: center;">
                          ${renderEyebrow("Password Reset", false)}
                          <h1 class="email-headline" style="margin: 0 0 14px; font-family: ${FONT_DISPLAY}; font-size: 30px; font-weight: 400; line-height: 36px; letter-spacing: -0.01em; color: ${TOKENS.ink};">
                              Reset your password.
                          </h1>
                          <p style="margin: 0 auto 28px; max-width: 440px; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 24px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                              We received a request to reset the password for your Stayora account. Select the button below to choose a new password.
                          </p>
                          <div style="margin-bottom: 20px;">
                              ${renderPrimaryPill(safeMessage, "Reset Password", "center")}
                          </div>
                          <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted48};">
                              This link expires in <strong style="font-weight: 600; color: ${TOKENS.ink};">10 minutes</strong>.
                          </p>
                      </div>
                  `,
              }),
              renderTile({
                  bg: TOKENS.canvasParchment,
                  padding: "28px 40px 36px",
                  borderTop: TOKENS.hairline,
                  contentHtml: `
                      ${renderUtilityNoteCard({
                          title: "Direct Link",
                          bodyHtml: `
                              <p style="margin: 0 0 8px; font-size: 14px; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted48};">
                                  If the button doesn&rsquo;t open, copy and paste this link into your browser:
                              </p>
                              <p style="margin: 0; font-family: ${FONT_MONO}; font-size: 12px; line-height: 18px; word-break: break-all;">
                                  <a href="${safeMessage}" style="color: ${TOKENS.primary}; text-decoration: none;">${safeMessage}</a>
                              </p>
                          `,
                      })}
                      <p style="margin: 20px 0 0; text-align: center; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted48};">
                          If you didn&rsquo;t request this, you can safely ignore this email. Your account remains secure.
                      </p>
                  `,
              }),
          ].join("")
        : [
              renderTile({
                  bg: TOKENS.canvas,
                  padding: "48px 40px 36px",
                  contentHtml: `
                      <div style="text-align: center;">
                          ${renderEyebrow("Account Notice", false)}
                          <h1 class="email-headline" style="margin: 0; font-family: ${FONT_DISPLAY}; font-size: 30px; font-weight: 400; line-height: 36px; letter-spacing: -0.01em; color: ${TOKENS.ink};">
                              Sign-in notice.
                          </h1>
                      </div>
                  `,
              }),
              renderTile({
                  bg: TOKENS.canvasParchment,
                  padding: "28px 40px 36px",
                  borderTop: TOKENS.hairline,
                  contentHtml: `
                      ${renderUtilityNoteCard({
                          bodyHtml: `<p style="margin: 0; color: ${TOKENS.ink};">${safeMessage}</p>`,
                      })}
                      <p style="margin: 20px 0 0; text-align: center; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted48};">
                          If you didn&rsquo;t request this, you can safely ignore this email. Your account remains secure.
                      </p>
                  `,
              }),
          ].join("");

    return await sendEmail({
        to: toEmail,
        subject,
        html: renderEmailLayout({
            title: isResetLink ? "Reset Your Password" : "Account Sign-In Notice",
            preheader: isResetLink
                ? "Use this link to reset your Stayora password. Valid for 10 minutes."
                : "Important sign-in information regarding your Stayora account.",
            navStatus: "Account Security",
            maxWidth: 600,
            tilesHtml,
        }),
    });
};

export const passChangeAlertEmail = async (toEmail) => {
    const tilesHtml = [
        renderTile({
            bg: TOKENS.canvas,
            padding: "48px 40px 40px",
            contentHtml: `
                <div style="text-align: center;">
                    ${renderEyebrow("Security Alert", false)}
                    <h1 class="email-headline" style="margin: 0 0 14px; font-family: ${FONT_DISPLAY}; font-size: 30px; font-weight: 400; line-height: 36px; letter-spacing: -0.01em; color: ${TOKENS.ink};">
                        Your password was changed.
                    </h1>
                    <p style="margin: 0 auto; max-width: 440px; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 24px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                        This is a confirmation that the password for your Stayora account was recently updated.
                    </p>
                </div>
            `,
        }),
        renderTile({
            bg: TOKENS.surfaceTile1,
            padding: "36px 40px",
            contentHtml: `
                <div style="text-align: center;">
                    <p style="margin: 0 0 10px; font-family: ${FONT_DISPLAY}; font-size: 21px; font-weight: 400; line-height: 26px; letter-spacing: 0; color: ${TOKENS.bodyOnDark};">
                        Didn&rsquo;t make this change?
                    </p>
                    <p style="margin: 0 auto; max-width: 440px; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 24px; letter-spacing: 0; color: ${TOKENS.bodyMuted};">
                        Sign in to Stayora using your usual method and reset your password immediately to keep your account protected.
                    </p>
                </div>
            `,
        }),
        renderTile({
            bg: TOKENS.canvas,
            padding: "28px 40px",
            contentHtml: `
                <p style="margin: 0; text-align: center; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted48};">
                    For your security, never share your password or verification codes with anyone.
                </p>
            `,
        }),
    ].join("");

    return await sendEmail({
        to: toEmail,
        subject: "Stayora - Security Alert: Your Password Was Changed",
        html: renderEmailLayout({
            title: "Your Stayora Password Was Changed",
            preheader: "Confirmation that your Stayora account password was recently updated.",
            navStatus: "Security Alert",
            maxWidth: 600,
            tilesHtml,
        }),
    });
};

export const sendPropertyApprovedEmail = async (toEmail, property) => {
    const listingUrl = `${process.env.APP_URL}/listings/${encodeURIComponent(property.propertyId)}`;
    const safe = {
        title: escapeHtml(property.title),
        hostName: escapeHtml(property.hostName),
        city: escapeHtml(property.city),
        state: escapeHtml(property.state),
        listingUrl: escapeHtml(listingUrl),
    };
    const supportEmail = getSupportEmail();
    const safeSupportEmail = escapeHtml(supportEmail);

    const tilesHtml = [
        renderTile({
            bg: TOKENS.canvas,
            padding: "48px 40px 44px",
            contentHtml: `
                ${renderEyebrow("Listing Approved", false)}
                <h1 class="email-headline" style="margin: 0 0 14px; font-family: ${FONT_DISPLAY}; font-size: 30px; font-weight: 400; line-height: 36px; letter-spacing: -0.01em; color: ${TOKENS.ink};">
                    Your listing is now live.
                </h1>
                <p style="margin: 0 0 28px; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 24px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                    Hi <strong style="font-weight: 600; color: ${TOKENS.ink};">${safe.hostName}</strong>, your property <strong style="font-weight: 600; color: ${TOKENS.ink};">${safe.title}</strong> has passed verification and is now live for guests to book on Stayora.
                </p>
                ${renderPrimaryPill(safe.listingUrl, "View Live Listing", "left")}
            `,
        }),
        renderTile({
            bg: TOKENS.canvasParchment,
            padding: "32px 40px 40px",
            borderTop: TOKENS.hairline,
            contentHtml: renderUtilityCard({
                sectionTitle: "Listing Details",
                rows: [
                    { label: "Property", value: safe.title },
                    { label: "Location", value: `${safe.city}, ${safe.state}` },
                    {
                        label: "Status",
                        value: "Approved &amp; Live",
                        valueColor: TOKENS.primary,
                        valueWeight: "600",
                    },
                ],
            }),
        }),
    ].join("");

    return await sendEmail({
        to: toEmail,
        replyTo: supportEmail,
        subject: `Listing Approved: ${sanitizeHeaderText(property.title)} is now live on Stayora`,
        html: renderEmailLayout({
            title: "Listing Approved",
            preheader: `${property.title} has passed verification and is now live on Stayora.`,
            navStatus: "Approved",
            navStatusAccent: true,
            maxWidth: 600,
            tilesHtml,
            footerNoteHtml: `Have questions about hosting? Reply to this email or contact our team at <a href="mailto:${safeSupportEmail}" style="color: ${TOKENS.primary}; text-decoration: none;">${safeSupportEmail}</a>.`,
        }),
    });
};

export const sendPropertyRejectedEmail = async (toEmail, property) => {
    const editUrl = `${process.env.APP_URL}/host/listings/${encodeURIComponent(property.propertyId)}/edit`;
    const safe = {
        title: escapeHtml(property.title),
        hostName: escapeHtml(property.hostName),
        city: escapeHtml(property.city),
        state: escapeHtml(property.state),
        rejectionReason: escapeHtml(property.rejectionReason),
        editUrl: escapeHtml(editUrl),
    };
    const supportEmail = getSupportEmail();
    const safeSupportEmail = escapeHtml(supportEmail);

    const tilesHtml = [
        renderTile({
            bg: TOKENS.canvas,
            padding: "48px 40px 44px",
            contentHtml: `
                ${renderEyebrow("Review Update", false)}
                <h1 class="email-headline" style="margin: 0 0 14px; font-family: ${FONT_DISPLAY}; font-size: 30px; font-weight: 400; line-height: 36px; letter-spacing: -0.01em; color: ${TOKENS.ink};">
                    Updates needed for your listing.
                </h1>
                <p style="margin: 0 0 28px; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 24px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                    Hi <strong style="font-weight: 600; color: ${TOKENS.ink};">${safe.hostName}</strong>, your property <strong style="font-weight: 600; color: ${TOKENS.ink};">${safe.title}</strong> could not be approved (or has been unlisted) after review. Review the notes below to update and resubmit.
                </p>
                ${renderPrimaryPill(safe.editUrl, "Edit & Update Listing", "left")}
            `,
        }),
        renderTile({
            bg: TOKENS.canvasParchment,
            padding: "32px 40px 40px",
            borderTop: TOKENS.hairline,
            contentHtml: `
                <div style="margin-bottom: 16px;">
                    ${renderUtilityNoteCard({
                        title: "Review Feedback",
                        bodyHtml: `<span style="color: ${TOKENS.ink};">${safe.rejectionReason}</span>`,
                    })}
                </div>
                ${renderUtilityCard({
                    sectionTitle: "Listing Details",
                    rows: [
                        { label: "Property", value: safe.title },
                        { label: "Location", value: `${safe.city}, ${safe.state}` },
                        {
                            label: "Status",
                            value: "Updates Needed",
                            valueColor: TOKENS.inkMuted80,
                            valueWeight: "600",
                        },
                    ],
                })}
            `,
        }),
    ].join("");

    return await sendEmail({
        to: toEmail,
        replyTo: supportEmail,
        subject: `Listing Update: ${sanitizeHeaderText(property.title)} was not approved`,
        html: renderEmailLayout({
            title: "Listing Review Update",
            preheader: `Action required: review feedback for your listing ${property.title}.`,
            navStatus: "Action Needed",
            maxWidth: 600,
            tilesHtml,
            footerNoteHtml: `Need help resolving this or have questions? Reply to this email or contact our team at <a href="mailto:${safeSupportEmail}" style="color: ${TOKENS.primary}; text-decoration: none;">${safeSupportEmail}</a>.`,
        }),
    });
};

export const sendHostWelcomeEmail = async (toEmail, hostName = "") => {
    const appUrl = (process.env.APP_URL || "https://bookstayora.in").replace(/\/+$/, "");
    const firstName = String(hostName ?? "").trim().split(/\s+/)[0] || "";
    const safe = {
        firstName: escapeHtml(firstName),
        newListingUrl: escapeHtml(`${appUrl}/host/listings/new`),
        dashboardUrl: escapeHtml(`${appUrl}/host/dashboard`),
    };
    const supportEmail = getSupportEmail();
    const safeSupportEmail = escapeHtml(supportEmail);

    const greeting = safe.firstName
        ? `Hi <strong style="font-weight: 600; color: ${TOKENS.bodyOnDark};">${safe.firstName}</strong>, your host account is now active.`
        : "Your host account is now active.";

    const tilesHtml = [
        renderTile({
            bg: TOKENS.surfaceTile1,
            padding: "52px 40px 48px",
            contentHtml: `
                <div style="text-align: center;">
                    ${renderEyebrow("Stayora Hosting", true)}
                    <h1 class="email-headline" style="margin: 0 0 14px; font-family: ${FONT_DISPLAY}; font-size: 30px; font-weight: 400; line-height: 36px; letter-spacing: -0.01em; color: ${TOKENS.bodyOnDark};">
                        Welcome to Stayora Hosting.
                    </h1>
                    <p style="margin: 0 auto 28px; max-width: 450px; font-family: ${FONT_TEXT}; font-size: 15px; font-weight: 400; line-height: 24px; letter-spacing: 0; color: ${TOKENS.bodyMuted};">
                        ${greeting} You&rsquo;re ready to list properties and welcome guests while keeping full access to your personal trips.
                    </p>
                    <div style="margin-bottom: 18px;">
                        ${renderPrimaryPill(safe.newListingUrl, "List Your First Stay", "center")}
                    </div>
                    <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 17px; font-weight: 400; line-height: 24px; letter-spacing: 0;">
                        <a href="${safe.dashboardUrl}" target="_blank" rel="noopener noreferrer" style="color: ${TOKENS.primaryOnDark}; text-decoration: none;">Open Host Dashboard &rsaquo;</a>
                    </p>
                </div>
            `,
        }),
        renderTile({
            bg: TOKENS.canvasParchment,
            padding: "36px 40px 40px",
            contentHtml: `
                <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: ${TOKENS.canvas}; border: 1px solid ${TOKENS.hairline}; border-radius: 12px; border-collapse: separate; overflow: hidden;">
                    <tr>
                        <td colspan="2" style="padding: 16px 24px 12px; border-bottom: 1px solid ${TOKENS.dividerSoft}; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 600; line-height: 18px; letter-spacing: 0; color: ${TOKENS.ink};">
                            Getting Started
                        </td>
                    </tr>
                    <tr>
                        <td width="48" valign="top" style="padding: 18px 0 18px 24px; border-bottom: 1px solid ${TOKENS.dividerSoft}; font-family: ${FONT_MONO}; font-size: 14px; font-weight: 600; line-height: 21px; color: ${TOKENS.primary};">
                            01
                        </td>
                        <td valign="top" style="padding: 16px 24px 16px 8px; border-bottom: 1px solid ${TOKENS.dividerSoft};">
                            <p style="margin: 0 0 4px; font-family: ${FONT_TEXT}; font-size: 17px; font-weight: 600; line-height: 21px; letter-spacing: 0; color: ${TOKENS.ink};">
                                List your stay
                            </p>
                            <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                                Add photos, room categories, nightly rates, and your cancellation policy.
                            </p>
                        </td>
                    </tr>
                    <tr>
                        <td width="48" valign="top" style="padding: 18px 0 18px 24px; border-bottom: 1px solid ${TOKENS.dividerSoft}; font-family: ${FONT_MONO}; font-size: 14px; font-weight: 600; line-height: 21px; color: ${TOKENS.primary};">
                            02
                        </td>
                        <td valign="top" style="padding: 16px 24px 16px 8px; border-bottom: 1px solid ${TOKENS.dividerSoft};">
                            <p style="margin: 0 0 4px; font-family: ${FONT_TEXT}; font-size: 17px; font-weight: 600; line-height: 21px; letter-spacing: 0; color: ${TOKENS.ink};">
                                Quick verification
                            </p>
                            <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                                Our team reviews every listing so guests can book with complete confidence.
                            </p>
                        </td>
                    </tr>
                    <tr>
                        <td width="48" valign="top" style="padding: 18px 0 18px 24px; font-family: ${FONT_MONO}; font-size: 14px; font-weight: 600; line-height: 21px; color: ${TOKENS.primary};">
                            03
                        </td>
                        <td valign="top" style="padding: 16px 24px 16px 8px;">
                            <p style="margin: 0 0 4px; font-family: ${FONT_TEXT}; font-size: 17px; font-weight: 600; line-height: 21px; letter-spacing: 0; color: ${TOKENS.ink};">
                                Go live &amp; host
                            </p>
                            <p style="margin: 0; font-family: ${FONT_TEXT}; font-size: 14px; font-weight: 400; line-height: 20px; letter-spacing: 0; color: ${TOKENS.inkMuted80};">
                                Receive bookings and manage upcoming stays from your Host Dashboard.
                            </p>
                        </td>
                    </tr>
                </table>
            `,
        }),
    ].join("");

    return await sendEmail({
        to: toEmail,
        replyTo: supportEmail,
        subject: "Welcome to Stayora Hosting",
        html: renderEmailLayout({
            title: "Welcome to Stayora Hosting",
            preheader: "Your host account is active. List your first stay and start welcoming guests on Stayora.",
            navStatus: "Host Active",
            navStatusAccent: true,
            maxWidth: 600,
            tilesHtml,
            footerNoteHtml: `Have questions about getting started? Reply to this email or contact our team at <a href="mailto:${safeSupportEmail}" style="color: ${TOKENS.primary}; text-decoration: none;">${safeSupportEmail}</a>.`,
        }),
    });
};
