document.addEventListener("DOMContentLoaded", () => {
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
        let scrollRaf = 0;
        let lastScrolled = null;
        const syncHeaderScroll = () => {
            scrollRaf = 0;
            const isScrolled = window.scrollY > 24;
            if (isScrolled === lastScrolled) return;
            lastScrolled = isScrolled;
            siteHeader.classList.toggle("is-scrolled", isScrolled);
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
        const profilePill = document.createElement("span");
        profilePill.className = "nav-profile-liquid-pill";
        profilePill.setAttribute("aria-hidden", "true");
        navProfileMenu.prepend(profilePill);

        const profileItems = Array.from(navProfileMenu.querySelectorAll(".nav-profile-item"));
        let activeProfileItem = null;
        let dragStartItem = null;
        let isProfileDragging = false;
        let stretchTimer = null;
        let profileCloseTimer = null;

        const clearProfileLiquid = () => {
            profilePill.style.opacity = "0";
            profilePill.classList.remove("is-dragging", "is-stretching", "is-danger");
            profileItems.forEach((item) => item.classList.remove("is-liquid-active"));
            activeProfileItem = null;
        };

        const glideProfilePillTo = (target, stretch = true) => {
            if (!target) return;
            const menuRect = navProfileMenu.getBoundingClientRect();
            const itemRect = target.getBoundingClientRect();
            if (menuRect.width === 0 || itemRect.height === 0) return;

            const top = itemRect.top - menuRect.top;
            const left = itemRect.left - menuRect.left;
            const isDanger = target.classList.contains("nav-profile-logout");
            const changed = activeProfileItem && activeProfileItem !== target;

            profileItems.forEach((item) => {
                item.classList.toggle("is-liquid-active", item === target);
            });
            activeProfileItem = target;

            profilePill.classList.toggle("is-danger", isDanger);
            profilePill.style.width = `${itemRect.width}px`;
            profilePill.style.height = `${itemRect.height}px`;
            profilePill.style.opacity = "1";

            if (stretch && changed) {
                profilePill.classList.add("is-stretching");
                profilePill.style.transform = `translate3d(${left}px, ${top}px, 0) scaleY(1.07) scaleX(0.985)`;
                if (stretchTimer) window.clearTimeout(stretchTimer);
                stretchTimer = window.setTimeout(() => {
                    profilePill.classList.remove("is-stretching");
                    profilePill.style.transform = `translate3d(${left}px, ${top}px, 0) scale(1)`;
                    stretchTimer = null;
                }, 130);
            } else {
                const dragScale = isProfileDragging ? " scale(1.015)" : " scale(1)";
                profilePill.style.transform = `translate3d(${left}px, ${top}px, 0)${dragScale}`;
            }
        };

        profileItems.forEach((item) => {
            item.addEventListener("pointerenter", () => glideProfilePillTo(item, true));
            item.addEventListener("focus", () => glideProfilePillTo(item, false));
        });

        let profileMenuRect = null;
        let profileMoveRaf = 0;
        let profileLastEvent = null;

        navProfileMenu.addEventListener("pointerenter", () => {
            profileMenuRect = navProfileMenu.getBoundingClientRect();
        }, { passive: true });

        navProfileMenu.addEventListener("pointermove", (event) => {
            if (!isProfileDragging) return;
            profileLastEvent = event;
            if (profileMoveRaf) return;
            profileMoveRaf = window.requestAnimationFrame(() => {
                profileMoveRaf = 0;
                const ev = profileLastEvent;
                if (!ev) return;
                const hitEl = document.elementFromPoint(ev.clientX, ev.clientY);
                const hitItem = hitEl ? hitEl.closest(".nav-profile-item") : null;
                if (hitItem && navProfileMenu.contains(hitItem) && hitItem !== activeProfileItem) {
                    glideProfilePillTo(hitItem, true);
                }
            });
        }, { passive: true });

        navProfileMenu.addEventListener("pointerdown", (event) => {
            isProfileDragging = true;
            dragStartItem = event.target.closest(".nav-profile-item");
            profilePill.classList.add("is-dragging");
            if (dragStartItem) {
                glideProfilePillTo(dragStartItem, false);
            }
        });

        window.addEventListener("pointerup", (event) => {
            if (!isProfileDragging) return;
            isProfileDragging = false;
            profilePill.classList.remove("is-dragging");

            const hitEl = document.elementFromPoint(event.clientX, event.clientY);
            const hitItem = hitEl ? hitEl.closest(".nav-profile-item") : null;
            const startedOn = dragStartItem;
            dragStartItem = null;

            if (hitItem && navProfileMenu.contains(hitItem) && hitItem !== startedOn) {
                hitItem.click();
            } else if (activeProfileItem) {
                glideProfilePillTo(activeProfileItem, false);
            }
        });

        navProfileMenu.addEventListener("pointerleave", () => {
            profileMenuRect = null;
            if (profileMoveRaf) {
                window.cancelAnimationFrame(profileMoveRaf);
                profileMoveRaf = 0;
            }
            navProfileMenu.style.setProperty("--pm-opacity", "0");
            if (!isProfileDragging) {
                clearProfileLiquid();
            }
        }, { passive: true });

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
            }
        };

        const closeProfile = () => {
            cancelProfileClose();
            clearProfileLiquid();
            if (!navProfile.classList.contains("is-open")) return;
            navProfile.classList.remove("is-open");
            navProfileTrigger.setAttribute("aria-expanded", "false");
        };

        const scheduleProfileClose = () => {
            cancelProfileClose();
            profileCloseTimer = window.setTimeout(() => {
                closeProfile();
            }, 140);
        };

        const isDesktopHover = () =>
            window.innerWidth >= 901 &&
            window.matchMedia &&
            window.matchMedia("(hover: hover) and (pointer: fine)").matches;

        navProfile.addEventListener("pointerenter", () => {
            if (isDesktopHover()) {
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
                closeProfile();
            } else {
                openProfile();
            }
        });

        navProfileTrigger.addEventListener("keydown", (event) => {
            if (event.key === "ArrowDown") {
                event.preventDefault();
                openProfile();
                const firstItem = navProfileMenu.querySelector(".nav-profile-item");
                if (firstItem) firstItem.focus();
            } else if (event.key === "Escape") {
                closeProfile();
            }
        });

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
        let activeSearchPillItem = null;
        let searchPillStretchTimer = null;

        let searchLiquidPill = null;
        if (popoverList) {
            searchLiquidPill = document.createElement("span");
            searchLiquidPill.className = "nav-popover-liquid-pill";
            searchLiquidPill.setAttribute("aria-hidden", "true");
            popoverList.prepend(searchLiquidPill);
        }

        const clearSearchLiquidPill = () => {
            if (!searchLiquidPill) return;
            searchLiquidPill.style.opacity = "0";
            searchLiquidPill.classList.remove("is-stretching");
            activeSearchPillItem = null;
        };

        const glideSearchPillTo = (target, stretch = true) => {
            if (!searchLiquidPill || !target || target.hidden) return;
            if (target.offsetWidth === 0 || target.offsetHeight === 0) return;

            const left = target.offsetLeft;
            const top = target.offsetTop;
            const changed = activeSearchPillItem && activeSearchPillItem !== target;
            activeSearchPillItem = target;

            searchLiquidPill.style.width = `${target.offsetWidth}px`;
            searchLiquidPill.style.height = `${target.offsetHeight}px`;
            searchLiquidPill.style.opacity = "1";

            if (stretch && changed) {
                searchLiquidPill.classList.add("is-stretching");
                searchLiquidPill.style.transform = `translate3d(${left}px, ${top}px, 0) scaleY(1.06) scaleX(0.985)`;
                if (searchPillStretchTimer) window.clearTimeout(searchPillStretchTimer);
                searchPillStretchTimer = window.setTimeout(() => {
                    searchLiquidPill.classList.remove("is-stretching");
                    searchLiquidPill.style.transform = `translate3d(${left}px, ${top}px, 0) scale(1)`;
                    searchPillStretchTimer = null;
                }, 130);
            } else {
                searchLiquidPill.style.transform = `translate3d(${left}px, ${top}px, 0) scale(1)`;
            }
        };

        // No cursor-following sheen glow on search input or popover for crisp, calm chrome

        if (popoverList) {
            popoverList.addEventListener("pointerleave", () => {
                if (activeIndex < 0) {
                    clearSearchLiquidPill();
                }
            });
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
                clearSearchLiquidPill();
                return;
            }
            activeIndex = (nextIndex + visible.length) % visible.length;
            const current = visible[activeIndex];
            current.classList.add("is-active");
            current.setAttribute("aria-selected", "true");
            current.scrollIntoView({ block: "nearest" });
            glideSearchPillTo(current, true);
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
                kickerEl.textContent = q ? "Matching Destinations" : "Popular Destinations";
            }
            if (countEl) {
                countEl.textContent =
                    q === "" ? "Pan India" : `${visibleCount} ${visibleCount === 1 ? "city" : "cities"}`;
            }
            if (emptyEl && queryEl) {
                emptyEl.hidden = visibleCount > 0;
                queryEl.textContent = searchInput.value.trim();
            }

            setActiveIndex(-1);
        };

        const openPopover = () => {
            const wasOpen = searchForm.classList.contains("is-open");
            filterCities();
            if (!wasOpen) {
                document.dispatchEvent(new CustomEvent("stayora:popover-open", { detail: { source: "navbar" } }));
                searchForm.classList.add("is-open");
                searchInput.setAttribute("aria-expanded", "true");
            }
        };

        const closePopover = () => {
            if (!searchForm.classList.contains("is-open")) return;
            searchForm.classList.remove("is-open");
            searchInput.setAttribute("aria-expanded", "false");
            setActiveIndex(-1);
            clearSearchLiquidPill();
        };

        document.addEventListener("stayora:popover-open", (event) => {
            if (event.detail && event.detail.source !== "navbar") {
                closePopover();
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
            item.addEventListener("pointerenter", () => glideSearchPillTo(item, true));
            item.addEventListener("focus", () => glideSearchPillTo(item, false));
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
});
