import Razorpay from "razorpay";

let cachedClient = null;

/**
 * Returns true when both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are configured.
 */
export function isRazorpayConfigured() {
    const keyId = (process.env.RAZORPAY_KEY_ID || "").trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
    return Boolean(keyId && keySecret);
}

/**
 * Public Key ID safe to expose to the browser Checkout modal.
 */
export function getRazorpayKeyId() {
    return (process.env.RAZORPAY_KEY_ID || "").trim();
}

/**
 * Secret used to sign/verify Checkout payment signatures.
 */
export function getRazorpayKeySecret() {
    return (process.env.RAZORPAY_KEY_SECRET || "").trim();
}

/**
 * Secret configured in Razorpay Dashboard for webhook HMAC verification.
 */
export function getRazorpayWebhookSecret() {
    return (process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
}

/**
 * Returns a singleton Razorpay SDK client, or null if keys are missing.
 */
export function getRazorpayClient() {
    if (!isRazorpayConfigured()) {
        return null;
    }

    if (!cachedClient) {
        cachedClient = new Razorpay({
            key_id: getRazorpayKeyId(),
            key_secret: getRazorpayKeySecret(),
        });
    }

    return cachedClient;
}
