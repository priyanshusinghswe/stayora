document.addEventListener("DOMContentLoaded", () => {
    const cancelButtons = document.querySelectorAll(".open-cancel-modal-btn");
    const modal = document.getElementById("cancelBookingModal");
    const backBtn = document.getElementById("cancelModalBackBtn");
    const closeBtn = document.getElementById("cancelModalCloseBtn");
    const confirmBtn = document.getElementById("cancelModalConfirmBtn");
    const confirmBtnLabel = confirmBtn ? confirmBtn.querySelector(".guest-btn-label") : null;
    const form = document.getElementById("cancelBookingForm");
    const stayNameText = document.getElementById("cancelModalStayName");
    const stayMetaText = document.getElementById("cancelModalStayMeta");
    const policyText = document.getElementById("cancelModalPolicy");
    const refundBox = document.getElementById("cancelModalRefundBox");
    const refundLabel = document.getElementById("cancelModalRefundLabel");
    const refundAmountText = document.getElementById("cancelModalRefundAmount");
    const refundText = document.getElementById("cancelModalRefund");

    if (!modal || !backBtn || !confirmBtn || !form) {
        return;
    }

    let closeTimerId = null;
    let lastTriggerButton = null;
    let isSubmitting = false;

    function lockBodyScroll() {
        const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
        if (scrollbarWidth > 0) {
            document.body.style.paddingRight = `${scrollbarWidth}px`;
        }
        document.body.classList.add("stayora-modal-open");
    }

    function unlockBodyScroll() {
        document.body.classList.remove("stayora-modal-open");
        document.body.style.paddingRight = "";
    }

    function openModal(button) {
        if (closeTimerId) {
            window.clearTimeout(closeTimerId);
            closeTimerId = null;
        }

        lastTriggerButton = button;
        isSubmitting = false;

        const bookingId = button.dataset.bookingId;
        const propertyTitle = button.dataset.propertyTitle || "";
        const roomType = button.dataset.roomType || "";
        const checkIn = button.dataset.checkIn || "";
        const checkOut = button.dataset.checkOut || "";
        const policy = button.dataset.policyText || "";
        const refundNote = button.dataset.refundNote || "";
        const refundPercent = Number(button.dataset.refundPercent || 0);
        const refundAmount = Number(button.dataset.refundAmount || 0);
        const formattedRefund = refundAmount.toLocaleString("en-IN");

        form.action = `/guest/bookings/${bookingId}/cancel?_method=PATCH`;

        if (stayNameText) {
            stayNameText.textContent = propertyTitle;
        }
        if (stayMetaText) {
            const metaParts = [];
            if (roomType) metaParts.push(roomType);
            if (checkIn && checkOut) metaParts.push(`${checkIn} - ${checkOut}`);
            stayMetaText.textContent = metaParts.join(" · ");
        }

        if (policyText) {
            policyText.textContent = policy;
        }
        if (refundText) {
            refundText.textContent = refundNote;
        }

        if (refundBox) {
            refundBox.classList.remove("is-full", "is-partial", "is-none");
            if (refundPercent === 100) {
                refundBox.classList.add("is-full");
                if (refundLabel) refundLabel.textContent = "Full Refund";
                if (refundAmountText) refundAmountText.textContent = `₹${formattedRefund} (100%)`;
            } else if (refundPercent > 0) {
                refundBox.classList.add("is-partial");
                if (refundLabel) refundLabel.textContent = "Partial Refund";
                if (refundAmountText) refundAmountText.textContent = `₹${formattedRefund} (${refundPercent}%)`;
            } else {
                refundBox.classList.add("is-none");
                if (refundLabel) refundLabel.textContent = "No Refund";
                if (refundAmountText) refundAmountText.textContent = "₹0";
            }
        }

        if (window.StayoraLoading) {
            window.StayoraLoading.clearButtonLoading(confirmBtn);
        } else {
            confirmBtn.disabled = false;
            confirmBtn.classList.remove("is-loading");
            if (confirmBtnLabel) {
                confirmBtnLabel.textContent = "Cancel Booking";
            } else {
                confirmBtn.textContent = "Cancel Booking";
            }
        }
        backBtn.disabled = false;
        if (closeBtn) closeBtn.disabled = false;

        modal.hidden = false;
        lockBodyScroll();

        void modal.offsetWidth;

        window.requestAnimationFrame(() => {
            modal.classList.add("is-open");
            backBtn.focus({ preventScroll: true });
        });
    }

    function closeModal() {
        if (isSubmitting || modal.hidden) {
            return;
        }

        modal.classList.remove("is-open");

        closeTimerId = window.setTimeout(() => {
            closeTimerId = null;
            if (!modal.classList.contains("is-open")) {
                modal.hidden = true;
                unlockBodyScroll();
                if (lastTriggerButton && typeof lastTriggerButton.focus === "function") {
                    lastTriggerButton.focus({ preventScroll: true });
                }
            }
        }, 230);
    }

    for (let btn of cancelButtons) {
        btn.addEventListener("click", () => {
            openModal(btn);
        });
    }

    backBtn.addEventListener("click", closeModal);
    if (closeBtn) {
        closeBtn.addEventListener("click", closeModal);
    }

    modal.addEventListener("click", (event) => {
        if (event.target === modal) {
            closeModal();
        }
    });

    document.addEventListener("keydown", (event) => {
        if (modal.hidden) {
            return;
        }

        if (event.key === "Escape") {
            closeModal();
            return;
        }

        if (event.key === "Tab") {
            const focusables = modal.querySelectorAll(
                'button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), [tabindex]:not([tabindex="-1"])'
            );
            if (!focusables.length) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];

            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }
    });

    form.addEventListener("submit", () => {
        isSubmitting = true;
        backBtn.disabled = true;
        if (closeBtn) closeBtn.disabled = true;
        if (window.StayoraLoading) {
            window.StayoraLoading.setButtonLoading(confirmBtn, "Cancelling...", "sm");
            window.StayoraLoading.showStatusPill("Cancelling booking...", "Updating reservation status");
            return;
        }
        confirmBtn.disabled = true;
        confirmBtn.classList.add("is-loading");
        if (confirmBtnLabel) {
            confirmBtnLabel.textContent = "Cancelling...";
        } else {
            confirmBtn.textContent = "Cancelling...";
        }
    });

    const reviewButtons = document.querySelectorAll(".open-review-modal-btn");
    const reviewModal = document.getElementById("reviewBookingModal");
    const reviewForm = document.getElementById("reviewBookingForm");
    const reviewPropertyText = document.getElementById("reviewModalProperty");
    const reviewRatingInput = document.getElementById("reviewRatingInput");
    const reviewRatingLabel = document.getElementById("reviewRatingLabel");
    const reviewCommentInput = document.getElementById("reviewCommentInput");
    const reviewCharCount = document.getElementById("reviewCharCount");
    const reviewCancelBtn = document.getElementById("reviewModalCancelBtn");
    const reviewSubmitBtn = document.getElementById("reviewModalSubmitBtn");
    const starButtons = document.querySelectorAll(".review-star-btn");

    const ratingLabels = {
        1: "1 / 5 - Poor",
        2: "2 / 5 - Fair",
        3: "3 / 5 - Good",
        4: "4 / 5 - Very Good",
        5: "5 / 5 - Excellent",
    };

    function setSelectedStars(starCount) {
        reviewRatingInput.value = String(starCount);
        if (reviewRatingLabel) {
            reviewRatingLabel.textContent = ratingLabels[starCount] || `${starCount} / 5`;
        }
        for (let starBtn of starButtons) {
            const num = Number(starBtn.dataset.star);
            if (num <= starCount) {
                starBtn.classList.add("is-selected");
            } else {
                starBtn.classList.remove("is-selected");
            }
        }
    }

    function openReviewModal(button) {
        const bookingId = button.dataset.bookingId;
        const propertyTitle = button.dataset.propertyTitle;

        reviewForm.action = `/guest/bookings/${bookingId}/review`;
        reviewPropertyText.textContent = `How was your stay at "${propertyTitle}"? Reviews are final once submitted.`;

        setSelectedStars(5);
        reviewCommentInput.value = "";
        if (reviewCharCount) {
            reviewCharCount.textContent = "0 / 1000";
        }
        if (window.StayoraLoading) {
            window.StayoraLoading.clearButtonLoading(reviewSubmitBtn);
        } else {
            reviewSubmitBtn.disabled = false;
            reviewSubmitBtn.textContent = "Submit Review";
        }

        reviewModal.hidden = false;
        document.body.classList.add("stayora-modal-open");

        window.requestAnimationFrame(() => {
            reviewModal.classList.add("is-open");
            reviewCommentInput.focus();
        });
    }

    function closeReviewModal() {
        reviewModal.classList.remove("is-open");
        document.body.classList.remove("stayora-modal-open");

        window.setTimeout(() => {
            if (!reviewModal.classList.contains("is-open")) {
                reviewModal.hidden = true;
            }
        }, 200);
    }

    if (reviewModal && reviewForm && reviewCancelBtn && reviewSubmitBtn) {
        for (let btn of reviewButtons) {
            btn.addEventListener("click", () => {
                openReviewModal(btn);
            });
        }

        for (let starBtn of starButtons) {
            starBtn.addEventListener("click", () => {
                const chosen = Number(starBtn.dataset.star);
                setSelectedStars(chosen);
            });
        }

        if (reviewCommentInput && reviewCharCount) {
            reviewCommentInput.addEventListener("input", () => {
                reviewCharCount.textContent = `${reviewCommentInput.value.length} / 1000`;
            });
        }

        reviewCancelBtn.addEventListener("click", closeReviewModal);

        reviewModal.addEventListener("click", (event) => {
            if (event.target === reviewModal) {
                closeReviewModal();
            }
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && !reviewModal.hidden) {
                closeReviewModal();
            }
        });

        reviewForm.addEventListener("submit", () => {
            if (window.StayoraLoading) {
                window.StayoraLoading.setButtonLoading(reviewSubmitBtn, "Submitting...", "sm");
                return;
            }
            reviewSubmitBtn.disabled = true;
            reviewSubmitBtn.textContent = "Submitting...";
        });
    }

    const confirmedModal = document.getElementById("bookingConfirmedModal");
    const confirmedDoneBtn = document.getElementById("confirmedModalDoneBtn");
    const confirmedCloseBtn = document.getElementById("confirmedModalCloseBtn");

    if (confirmedModal) {
        let confirmedCloseTimer = null;

        function closeConfirmedModal() {
            if (!confirmedModal.classList.contains("is-open")) return;
            confirmedModal.classList.remove("is-open");
            confirmedModal.setAttribute("aria-hidden", "true");

            confirmedCloseTimer = window.setTimeout(() => {
                confirmedCloseTimer = null;
                if (!confirmedModal.classList.contains("is-open")) {
                    confirmedModal.hidden = true;
                    unlockBodyScroll();
                }
            }, 180);
        }

        if (confirmedCloseTimer) {
            window.clearTimeout(confirmedCloseTimer);
        }
        lockBodyScroll();

        window.requestAnimationFrame(() => {
            confirmedModal.setAttribute("aria-hidden", "false");
            confirmedModal.classList.add("is-open");
            if (confirmedDoneBtn) {
                confirmedDoneBtn.focus({ preventScroll: true });
            }
        });

        if (confirmedDoneBtn) {
            confirmedDoneBtn.addEventListener("click", closeConfirmedModal);
        }
        if (confirmedCloseBtn) {
            confirmedCloseBtn.addEventListener("click", closeConfirmedModal);
        }

        confirmedModal.addEventListener("click", (event) => {
            if (event.target === confirmedModal) {
                closeConfirmedModal();
            }
        });

        document.addEventListener("keydown", (event) => {
            if (!confirmedModal.classList.contains("is-open")) return;

            if (event.key === "Escape") {
                closeConfirmedModal();
                return;
            }

            if (event.key === "Tab") {
                const focusables = confirmedModal.querySelectorAll(
                    'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
                );
                if (!focusables.length) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];

                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        });
    }
});
