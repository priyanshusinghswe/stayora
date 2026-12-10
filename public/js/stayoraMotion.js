(function () {
    const prefersReducedMotion =
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let progressBar = null;
    let progressTimer = null;
    let progressCompleteTimer = null;
    let progressValue = 0;

    let statusPill = null;
    let statusPillText = null;
    let statusPillSub = null;
    let statusPillStepTimers = [];

    function createSpinner(size) {
        const spinner = document.createElement("span");
        const sizeClass =
            size === "sm" || size === "lg" ? `stayora-spinner-${size}` : "stayora-spinner-md";
        spinner.className = `stayora-spinner ${sizeClass}`;
        spinner.setAttribute("aria-hidden", "true");

        for (let i = 0; i < 12; i += 1) {
            const tick = document.createElement("span");
            tick.className = "stayora-spinner-tick";
            spinner.appendChild(tick);
        }

        return spinner;
    }

    function setButtonLoading(button, label, size) {
        if (!button) return;
        if (!button.dataset.stayoraOriginalHtml) {
            button.dataset.stayoraOriginalHtml = button.innerHTML;
        }
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        button.classList.add("is-stayora-loading");
        button.textContent = "";
        button.appendChild(createSpinner(size || "sm"));

        const textSpan = document.createElement("span");
        textSpan.className = "stayora-btn-loading-text";
        textSpan.textContent = label || "Loading...";
        button.appendChild(textSpan);
    }

    function clearButtonLoading(button) {
        if (!button) return;
        button.classList.remove("is-stayora-loading", "is-loading");
        button.disabled = false;
        button.removeAttribute("aria-busy");
        if (button.dataset.stayoraOriginalHtml !== undefined) {
            button.innerHTML = button.dataset.stayoraOriginalHtml;
            delete button.dataset.stayoraOriginalHtml;
        }
    }

    function clearAllLoadingButtons() {
        document.querySelectorAll(".is-stayora-loading").forEach((btn) => {
            clearButtonLoading(btn);
        });
    }

    function ensureProgressBar() {
        if (progressBar) return progressBar;
        progressBar = document.createElement("div");
        progressBar.id = "stayoraProgressBar";
        progressBar.className = "stayora-progress-bar";
        progressBar.setAttribute("aria-hidden", "true");
        document.body.prepend(progressBar);
        return progressBar;
    }

    function resetProgress() {
        if (progressTimer) {
            window.clearInterval(progressTimer);
            progressTimer = null;
        }
        if (progressCompleteTimer) {
            window.clearTimeout(progressCompleteTimer);
            progressCompleteTimer = null;
        }
        progressValue = 0;
        if (!progressBar) return;
        progressBar.classList.remove("is-active", "is-completing");
        progressBar.style.transform = "scaleX(0)";
    }

    function startProgress() {
        if (prefersReducedMotion) return;
        const bar = ensureProgressBar();
        if (progressTimer) window.clearInterval(progressTimer);
        if (progressCompleteTimer) window.clearTimeout(progressCompleteTimer);

        progressValue = 0.2;
        bar.classList.remove("is-completing");
        bar.classList.add("is-active");
        bar.style.transform = `scaleX(${progressValue})`;

        progressTimer = window.setInterval(() => {
            const remaining = 0.88 - progressValue;
            if (remaining <= 0.01) {
                window.clearInterval(progressTimer);
                progressTimer = null;
                return;
            }
            progressValue += remaining * 0.18;
            bar.style.transform = `scaleX(${progressValue.toFixed(3)})`;
        }, 140);
    }

    function doneProgress() {
        if (prefersReducedMotion || !progressBar) return;
        if (progressTimer) {
            window.clearInterval(progressTimer);
            progressTimer = null;
        }
        progressValue = 1;
        progressBar.style.transform = "scaleX(1)";
        progressBar.classList.add("is-completing");

        progressCompleteTimer = window.setTimeout(() => {
            resetProgress();
        }, 380);
    }

    function ensureStatusPill() {
        if (statusPill) return statusPill;
        statusPill = document.createElement("div");
        statusPill.id = "stayoraStatusPill";
        statusPill.className = "stayora-status-pill";
        statusPill.setAttribute("role", "status");
        statusPill.setAttribute("aria-live", "polite");

        const spinner = createSpinner("md");
        const copy = document.createElement("div");
        copy.className = "stayora-status-pill-copy";

        statusPillText = document.createElement("span");
        statusPillText.className = "stayora-status-pill-text";

        statusPillSub = document.createElement("span");
        statusPillSub.className = "stayora-status-pill-sub";

        copy.appendChild(statusPillText);
        copy.appendChild(statusPillSub);
        statusPill.appendChild(spinner);
        statusPill.appendChild(copy);
        document.body.appendChild(statusPill);
        return statusPill;
    }

    function clearStatusStepTimers() {
        statusPillStepTimers.forEach((id) => window.clearTimeout(id));
        statusPillStepTimers = [];
    }

    function updateStatusPill(message, subtext) {
        if (!statusPillText) return;
        statusPillText.classList.add("is-updating");
        window.setTimeout(() => {
            if (!statusPillText) return;
            statusPillText.textContent = message || "";
            if (statusPillSub) {
                statusPillSub.textContent = subtext || "";
            }
            statusPillText.classList.remove("is-updating");
        }, 140);
    }

    function showStatusPill(message, subtext, steps) {
        ensureStatusPill();
        clearStatusStepTimers();
        statusPillText.textContent = message || "Processing...";
        statusPillSub.textContent = subtext || "";

        window.requestAnimationFrame(() => {
            statusPill.classList.add("is-visible");
        });

        if (Array.isArray(steps) && steps.length > 0) {
            steps.forEach((step) => {
                const timerId = window.setTimeout(() => {
                    updateStatusPill(step.text, step.sub || "");
                }, step.delay || 1400);
                statusPillStepTimers.push(timerId);
            });
        }
    }

    function hideStatusPill() {
        clearStatusStepTimers();
        if (!statusPill) return;
        statusPill.classList.remove("is-visible");
    }

    function observeImages() {
        // Images decode natively off-main-thread via decoding="async" with zero JS opacity gating
    }

    function initBrandIntro() {
        const html = document.documentElement;
        const overlay = document.getElementById("stayoraIntro");

        if (!html.classList.contains("stayora-intro-pending")) {
            if (overlay) overlay.remove();
            return;
        }

        if (!overlay || prefersReducedMotion) {
            html.classList.remove("stayora-intro-pending");
            if (overlay) overlay.remove();
            return;
        }

        let dismissed = false;
        const dismissIntro = () => {
            if (dismissed) return;
            dismissed = true;
            overlay.classList.add("is-exiting");
            window.setTimeout(() => {
                html.classList.remove("stayora-intro-pending");
                overlay.remove();
            }, 360);
        };

        window.setTimeout(dismissIntro, 600);
        window.setTimeout(() => {
            if (!dismissed) dismissIntro();
        }, 1050);
    }

    function countFormFiles(form) {
        let total = 0;
        const inputs = form.querySelectorAll('input[type="file"]');
        inputs.forEach((input) => {
            if (input.files && input.files.length) {
                total += input.files.length;
            }
        });
        return total;
    }

    function resolveFormLoadingConfig(form, submitBtn) {
        const action = (form.getAttribute("action") || "").toLowerCase();
        const btnText = (submitBtn ? submitBtn.textContent : "").trim().toLowerCase();

        if (form.id === "bookingForm") {
            return {
                label: "Confirming...",
                pill: {
                    text: "Verifying availability...",
                    sub: "Securing your stay",
                    steps: [{ delay: 1100, text: "Confirming booking...", sub: "Almost ready" }],
                },
            };
        }

        if (form.id === "cancelBookingForm") {
            return {
                label: "Cancelling...",
                pill: {
                    text: "Cancelling booking...",
                    sub: "Updating reservation status",
                },
            };
        }

        if (form.id === "reviewBookingForm") {
            return {
                label: "Submitting...",
                pill: null,
            };
        }

        if (form.id === "newListingForm") {
            const isEdit = btnText.includes("save") || action.includes("_method=put");
            const fileCount = countFormFiles(form);
            if (fileCount > 0) {
                const photoWord = fileCount === 1 ? "photo" : "photos";
                return {
                    label: isEdit ? "Saving..." : "Publishing...",
                    pill: {
                        text: `Uploading ${fileCount} ${photoWord}...`,
                        sub: "Optimising images for Stayora",
                        steps: [
                            {
                                delay: 1700,
                                text: isEdit ? "Saving listing changes..." : "Publishing your stay...",
                                sub: "Almost done",
                            },
                        ],
                    },
                };
            }
            return {
                label: isEdit ? "Saving..." : "Publishing...",
                pill: {
                    text: isEdit ? "Saving listing changes..." : "Publishing your stay...",
                    sub: "",
                },
            };
        }

        if (form.id === "roomForm") {
            const fileCount = countFormFiles(form);
            if (fileCount > 0) {
                const photoWord = fileCount === 1 ? "photo" : "photos";
                return {
                    label: "Saving...",
                    pill: {
                        text: `Uploading ${fileCount} room ${photoWord}...`,
                        sub: "Preparing room gallery",
                        steps: [{ delay: 1600, text: "Saving room details...", sub: "Almost done" }],
                    },
                };
            }
            return {
                label: "Saving...",
                pill: {
                    text: "Saving room details...",
                    sub: "",
                },
            };
        }

        if (form.enctype === "multipart/form-data") {
            const fileCount = countFormFiles(form);
            return {
                label: "Uploading...",
                pill: {
                    text: fileCount > 0 ? `Uploading ${fileCount} ${fileCount === 1 ? "file" : "files"}...` : "Saving changes...",
                    sub: "",
                },
            };
        }

        if (action.includes("/authenticate/login")) {
            return { label: "Signing in...", pill: null };
        }
        if (action.includes("/authenticate/signup")) {
            return { label: "Creating account...", pill: null };
        }
        if (action.includes("verify") || action.includes("otp")) {
            return { label: "Verifying...", pill: null };
        }
        if (action.includes("forgot")) {
            return { label: "Sending code...", pill: null };
        }
        if (action.includes("reset")) {
            return { label: "Updating password...", pill: null };
        }
        if (action.includes("delete") || btnText.includes("delete")) {
            return { label: "Removing...", pill: null };
        }
        if (btnText.includes("apply") || btnText.includes("search")) {
            return { label: "Searching...", pill: null };
        }
        if (btnText.includes("save") || btnText.includes("update")) {
            return { label: "Saving...", pill: null };
        }

        return { label: "Processing...", pill: null };
    }

    function initNavigationAndForms() {
        ensureProgressBar();

        document.addEventListener("click", (event) => {
            if (event.defaultPrevented || event.button !== 0) return;
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

            const link = event.target.closest("a[href]");
            if (!link) return;
            if (link.target && link.target !== "_self") return;
            if (link.hasAttribute("download")) return;
            if (link.dataset.stayoraAsync === "true") return;

            const rawHref = link.getAttribute("href") || "";
            if (
                !rawHref ||
                rawHref.startsWith("#") ||
                rawHref.startsWith("mailto:") ||
                rawHref.startsWith("tel:") ||
                rawHref.startsWith("javascript:")
            ) {
                return;
            }

            try {
                const targetUrl = new URL(link.href, window.location.href);
                if (targetUrl.origin !== window.location.origin) return;
                if (
                    targetUrl.pathname === window.location.pathname &&
                    targetUrl.search === window.location.search &&
                    targetUrl.hash
                ) {
                    return;
                }
                startProgress();
            } catch (err) {
            }
        });

        document.addEventListener("submit", (event) => {
            if (event.defaultPrevented) return;
            const form = event.target;
            if (!form || form.target === "_blank") return;
            if (form.classList.contains("filter-form")) return;

            startProgress();

            const submitBtn =
                (event.submitter && event.submitter.tagName === "BUTTON" ? event.submitter : null) ||
                form.querySelector('button[type="submit"]:not(:disabled)');

            if (!submitBtn || submitBtn.classList.contains("is-stayora-loading") || submitBtn.classList.contains("is-loading")) return;
            if (submitBtn.classList.contains("nav-search-btn")) return;

            const config = resolveFormLoadingConfig(form, submitBtn);
            setButtonLoading(submitBtn, submitBtn.dataset.loadingLabel || config.label, "sm");

            if (config.pill) {
                showStatusPill(config.pill.text, config.pill.sub, config.pill.steps);
            }
        });

        window.addEventListener("pageshow", () => {
            resetProgress();
            hideStatusPill();
            clearAllLoadingButtons();
            document.documentElement.classList.remove("stayora-intro-pending");
            const overlay = document.getElementById("stayoraIntro");
            if (overlay) overlay.remove();
        });
    }

    function initSegmentedTabs() {
        const tabGroups = document.querySelectorAll(".guest-tabs, .admin-tabs");
        if (tabGroups.length === 0) return;

        tabGroups.forEach((group) => {
            const tabs = Array.from(group.querySelectorAll("a"));
            const activeTab = group.querySelector("a.is-active");
            if (tabs.length < 2 || !activeTab) return;

            group.classList.add("has-sliding-thumb");

            const thumb = document.createElement("span");
            thumb.className = "segmented-thumb";
            thumb.setAttribute("aria-hidden", "true");
            group.prepend(thumb);

            const moveThumb = (target, instant) => {
                if (instant || prefersReducedMotion) {
                    thumb.style.transition = "none";
                } else {
                    thumb.style.transition = "";
                }

                const left = target.offsetLeft;
                const top = target.offsetTop;
                const width = target.offsetWidth;
                const height = target.offsetHeight;

                thumb.style.top = `${top}px`;
                thumb.style.width = `${width}px`;
                thumb.style.height = `${height}px`;
                thumb.style.transform = `translate3d(${left}px, 0, 0)`;

                if (instant) {
                    void thumb.offsetWidth;
                    thumb.style.transition = "";
                }
            };

            moveThumb(activeTab, true);

            tabs.forEach((tab) => {
                tab.addEventListener("click", () => {
                    tabs.forEach((t) => t.classList.remove("is-active"));
                    tab.classList.add("is-active");
                    moveThumb(tab, false);
                });
            });

            window.addEventListener(
                "resize",
                () => {
                    const current = group.querySelector("a.is-active") || activeTab;
                    moveThumb(current, true);
                },
                { passive: true }
            );
        });
    }

    window.StayoraLoading = {
        createSpinner,
        setButtonLoading,
        clearButtonLoading,
        startProgress,
        doneProgress,
        resetProgress,
        showStatusPill,
        updateStatusPill,
        hideStatusPill,
        observeImages,
    };

    document.addEventListener("DOMContentLoaded", () => {
        initBrandIntro();
        initNavigationAndForms();
        observeImages(document);
        initSegmentedTabs();
    });
})();
