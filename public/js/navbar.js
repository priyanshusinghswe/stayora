document.addEventListener("DOMContentLoaded", () => {
    const demoBanner = document.getElementById("demoBanner");
    if (demoBanner) {
        // Keep fixed/sticky nav offsets synced when the banner wraps on narrow viewports
        const syncBannerHeight = () => {
            document.documentElement.style.setProperty("--demo-banner-h", `${demoBanner.offsetHeight}px`);
        };
        syncBannerHeight();
        if (typeof ResizeObserver === "function") {
            new ResizeObserver(syncBannerHeight).observe(demoBanner);
        } else {
            window.addEventListener("resize", syncBannerHeight, { passive: true });
        }
    }

    const demoModal = document.getElementById("demoModal");
    const demoModalAck = document.getElementById("demoModalAck");
    if (demoModal && demoModalAck) {
        const isAcked = () => {
            try {
                return window.sessionStorage.getItem("stayora_demo_ack") === "1";
            } catch (_err) {
                return false;
            }
        };

        if (!isAcked()) {
            const prevOverflow = document.body.style.overflow;
            const prevFocused = document.activeElement;
            demoModal.hidden = false;
            document.body.style.overflow = "hidden";
            if (typeof demoModalAck.focus === "function") demoModalAck.focus();

            const onModalKeydown = (event) => {
                if (demoModal.hidden) return;
                if (event.key === "Tab") {
                    event.preventDefault();
                    if (typeof demoModalAck.focus === "function") demoModalAck.focus();
                    return;
                }
                if (event.key === "Escape") {
                    event.preventDefault();
                    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
                    if (typeof event.stopPropagation === "function") event.stopPropagation();
                    dismissModal(true);
                }
            };

            const dismissModal = (persist = true) => {
                if (demoModal.hidden) return;
                demoModal.hidden = true;
                document.body.style.overflow = prevOverflow;
                document.removeEventListener("keydown", onModalKeydown, true);
                if (persist) {
                    try {
                        window.sessionStorage.setItem("stayora_demo_ack", "1");
                    } catch (_err) {
                    }
                }
                if (
                    prevFocused &&
                    prevFocused !== document.body &&
                    prevFocused.isConnected !== false &&
                    typeof prevFocused.focus === "function"
                ) {
                    prevFocused.focus();
                }
            };

            demoModalAck.addEventListener("click", () => dismissModal(true));
            // Capture phase ensures Escape dismisses only #demoModal, not background modals
            document.addEventListener("keydown", onModalKeydown, true);
            window.addEventListener("pageshow", () => {
                if (!demoModal.hidden && isAcked()) {
                    dismissModal(false);
                }
            });
        }
    }

    const navToggle = document.getElementById("navToggle");
    const navMenu = document.getElementById("navMenu");

    if (navToggle && navMenu) {
        const closeMenu = () => {
            navMenu.classList.remove("is-open");
            navToggle.setAttribute("aria-expanded", "false");
        };

        navToggle.addEventListener("click", () => {
            const isOpen = navMenu.classList.toggle("is-open");
            navToggle.setAttribute("aria-expanded", String(isOpen));
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                closeMenu();
            }
        });

        document.addEventListener("click", (event) => {
            if (!navToggle.contains(event.target) && !navMenu.contains(event.target)) {
                closeMenu();
            }
        });
    }

    const flashToasts = Array.from(document.querySelectorAll(".flash-toast"));
    flashToasts.forEach((toast, idx) => {
        const closeBtn = toast.querySelector(".flash-close");
        let dismissed = false;
        let remainingMs = 5000;
        let startedAt = Date.now();
        let hideTimer = null;

        const dismissToast = () => {
            if (dismissed) return;
            dismissed = true;
            if (hideTimer) window.clearTimeout(hideTimer);
            toast.classList.remove("is-visible");
            toast.classList.add("is-hiding");
            window.setTimeout(() => {
                toast.remove();
            }, 360);
        };

        const scheduleHide = (delay) => {
            if (dismissed) return;
            startedAt = Date.now();
            hideTimer = window.setTimeout(dismissToast, Math.max(delay, 300));
        };

        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                window.setTimeout(() => {
                    if (!dismissed) {
                        toast.classList.add("is-visible");
                        scheduleHide(remainingMs);
                    }
                }, 40 + idx * 75);
            });
        });

        toast.addEventListener("pointerenter", () => {
            if (dismissed || !hideTimer) return;
            window.clearTimeout(hideTimer);
            hideTimer = null;
            remainingMs = Math.max(1200, remainingMs - (Date.now() - startedAt));
        });

        toast.addEventListener("pointerleave", () => {
            if (dismissed || hideTimer) return;
            scheduleHide(remainingMs);
        });

        if (closeBtn) {
            closeBtn.addEventListener("click", dismissToast);
        }
    });

    const openTargetedFaq = () => {
        if (!window.location.hash) return;
        const targetId = decodeURIComponent(window.location.hash.slice(1));
        const targetEl = document.getElementById(targetId);
        if (targetEl && targetEl.tagName === "DETAILS") {
            targetEl.open = true;
            window.requestAnimationFrame(() => {
                targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
            });
        }
    };

    openTargetedFaq();
    window.addEventListener("hashchange", openTargetedFaq);

    const siteHeader = document.querySelector(".site-header");
    if (siteHeader) {
        const isListingsPage = Boolean(document.querySelector(".listings-section"));
        let scrollRaf = 0;
        let lastScrolled = null;
        let lastScrollY = window.scrollY;
        let lastHidden = false;

        const syncHeaderScroll = () => {
            scrollRaf = 0;
            const y = window.scrollY;
            const isScrolled = y > 24;
            if (isScrolled !== lastScrolled) {
                lastScrolled = isScrolled;
                siteHeader.classList.toggle("is-scrolled", isScrolled);
            }

            if (isListingsPage) {
                const profileOpen = Boolean(document.querySelector("#navProfile.is-open"));
                const menuOpen = Boolean(document.querySelector("#navMenu.is-open"));
                const delta = y - lastScrollY;
                let nextHidden = lastHidden;
                if (y < 88 || profileOpen || menuOpen) {
                    nextHidden = false;
                } else if (delta > 8) {
                    nextHidden = true;
                } else if (delta < -6) {
                    nextHidden = false;
                }
                if (nextHidden !== lastHidden) {
                    lastHidden = nextHidden;
                    siteHeader.classList.toggle("is-auto-hidden", nextHidden);
                }
            }
            lastScrollY = y;
        };
        const onScroll = () => {
            if (!scrollRaf) {
                scrollRaf = window.requestAnimationFrame(syncHeaderScroll);
            }
        };
        syncHeaderScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
    }

    // Cursor-following radial glow listeners removed for calm, zero-overhead 165Hz rendering

    /* Nav menu pure CSS hover highlight (zero width/height layout thrash at 165Hz) */

    const navProfile = document.getElementById("navProfile");
    const navProfileTrigger = document.getElementById("navProfileTrigger");
    const navProfileMenu = document.getElementById("navProfileMenu");

    if (navProfile && navProfileTrigger && navProfileMenu) {
        const profileItems = Array.from(navProfileMenu.querySelectorAll(".nav-profile-item"));
        let profileCloseTimer = null;
        let profileMaskRaf = 0;
        let profileScrollTimer = null;
        let profileOpenedByHoverAt = 0;

        const syncProfileScrollMasks = () => {
            profileMaskRaf = 0;
            const maxScroll = navProfileMenu.scrollHeight - navProfileMenu.clientHeight;
            navProfileMenu.classList.toggle("can-scroll-top", navProfileMenu.scrollTop > 6);
            navProfileMenu.classList.toggle(
                "can-scroll-bottom",
                maxScroll > 6 && navProfileMenu.scrollTop < maxScroll - 6
            );
        };

        const scheduleProfileMasks = () => {
            if (!profileMaskRaf) {
                profileMaskRaf = window.requestAnimationFrame(syncProfileScrollMasks);
            }
        };

        navProfileMenu.addEventListener(
            "scroll",
            () => {
                scheduleProfileMasks();
                navProfileMenu.classList.add("is-scrolling");
                if (profileScrollTimer) window.clearTimeout(profileScrollTimer);
                profileScrollTimer = window.setTimeout(() => {
                    navProfileMenu.classList.remove("is-scrolling");
                    profileScrollTimer = null;
                }, 130);
            },
            { passive: true }
        );

        const cancelProfileClose = () => {
            if (profileCloseTimer) {
                window.clearTimeout(profileCloseTimer);
                profileCloseTimer = null;
            }
        };

        const openProfile = () => {
            cancelProfileClose();
            if (!navProfile.classList.contains("is-open")) {
                document.dispatchEvent(new CustomEvent("stayora:popover-open", { detail: { source: "profile" } }));
                navProfile.classList.add("is-open");
                navProfileTrigger.setAttribute("aria-expanded", "true");
                scheduleProfileMasks();
            }
        };

        const closeProfile = () => {
            cancelProfileClose();
            if (!navProfile.classList.contains("is-open")) return;
            navProfile.classList.remove("is-open");
            navProfileTrigger.setAttribute("aria-expanded", "false");
        };

        const scheduleProfileClose = () => {
            cancelProfileClose();
            profileCloseTimer = window.setTimeout(() => {
                closeProfile();
            }, 160);
        };

        const isDesktopHover = () =>
            window.innerWidth >= 901 &&
            window.matchMedia &&
            window.matchMedia("(hover: hover) and (pointer: fine)").matches;

        navProfile.addEventListener("pointerenter", () => {
            if (isDesktopHover()) {
                if (!navProfile.classList.contains("is-open")) {
                    profileOpenedByHoverAt = Date.now();
                }
                openProfile();
            }
        });

        navProfile.addEventListener("pointerleave", () => {
            if (isDesktopHover()) {
                scheduleProfileClose();
            }
        });

        navProfileTrigger.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (navProfile.classList.contains("is-open")) {
                if (Date.now() - profileOpenedByHoverAt < 400) {
                    profileOpenedByHoverAt = 0;
                    return;
                }
                closeProfile();
            } else {
                profileOpenedByHoverAt = 0;
                openProfile();
            }
        });

        const focusProfileItem = (idx) => {
            if (profileItems.length === 0) return;
            const target = profileItems[(idx + profileItems.length) % profileItems.length];
            if (target) {
                target.focus();
                target.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }
        };

        navProfileTrigger.addEventListener("keydown", (event) => {
            if (event.key === "ArrowDown") {
                event.preventDefault();
                openProfile();
                focusProfileItem(0);
            } else if (event.key === "ArrowUp") {
                event.preventDefault();
                openProfile();
                focusProfileItem(profileItems.length - 1);
            } else if (event.key === "Escape") {
                closeProfile();
            }
        });

        navProfileMenu.addEventListener("keydown", (event) => {
            const currentIdx = profileItems.indexOf(document.activeElement);
            if (event.key === "ArrowDown") {
                event.preventDefault();
                focusProfileItem(currentIdx + 1);
            } else if (event.key === "ArrowUp") {
                event.preventDefault();
                focusProfileItem(currentIdx <= 0 ? profileItems.length - 1 : currentIdx - 1);
            } else if (event.key === "Home") {
                event.preventDefault();
                focusProfileItem(0);
            } else if (event.key === "End") {
                event.preventDefault();
                focusProfileItem(profileItems.length - 1);
            } else if (event.key === "Escape") {
                event.preventDefault();
                closeProfile();
                navProfileTrigger.focus();
            }
        });

        window.addEventListener("resize", scheduleProfileMasks, { passive: true });

        document.addEventListener("stayora:popover-open", (event) => {
            if (event.detail && event.detail.source !== "profile") {
                closeProfile();
            }
        });

        document.addEventListener("click", (event) => {
            if (!navProfile.contains(event.target)) {
                closeProfile();
            }
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                closeProfile();
            }
        });
    }

    const searchForm = document.getElementById("navSearchForm");
    const searchInput = document.getElementById("navSearchInput");
    const searchPopover = document.getElementById("navSearchPopover");

    if (searchForm && searchInput && searchPopover) {
        const popoverList = document.getElementById("navPopoverList");
        const items = Array.from(searchPopover.querySelectorAll(".nav-popover-item"));
        const kickerEl = document.getElementById("navPopoverKicker");
        const countEl = document.getElementById("navPopoverCount");
        const emptyEl = document.getElementById("navPopoverEmpty");
        const queryEl = document.getElementById("navPopoverQuery");
        let activeIndex = -1;
        let scrollMaskRaf = 0;
        let scrollCalmTimer = null;

        const syncScrollMasks = () => {
            scrollMaskRaf = 0;
            if (!popoverList) return;
            const maxScroll = popoverList.scrollHeight - popoverList.clientHeight;
            const canTop = popoverList.scrollTop > 6;
            const canBottom = maxScroll > 6 && popoverList.scrollTop < maxScroll - 6;
            popoverList.classList.toggle("can-scroll-top", canTop);
            popoverList.classList.toggle("can-scroll-bottom", canBottom);
            searchPopover.classList.toggle("is-scrolled-top", canTop);
        };

        const scheduleScrollMasks = () => {
            if (!scrollMaskRaf) {
                scrollMaskRaf = window.requestAnimationFrame(syncScrollMasks);
            }
        };

        if (popoverList) {
            popoverList.addEventListener(
                "scroll",
                () => {
                    scheduleScrollMasks();
                    popoverList.classList.add("is-scrolling");
                    if (scrollCalmTimer) window.clearTimeout(scrollCalmTimer);
                    scrollCalmTimer = window.setTimeout(() => {
                        popoverList.classList.remove("is-scrolling");
                        scrollCalmTimer = null;
                    }, 130);
                },
                { passive: true }
            );
        }

        const getVisibleItems = () => items.filter((item) => !item.hidden);

        const setActiveIndex = (nextIndex) => {
            const visible = getVisibleItems();
            for (const item of items) {
                item.classList.remove("is-active");
                item.setAttribute("aria-selected", "false");
            }
            if (visible.length === 0 || nextIndex < 0) {
                activeIndex = -1;
                return;
            }
            activeIndex = (nextIndex + visible.length) % visible.length;
            const current = visible[activeIndex];
            current.classList.add("is-active");
            current.setAttribute("aria-selected", "true");
            current.scrollIntoView({ block: "nearest", behavior: "smooth" });
        };

        const filterCities = () => {
            const q = searchInput.value.trim().toLowerCase();
            let visibleCount = 0;

            for (const item of items) {
                const hay = item.dataset.search || "";
                const matches = q === "" || hay.includes(q);
                item.hidden = !matches;
                if (matches) visibleCount += 1;
            }

            if (kickerEl) {
                kickerEl.textContent = q ? "Matching destinations" : "Popular destinations";
            }
            if (countEl) {
                countEl.textContent =
                    q === "" ? "Pan India" : `${visibleCount} ${visibleCount === 1 ? "city" : "cities"}`;
            }
            if (emptyEl && queryEl) {
                emptyEl.hidden = visibleCount > 0;
                queryEl.textContent = searchInput.value.trim();
            }

            if (popoverList) {
                popoverList.scrollTop = 0;
            }
            setActiveIndex(-1);
            scheduleScrollMasks();
        };

        const openPopover = () => {
            const wasOpen = searchForm.classList.contains("is-open");
            filterCities();
            if (!wasOpen) {
                document.dispatchEvent(new CustomEvent("stayora:popover-open", { detail: { source: "navbar" } }));
                searchForm.classList.add("is-open");
                searchInput.setAttribute("aria-expanded", "true");
                scheduleScrollMasks();
            }
        };

        const closePopover = () => {
            if (!searchForm.classList.contains("is-open")) return;
            searchForm.classList.remove("is-open");
            searchInput.setAttribute("aria-expanded", "false");
            setActiveIndex(-1);
        };

        document.addEventListener("stayora:popover-open", (event) => {
            if (event.detail && event.detail.source !== "navbar") {
                closePopover();
            }
        });

        document.addEventListener("stayora:navbar-search-hide", () => {
            closePopover();
            if (document.activeElement === searchInput) {
                searchInput.blur();
            }
        });

        searchInput.addEventListener("focus", openPopover);
        searchInput.addEventListener("click", openPopover);
        searchInput.addEventListener("input", () => {
            if (!searchForm.classList.contains("is-open")) {
                document.dispatchEvent(new CustomEvent("stayora:popover-open", { detail: { source: "navbar" } }));
                searchForm.classList.add("is-open");
                searchInput.setAttribute("aria-expanded", "true");
            }
            filterCities();
        });

        searchInput.addEventListener("keydown", (event) => {
            if (!searchForm.classList.contains("is-open")) {
                if (event.key === "ArrowDown") {
                    openPopover();
                    setActiveIndex(0);
                    event.preventDefault();
                }
                return;
            }

            if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex(activeIndex + 1);
            } else if (event.key === "ArrowUp") {
                event.preventDefault();
                const visible = getVisibleItems();
                setActiveIndex(activeIndex <= 0 ? visible.length - 1 : activeIndex - 1);
            } else if (event.key === "Enter" && activeIndex >= 0) {
                const visible = getVisibleItems();
                if (visible[activeIndex]) {
                    event.preventDefault();
                    searchInput.value = visible[activeIndex].dataset.city || "";
                    closePopover();
                    searchForm.submit();
                }
            } else if (event.key === "Escape") {
                closePopover();
            }
        });

        for (const item of items) {
            item.addEventListener("click", () => {
                searchInput.value = item.dataset.city || "";
                closePopover();
                searchForm.submit();
            });
        }

        document.addEventListener("click", (event) => {
            if (!searchForm.contains(event.target)) {
                closePopover();
            }
        });
    }

    // Unified Floating Pill: smooth sliding highlight + expandable search drawer
    const pillLinksWrap = document.getElementById("navPillLinks");
    const pillSlider = document.getElementById("navPillSlider");
    if (pillLinksWrap && pillSlider) {
        const linkItems = Array.from(pillLinksWrap.querySelectorAll(".nav-link"));
        const activeItem = linkItems.find((el) => el.classList.contains("is-active")) || null;

        const moveSlider = (target, instant = false) => {
            if (!target) {
                pillSlider.classList.remove("is-visible");
                return;
            }
            const wrapRect = pillLinksWrap.getBoundingClientRect();
            const itemRect = target.getBoundingClientRect();
            if (instant) {
                pillSlider.style.transition = "none";
            }
            pillSlider.style.width = `${itemRect.width}px`;
            pillSlider.style.transform = `translate3d(${itemRect.left - wrapRect.left}px, 0, 0)`;
            pillSlider.classList.add("is-visible");
            if (instant) {
                void pillSlider.offsetWidth;
                pillSlider.style.transition = "";
            }
        };

        linkItems.forEach((el) => {
            el.addEventListener("mouseenter", () => moveSlider(el));
            el.addEventListener("focus", () => moveSlider(el));
        });

        pillLinksWrap.addEventListener("mouseleave", () => moveSlider(activeItem));
        window.addEventListener("resize", () => moveSlider(activeItem, true), { passive: true });
        moveSlider(activeItem, true);
    }

    const searchToggle = document.getElementById("navSearchToggle");
    const searchDrawer = document.getElementById("navSearchDrawer");
    if (searchToggle && searchDrawer) {
        const closeDrawer = () => {
            if (searchDrawer.hidden) return;
            searchDrawer.hidden = true;
            searchToggle.classList.remove("is-open");
            searchToggle.setAttribute("aria-expanded", "false");
            if (searchForm) searchForm.classList.remove("is-open");
        };

        const openDrawer = () => {
            document.dispatchEvent(new CustomEvent("stayora:popover-open", { detail: { source: "searchDrawer" } }));
            searchDrawer.hidden = false;
            searchToggle.classList.add("is-open");
            searchToggle.setAttribute("aria-expanded", "true");
            if (searchInput) {
                window.requestAnimationFrame(() => {
                    searchInput.focus();
                });
            }
        };

        searchToggle.addEventListener("click", (event) => {
            event.stopPropagation();
            if (searchDrawer.hidden) openDrawer();
            else closeDrawer();
        });

        document.addEventListener("stayora:popover-open", (event) => {
            if (event.detail && event.detail.source === "profile") {
                closeDrawer();
            }
        });

        document.addEventListener("click", (event) => {
            if (!searchDrawer.hidden && !searchDrawer.contains(event.target) && !searchToggle.contains(event.target)) {
                closeDrawer();
            }
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") closeDrawer();
        });
    }
});
