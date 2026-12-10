const checkInInput = document.getElementById("checkIn");
const checkOutInput = document.getElementById("checkOut");
const roomsCountSelect = document.getElementById("roomsCount");
const guestsSelect = document.getElementById("guests");
const guestsHintEl = document.getElementById("guestsHint");
const priceSummary = document.getElementById("priceSummary");
const nightsCountEl = document.getElementById("nightsCount");
const roomsCountTextEl = document.getElementById("roomsCountText");
const subtotalTextEl = document.getElementById("subtotalText");
const totalPriceTextEl = document.getElementById("totalPriceText");
const bookingForm = document.getElementById("bookingForm");

const prefersReducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function createCurrencyRoller(element) {
    let currentValue = 0;
    let rafId = null;

    return {
        setText(text) {
            if (rafId) {
                window.cancelAnimationFrame(rafId);
                rafId = null;
            }
            currentValue = 0;
            element.textContent = text;
        },
        animateTo(targetValue) {
            if (rafId) {
                window.cancelAnimationFrame(rafId);
                rafId = null;
            }

            if (prefersReducedMotion || currentValue === targetValue) {
                currentValue = targetValue;
                element.textContent = "₹" + Math.round(targetValue).toLocaleString("en-IN");
                return;
            }

            const startValue = currentValue;
            const delta = targetValue - startValue;
            const durationMs = 340;
            const startTime = performance.now();

            element.classList.remove("is-price-pop");
            void element.offsetWidth;
            element.classList.add("is-price-pop");

            const step = (now) => {
                const elapsed = now - startTime;
                const t = Math.min(1, elapsed / durationMs);
                const eased = 1 - Math.pow(1 - t, 3);
                const value = startValue + delta * eased;

                element.textContent = "₹" + Math.round(value).toLocaleString("en-IN");

                if (t < 1) {
                    rafId = window.requestAnimationFrame(step);
                } else {
                    currentValue = targetValue;
                    element.textContent = "₹" + Math.round(targetValue).toLocaleString("en-IN");
                    rafId = null;
                }
            };

            rafId = window.requestAnimationFrame(step);
        },
    };
}

function updateGuestOptions() {
    if (!roomsCountSelect || !guestsSelect) return;

    const capacityPerRoom = Number(guestsSelect.getAttribute("data-capacity")) || 1;
    const roomsCount = Number(roomsCountSelect.value) || 1;
    const maxGuests = capacityPerRoom * roomsCount;
    const currentGuests = Number(guestsSelect.value) || 1;

    guestsSelect.innerHTML = "";
    for (let g = 1; g <= maxGuests; g++) {
        const option = document.createElement("option");
        option.value = String(g);
        option.textContent = g === 1 ? "1 Guest" : `${g} Guests`;
        guestsSelect.appendChild(option);
    }

    guestsSelect.value = String(Math.min(currentGuests, maxGuests));

    if (guestsHintEl) {
        guestsHintEl.textContent = `Maximum ${maxGuests} guests allowed for ${roomsCount} ${roomsCount === 1 ? "room" : "rooms"}.`;
    }
}

if (checkInInput && checkOutInput && priceSummary) {
    const pricePerNight = Number(priceSummary.getAttribute("data-price"));
    const subtotalRoller = createCurrencyRoller(subtotalTextEl);
    const totalRoller = createCurrencyRoller(totalPriceTextEl);

    function updatePriceSummary() {
        const checkInValue = checkInInput.value;
        const checkOutValue = checkOutInput.value;
        const roomsCount = roomsCountSelect ? Number(roomsCountSelect.value) || 1 : 1;

        if (roomsCountTextEl) {
            roomsCountTextEl.textContent = String(roomsCount);
        }

        if (checkInValue) {
            checkOutInput.min = checkInValue;
        }

        if (!checkInValue || !checkOutValue) {
            nightsCountEl.textContent = "0";
            subtotalRoller.setText("₹0");
            totalRoller.setText("Select dates");
            return;
        }

        const startDate = new Date(checkInValue + "T00:00:00");
        const endDate = new Date(checkOutValue + "T00:00:00");
        const diffInMs = endDate - startDate;
        const nights = Math.round(diffInMs / (1000 * 60 * 60 * 24));

        if (nights > 60) {
            nightsCountEl.textContent = String(nights);
            subtotalRoller.setText("-");
            totalRoller.setText("Max 60 nights per booking");
        } else if (nights > 0) {
            const total = nights * pricePerNight * roomsCount;
            nightsCountEl.textContent = String(nights);
            subtotalRoller.animateTo(total);
            totalRoller.animateTo(total);
        } else {
            nightsCountEl.textContent = "0";
            subtotalRoller.setText("₹0");
            totalRoller.setText("Check-out must be after check-in");
        }
    }

    checkInInput.addEventListener("change", updatePriceSummary);
    checkOutInput.addEventListener("change", updatePriceSummary);

    if (roomsCountSelect) {
        roomsCountSelect.addEventListener("change", () => {
            updateGuestOptions();
            updatePriceSummary();
        });
    }
}

if (bookingForm) {
    bookingForm.addEventListener("submit", () => {
        const submitBtn = bookingForm.querySelector(".booking-submit-btn");
        if (!submitBtn) return;

        if (window.StayoraLoading) {
            window.StayoraLoading.setButtonLoading(submitBtn, "Checking availability...", "sm");
            submitBtn.classList.add("is-loading");
            window.StayoraLoading.showStatusPill("Validating availability...", "Preparing secure checkout", [
                { delay: 1100, text: "Redirecting to checkout...", sub: "Almost ready" },
            ]);
            return;
        }

        submitBtn.disabled = true;
        submitBtn.classList.add("is-loading");
        const labelEl = submitBtn.querySelector(".booking-btn-label");
        if (labelEl) {
            labelEl.textContent = "Checking availability...";
        } else {
            submitBtn.textContent = "Checking availability...";
        }
    });
}
