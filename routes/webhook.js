import express from "express";
import db from "../config/db.js";
import { getRazorpayWebhookSecret } from "../config/razorpay.js";
import {
    confirmRazorpayPayment,
    verifyRazorpayWebhookSignature,
} from "../utils/razorpayService.js";

const webhookRouter = express.Router();

/**
 * POST /webhooks/razorpay
 * Mounted BEFORE express.json() and csrfProtection in server.js so we receive
 * the exact raw Buffer body required for HMAC-SHA256 webhook verification.
 */
webhookRouter.post(
    "/razorpay",
    express.raw({ type: "application/json", limit: "256kb" }),
    async (req, res) => {
        try {
            if (!getRazorpayWebhookSecret()) {
                console.warn("Razorpay webhook received but RAZORPAY_WEBHOOK_SECRET is not configured.");
                return res.status(503).json({ error: "Webhook not configured." });
            }

            const signatureHeader = req.get("x-razorpay-signature");
            if (!Buffer.isBuffer(req.body)) {
                return res.status(400).json({ error: "Invalid webhook payload." });
            }

            if (!verifyRazorpayWebhookSignature(req.body, signatureHeader)) {
                console.warn("Razorpay webhook rejected: invalid X-Razorpay-Signature.");
                return res.status(400).json({ error: "Invalid webhook signature." });
            }

            let event;
            try {
                event = JSON.parse(req.body.toString("utf8"));
            } catch {
                return res.status(400).json({ error: "Malformed webhook JSON." });
            }

            const eventName = String(event?.event || "");

            if (eventName === "payment.captured" || eventName === "order.paid") {
                const paymentEntity = event?.payload?.payment?.entity;
                const orderEntity = event?.payload?.order?.entity;
                const orderId = paymentEntity?.order_id || orderEntity?.id;
                const paymentId = paymentEntity?.id;
                const method = paymentEntity?.method || null;

                if (orderId && paymentId) {
                    const result = await confirmRazorpayPayment({
                        razorpayOrderId: orderId,
                        razorpayPaymentId: paymentId,
                        paymentMethod: method,
                    });
                    console.log(`Razorpay webhook [${eventName}] order=${orderId} -> ${result.status}`);
                }
            } else if (eventName === "payment.failed") {
                const paymentEntity = event?.payload?.payment?.entity;
                const orderId = paymentEntity?.order_id;
                const paymentId = paymentEntity?.id;
                // Note: Keep active 10-min hold open so the guest can retry on the same order_id;
                // reconciliation expires the hold once hold_expires_at passes with no capture.
                console.info(
                    `Razorpay webhook [payment.failed] order=${orderId || "unknown"} payment=${paymentId || "unknown"}`
                );
            } else if (eventName === "refund.processed") {
                const refundEntity = event?.payload?.refund?.entity;
                const refundId = refundEntity?.id;
                const paymentId = refundEntity?.payment_id;
                const amountInr = Number(refundEntity?.amount || 0) / 100;

                if (paymentId) {
                    await db.execute(
                        `UPDATE payments
                         SET PAYMENT_STATUS = 'refunded',
                             refund_id = COALESCE(refund_id, ?),
                             refund_amount = COALESCE(refund_amount, ?),
                             refunded_at = COALESCE(refunded_at, NOW())
                         WHERE TRANSACTION_ID = ?`,
                        [refundId || null, amountInr > 0 ? amountInr : null, paymentId]
                    );
                }
            }

            return res.status(200).json({ received: true });
        } catch (err) {
            console.error("Razorpay webhook processing error:", err);
            return res.status(500).json({ error: "Webhook processing failed." });
        }
    }
);

export default webhookRouter;
