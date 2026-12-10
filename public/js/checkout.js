// Stayora Checkout Page Script (100% CSP-compliant, no inline handlers)

const checkoutApp = document.getElementById("checkoutApp");
const checkoutToken = checkoutApp ? checkoutApp.getAttribute("data-token") : "";
const csrfToken = checkoutApp ? checkoutApp.getAttribute("data-csrf") : "";
const propertyTitle = checkoutApp ? checkoutApp.getAttribute("data-property-title") : "Stayora Stay";
const roomType = checkoutApp ? checkoutApp.getAttribute("data-room-type") : "Room";
const totalFormatted = checkoutApp ? checkoutApp.getAttribute("data-total-formatted") : "0.00";
const razorpayEnabled = checkoutApp?.getAttribute("data-razorpay-enabled") === "1";

const timerEl = document.getElementById("sessionTimer");
const confirmForm = document.getElementById("checkoutConfirmForm");
const agreeCheckbox = document.getElementById("poaAgreement");
const agreeErrorEl = document.getElementById("agreementError");
const confirmPoaBtn = document.getElementById("confirmPoaBtn");
const payWithRazorpayBtn = document.getElementById("payWithRazorpayBtn");
const payWithRazorpayLabel = document.getElementById("payWithRazorpayLabel");

const methodCardRazorpay = document.getElementById("methodCardRazorpay");
const selectRazorpayBtn = document.getElementById("selectRazorpayBtn");
const razorpayPanel = document.getElementById("razorpayPanel");
const selectPoaBtn = document.getElementById("selectPoaBtn");
const poaPanel = document.getElementById("poaPanel");

const dueOnlinePill = document.getElementById("dueOnlinePill");
const dueArrivalPill = document.getElementById("dueArrivalPill");

const processingOverlay = document.getElementById("processingOverlay");
const processingTitle = document.getElementById("processingTitle");
const processingSub = document.getElementById("processingSub");
const expiredBanner = document.getElementById("sessionExpiredBanner");
const gatewayErrorBanner = document.getElementById("gatewayErrorBanner");

const openCancelBtn = document.getElementById("openCancelBtn");
const cancelModal = document.getElementById("cancelModal");
const stayOnCheckoutBtn = document.getElementById("stayOnCheckoutBtn");

let sessionExpired = false;
let isRazorpayBusy = false;

function showGatewayError(message) {
    if (!gatewayErrorBanner) return;
    gatewayErrorBanner.textContent = message;
    gatewayErrorBanner.classList.remove("is-hidden");
}

function clearGatewayError() {
    if (!gatewayErrorBanner) return;
    gatewayErrorBanner.textContent = "";
    gatewayErrorBanner.classList.add("is-hidden");
}

function showProcessing(title, sub) {
    if (processingTitle && title) processingTitle.textContent = title;
    if (processingSub && sub) processingSub.textContent = sub;
    if (processingOverlay) {
        processingOverlay.setAttribute("aria-hidden", "false");
        processingOverlay.classList.add("is-open");
    }
}

function hideProcessing() {
    if (processingOverlay) {
        processingOverlay.classList.remove("is-open");
        processingOverlay.setAttribute("aria-hidden", "true");
    }
}

function openCancelModal() {
    if (!cancelModal) return;
    cancelModal.setAttribute("aria-hidden", "false");
    cancelModal.classList.add("is-open");
}

function closeCancelModal() {
    if (!cancelModal) return;
    cancelModal.classList.remove("is-open");
    cancelModal.setAttribute("aria-hidden", "true");
}

function setPayButtonLoading(loading, labelText) {
    isRazorpayBusy = loading;
    if (!payWithRazorpayBtn) return;
    payWithRazorpayBtn.disabled = loading || sessionExpired;
    payWithRazorpayBtn.classList.toggle("is-loading", loading);
    if (payWithRazorpayLabel) {
        payWithRazorpayLabel.textContent = labelText || `Pay ₹${totalFormatted} with Razorpay`;
    }
}

// 1. Live Checkout Session Countdown Timer
if (timerEl) {
    let remainingSeconds = Number(timerEl.getAttribute("data-remaining-seconds")) || 0;

    function renderTimer() {
        const safeSeconds = Math.max(0, remainingSeconds);

        // Skip background DOM writes while Razorpay's cross-origin modal is active
        if (!document.body.classList.contains("is-rzp-open") || safeSeconds <= 0) {
            const mins = String(Math.floor(safeSeconds / 60)).padStart(2, "0");
            const secs = String(safeSeconds % 60).padStart(2, "0");
            timerEl.textContent = `${mins}:${secs}`;
        }

        if (safeSeconds <= 0) {
            document.body.classList.remove("is-rzp-open");
            sessionExpired = true;
            timerEl.classList.remove("is-warning");
            timerEl.classList.add("is-expired");
            if (expiredBanner) expiredBanner.classList.remove("is-hidden");
            if (confirmPoaBtn) confirmPoaBtn.disabled = true;
            if (payWithRazorpayBtn) payWithRazorpayBtn.disabled = true;
            return false;
        }

        if (safeSeconds <= 120) {
            timerEl.classList.add("is-warning");
        }
        return true;
    }

    renderTimer();

    const intervalId = window.setInterval(() => {
        remainingSeconds -= 1;
        const stillActive = renderTimer();
        if (!stillActive) {
            window.clearInterval(intervalId);
        }
    }, 1000);
}

// 2. Payment Method Toggle (Razorpay Online vs Pay on Arrival)
function selectPaymentMethod(method) {
    if (method === "razorpay" && razorpayEnabled) {
        if (methodCardRazorpay) methodCardRazorpay.classList.add("is-selected");
        if (confirmForm) confirmForm.classList.remove("is-selected");
        if (razorpayPanel) razorpayPanel.classList.remove("is-hidden");
        if (poaPanel) poaPanel.classList.add("is-hidden");
        if (selectRazorpayBtn) selectRazorpayBtn.setAttribute("aria-expanded", "true");
        if (selectPoaBtn) selectPoaBtn.setAttribute("aria-expanded", "false");

        if (dueOnlinePill) {
            dueOnlinePill.textContent = `Due now: ₹${totalFormatted}`;
            dueOnlinePill.classList.remove("is-zero");
            dueOnlinePill.classList.add("is-accent");
        }
        if (dueArrivalPill) {
            dueArrivalPill.textContent = "At check-in: ₹0.00";
            dueArrivalPill.classList.add("is-zero");
        }
        return;
    }

    if (methodCardRazorpay) methodCardRazorpay.classList.remove("is-selected");
    if (confirmForm) confirmForm.classList.add("is-selected");
    if (razorpayPanel) razorpayPanel.classList.add("is-hidden");
    if (poaPanel) poaPanel.classList.remove("is-hidden");
    if (selectRazorpayBtn) selectRazorpayBtn.setAttribute("aria-expanded", "false");
    if (selectPoaBtn) selectPoaBtn.setAttribute("aria-expanded", "true");

    if (dueOnlinePill) {
        dueOnlinePill.textContent = "Due online: ₹0.00";
        dueOnlinePill.classList.remove("is-accent");
        dueOnlinePill.classList.add("is-zero");
    }
    if (dueArrivalPill) {
        dueArrivalPill.textContent = `At check-in: ₹${totalFormatted}`;
        dueArrivalPill.classList.remove("is-zero");
    }
}

if (selectRazorpayBtn && razorpayEnabled) {
    selectRazorpayBtn.addEventListener("click", () => selectPaymentMethod("razorpay"));
}
if (selectPoaBtn) {
    selectPoaBtn.addEventListener("click", () => selectPaymentMethod("cash"));
}

// 3. Razorpay Standard Checkout Flow
async function startRazorpayCheckout() {
    if (sessionExpired || isRazorpayBusy || !checkoutToken) return;
    clearGatewayError();

    if (typeof window.Razorpay !== "function") {
        showGatewayError("Razorpay checkout failed to load. Please refresh the page or choose Pay on Arrival.");
        return;
    }

    setPayButtonLoading(true, "Securing room & preparing payment...");

    try {
        const orderRes = await fetch(`/bookings/checkout/${encodeURIComponent(checkoutToken)}/create-order`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-CSRF-Token": csrfToken,
                "X-Requested-With": "fetch",
            },
            body: JSON.stringify({}),
        });

        const orderData = await orderRes.json().catch(() => null);

        if (!orderRes.ok || !orderData || !orderData.ok) {
            if (orderData && orderData.redirectUrl) {
                showGatewayError(orderData.error || "This room is no longer available.");
                window.setTimeout(() => {
                    window.location.href = orderData.redirectUrl;
                }, 1800);
                return;
            }
            showGatewayError((orderData && orderData.error) || "Could not start payment. Please try again.");
            setPayButtonLoading(false);
            return;
        }

        if (orderData.alreadyConfirmed && orderData.redirectUrl) {
            window.location.href = orderData.redirectUrl;
            return;
        }

        const options = {
            key: orderData.keyId,
            amount: orderData.amount,
            currency: orderData.currency || "INR",
            name: "Stayora",
            description: `${propertyTitle} · ${roomType}`,
            order_id: orderData.orderId,
            prefill: orderData.prefill || {},
            notes: {
                booking_id: orderData.bookingId,
                stayora_ref: orderData.stayoraOrderRef || "",
            },
            theme: {
                color: "#1b4d7e",
            },
            handler: async function (response) {
                document.body.classList.remove("is-rzp-open");
                showProcessing(
                    "Verifying your payment",
                    "Please keep this window open while Stayora confirms your payment and generates your voucher."
                );

                try {
                    const verifyRes = await fetch("/bookings/payment/verify", {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            "X-CSRF-Token": csrfToken,
                            "X-Requested-With": "fetch",
                        },
                        body: JSON.stringify({
                            razorpay_order_id: response.razorpay_order_id,
                            razorpay_payment_id: response.razorpay_payment_id,
                            razorpay_signature: response.razorpay_signature,
                            checkoutToken,
                        }),
                    });

                    const verifyData = await verifyRes.json().catch(() => null);
                    if (verifyRes.ok && verifyData && verifyData.ok) {
                        window.location.href = verifyData.redirectUrl || "/guest/dashboard";
                        return;
                    }

                    hideProcessing();
                    setPayButtonLoading(false);

                    if (verifyData && verifyData.redirectUrl) {
                        showGatewayError(verifyData.error || "Redirecting to your dashboard...");
                        window.setTimeout(() => {
                            window.location.href = verifyData.redirectUrl;
                        }, 2000);
                        return;
                    }

                    showGatewayError(
                        (verifyData && verifyData.error) ||
                            "Payment received, but verification hit a temporary issue. Please check My Bookings in a moment."
                    );
                } catch {
                    hideProcessing();
                    setPayButtonLoading(false);
                    showGatewayError(
                        "Network interrupted while verifying payment. If money was debited, your booking will confirm automatically via webhook—please check My Bookings."
                    );
                }
            },
            modal: {
                ondismiss: function () {
                    document.body.classList.remove("is-rzp-open");
                    if (typeof renderTimer === "function") renderTimer();
                    setPayButtonLoading(false);
                },
            },
        };

        const rzp = new window.Razorpay(options);

        rzp.on("payment.failed", function (failEvent) {
            document.body.classList.remove("is-rzp-open");
            if (typeof renderTimer === "function") renderTimer();
            const desc =
                failEvent?.error?.description ||
                "Payment was not completed. You can retry or switch to Pay on Arrival.";
            showGatewayError(desc);
            setPayButtonLoading(false);
        });

        setPayButtonLoading(true, "Opening Razorpay checkout...");
        document.body.classList.add("is-rzp-open");
        window.requestAnimationFrame(() => {
            rzp.open();
        });
    } catch {
        document.body.classList.remove("is-rzp-open");
        showGatewayError("Network error while connecting to Stayora. Please check your connection and try again.");
        setPayButtonLoading(false);
    }
}

if (payWithRazorpayBtn) {
    payWithRazorpayBtn.addEventListener("click", startRazorpayCheckout);
}

// 4. Pay on Arrival Agreement Validation & Submit Processing Overlay
if (agreeCheckbox && agreeErrorEl) {
    agreeCheckbox.addEventListener("change", () => {
        if (agreeCheckbox.checked) {
            agreeErrorEl.classList.add("is-hidden");
        }
    });
}

if (confirmForm) {
    confirmForm.addEventListener("submit", (event) => {
        if (sessionExpired) {
            event.preventDefault();
            return;
        }
        if (agreeCheckbox && !agreeCheckbox.checked) {
            event.preventDefault();
            if (agreeErrorEl) {
                agreeErrorEl.classList.remove("is-hidden");
            }
            return;
        }

        if (confirmPoaBtn) {
            confirmPoaBtn.disabled = true;
            confirmPoaBtn.classList.add("is-loading");
        }
        if (payWithRazorpayBtn) payWithRazorpayBtn.disabled = true;
        showProcessing(
            "Confirming your reservation",
            "Please keep this window open while Stayora confirms your reservation."
        );
    });
}

// 5. Cancel Checkout Modal
if (openCancelBtn && cancelModal) {
    openCancelBtn.addEventListener("click", openCancelModal);
}

if (stayOnCheckoutBtn && cancelModal) {
    stayOnCheckoutBtn.addEventListener("click", closeCancelModal);
}

if (cancelModal) {
    cancelModal.addEventListener("click", (event) => {
        if (event.target === cancelModal) {
            closeCancelModal();
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && cancelModal.classList.contains("is-open")) {
            closeCancelModal();
        }
    });
}
