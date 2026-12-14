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

    /* ======================================================================
       COHESIVE INNER-PAGE MOTION (Discovery, Listings, Show, Editorial, Auth, Dashboards)
       Skipped on Saltline homepage (.sl-home) and when prefers-reduced-motion is set.
       ====================================================================== */
    function initInnerPageMotion() {
        if (prefersReducedMotion) return;
        if (document.querySelector(".sl-home")) return;

        initInnerHeadingBlur();
        initInnerScrollReveals();
        initSpotlightCards();
        initKpiCountUp();
        initFaqAccordions();
        initAuthFeedbackMotion();
        initCategoryDockSlider();
    }

    function initInnerHeadingBlur() {
        const headings = document.querySelectorAll(
            ".destinations-page .info-title, .categories-showcase .cat-title, .stayora-doc-page .info-title, .listings-section .listings-heading, .show-page .show-title, .host-page .host-title, .admin-page .admin-title"
        );
        headings.forEach((heading) => {
            if (heading.children.length > 0) return;
            const text = (heading.textContent || "").trim();
            if (!text) return;
            const words = text.split(/\s+/);
            heading.textContent = "";
            const spans = [];
            words.forEach((word, idx) => {
                const sp = document.createElement("span");
                sp.className = "sm-word";
                sp.textContent = word;
                sp.style.transitionDelay = `${Math.min(idx, 10) * 38}ms`;
                heading.appendChild(sp);
                spans.push(sp);
                if (idx < words.length - 1) {
                    heading.appendChild(document.createTextNode(" "));
                }
            });
            window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => {
                    spans.forEach((sp) => sp.classList.add("is-in"));
                });
            });
        });
    }

    function initInnerScrollReveals() {
        if (typeof IntersectionObserver === "undefined") return;

        const selector = [
            ".destination-card",
            ".cat-card",
            ".listings-section .listing-card",
            ".room-card",
            ".review-card",
            ".similar-stay-card",
            ".feature-tile",
            ".stayora-vision-card",
            ".founder-card",
            ".info-cta-bar",
            ".host-listing-card",
            ".admin-listing-card",
        ].join(", ");

        const nodes = Array.from(document.querySelectorAll(selector));
        if (nodes.length === 0) return;

        const cutoffY = window.innerHeight * 0.94;
        const belowFold = [];

        nodes.forEach((el) => {
            const rect = el.getBoundingClientRect();
            if (rect.top > cutoffY) {
                belowFold.push(el);
            }
        });

        if (belowFold.length === 0) return;

        const io = new IntersectionObserver(
            (entries) => {
                let batch = 0;
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    const target = entry.target;
                    target.style.transitionDelay = `${Math.min(batch, 6) * 45}ms`;
                    batch += 1;
                    target.classList.add("is-in");
                    io.unobserve(target);
                }
            },
            { threshold: 0.08, rootMargin: "0px 0px -30px 0px" }
        );

        belowFold.forEach((el) => {
            el.classList.add("sm-reveal");
            io.observe(el);
        });
    }

    function initSpotlightCards() {
        const canHover =
            window.matchMedia &&
            window.matchMedia("(hover: hover) and (pointer: fine)").matches;
        if (!canHover) return;

        const cards = document.querySelectorAll(
            ".destination-card, .stayora-stat-tile, .stayora-value-card, .stayora-topic-card, .admin-kpi-card, .founder-card"
        );
        cards.forEach((card) => {
            let cachedRect = null;
            card.classList.add("sm-spotlight");
            card.addEventListener(
                "pointerenter",
                () => {
                    cachedRect = card.getBoundingClientRect();
                },
                { passive: true }
            );
            card.addEventListener(
                "pointerleave",
                () => {
                    cachedRect = null;
                },
                { passive: true }
            );
            card.addEventListener(
                "pointermove",
                (event) => {
                    const rect = cachedRect || card.getBoundingClientRect();
                    card.style.setProperty("--sm-mx", `${(event.clientX - rect.left).toFixed(1)}px`);
                    card.style.setProperty("--sm-my", `${(event.clientY - rect.top).toFixed(1)}px`);
                },
                { passive: true }
            );
        });
    }

    function initKpiCountUp() {
        if (typeof IntersectionObserver === "undefined") return;

        const targets = document.querySelectorAll(
            ".admin-kpi-value, .stayora-stat-num, .host-bookings-badge, .guest-stat-val"
        );
        if (targets.length === 0) return;

        const io = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    const el = entry.target;
                    const raw = (el.textContent || "").trim();
                    const match = raw.match(/^([₹]?)([\d,]+)(\+|%)?$/);
                    if (match) {
                        const prefix = match[1] || "";
                        const numeric = Number(match[2].replace(/,/g, ""));
                        const suffix = match[3] || "";
                        if (Number.isFinite(numeric) && numeric > 0) {
                            const duration = 760;
                            const t0 = performance.now();
                            const step = (now) => {
                                const p = Math.min(1, (now - t0) / duration);
                                const eased = 1 - Math.pow(1 - p, 3);
                                const val = Math.round(numeric * eased);
                                el.textContent = `${prefix}${val.toLocaleString("en-IN")}${suffix}`;
                                if (p < 1) window.requestAnimationFrame(step);
                                else el.textContent = raw;
                            };
                            window.requestAnimationFrame(step);
                        }
                    }
                    io.unobserve(el);
                }
            },
            { threshold: 0.25 }
        );

        targets.forEach((el) => io.observe(el));
    }

    function initFaqAccordions() {
        const items = document.querySelectorAll("details.faq-item");
        if (items.length === 0) return;

        items.forEach((details) => {
            const summary = details.querySelector("summary");
            const answer = details.querySelector(".faq-answer");
            if (!summary || !answer || typeof answer.animate !== "function") return;

            let anim = null;
            summary.addEventListener("click", (event) => {
                event.preventDefault();
                if (anim) anim.cancel();

                if (details.open) {
                    const startH = answer.offsetHeight;
                    anim = answer.animate(
                        [
                            { height: `${startH}px`, opacity: 1 },
                            { height: "0px", opacity: 0 },
                        ],
                        { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
                    );
                    anim.onfinish = () => {
                        details.open = false;
                        answer.style.height = "";
                        anim = null;
                    };
                } else {
                    details.open = true;
                    const endH = answer.scrollHeight;
                    anim = answer.animate(
                        [
                            { height: "0px", opacity: 0 },
                            { height: `${endH}px`, opacity: 1 },
                        ],
                        { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
                    );
                    anim.onfinish = () => {
                        answer.style.height = "";
                        anim = null;
                    };
                }
            });
        });
    }

    function initAuthFeedbackMotion() {
        const card = document.querySelector(".auth-editorial-card, .otp-card");
        if (!card) return;

        const hasError = Boolean(document.querySelector(".flash-error"));
        if (hasError) {
            card.classList.add("is-auth-shake");
        } else {
            card.classList.add("is-auth-enter");
        }
    }

    function initCategoryDockSlider() {
        const dock = document.querySelector(".cat-dock[data-cat-dock]");
        if (!dock) return;
        const pills = Array.from(dock.querySelectorAll(".cat-dock-pill"));
        if (pills.length < 2) return;

        dock.classList.add("has-sm-slider");
        const slider = document.createElement("span");
        slider.className = "cat-dock-slider";
        slider.setAttribute("aria-hidden", "true");
        dock.prepend(slider);

        const moveTo = (el) => {
            if (!el) return;
            slider.style.width = `${el.offsetWidth}px`;
            slider.style.transform = `translate3d(${el.offsetLeft}px, 0, 0)`;
            slider.classList.add("is-visible");
        };

        const syncActive = () => {
            const active = dock.querySelector(".cat-dock-pill.is-active") || pills[0];
            moveTo(active);
        };

        pills.forEach((pill) => {
            pill.addEventListener("mouseenter", () => moveTo(pill));
            pill.addEventListener("click", () => {
                window.setTimeout(syncActive, 40);
            });
        });

        dock.addEventListener("mouseleave", syncActive);
        window.addEventListener("resize", syncActive, { passive: true });

        if (typeof MutationObserver !== "undefined") {
            const mo = new MutationObserver(syncActive);
            pills.forEach((pill) => mo.observe(pill, { attributes: true, attributeFilter: ["class"] }));
        }

        window.requestAnimationFrame(syncActive);
    }

    document.addEventListener("DOMContentLoaded", () => {
        initBrandIntro();
        initNavigationAndForms();
        observeImages(document);
        initSegmentedTabs();
        initInnerPageMotion();
    });
})();
