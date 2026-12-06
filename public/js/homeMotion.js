document.addEventListener("DOMContentLoaded", () => {
    syncStickyNavOffset();
    initHeroSearch();
    initCategoryRail();
    initStayCarousels();
});

function syncStickyNavOffset() {
    const header = document.querySelector(".site-header");
    const root = document.documentElement;
    if (!header) return;

    let rafId = 0;
    const measure = () => {
        rafId = 0;
        if (window.innerWidth >= 901) {
            const h = Math.round(header.getBoundingClientRect().height);
            if (h > 0) root.style.setProperty("--ab-nav-h", `${h}px`);
        }
    };

    measure();
    window.addEventListener(
        "resize",
        () => {
            if (!rafId) rafId = window.requestAnimationFrame(measure);
        },
        { passive: true }
    );
}

function initHeroSearch() {
    const form = document.getElementById("abHeroSearch");
    if (!form) return;

    const cityInput = document.getElementById("abSearchCityInput");
    const wherePopover = document.getElementById("abWherePopover");
    const typeInput = document.getElementById("abSearchTypeInput");
    const typeTrigger = document.getElementById("abTypeTrigger");
    const typeDisplay = document.getElementById("abTypeDisplay");
    const typePopover = document.getElementById("abTypePopover");
    const priceInput = document.getElementById("abSearchPriceInput");
    const priceTrigger = document.getElementById("abPriceTrigger");
    const priceDisplay = document.getElementById("abPriceDisplay");
    const pricePopover = document.getElementById("abPricePopover");

    const panels = [
        { key: "where", seg: form.querySelector('[data-seg="where"]'), trigger: cityInput, popover: wherePopover },
        { key: "type", seg: form.querySelector('[data-seg="type"]'), trigger: typeTrigger, popover: typePopover },
        { key: "price", seg: form.querySelector('[data-seg="price"]'), trigger: priceTrigger, popover: pricePopover },
    ];

    const closeAll = (exceptKey = null) => {
        for (const p of panels) {
            if (p.key === exceptKey) continue;
            if (p.popover) p.popover.hidden = true;
            if (p.seg) p.seg.classList.remove("is-open");
            if (p.trigger) p.trigger.setAttribute("aria-expanded", "false");
        }
    };

    const openPanel = (key) => {
        closeAll(key);
        const panel = panels.find((p) => p.key === key);
        if (!panel || !panel.popover) return;
        document.dispatchEvent(new CustomEvent("stayora:popover-open", { detail: { source: "hero-search" } }));
        panel.popover.hidden = false;
        if (panel.seg) panel.seg.classList.add("is-open");
        if (panel.trigger) panel.trigger.setAttribute("aria-expanded", "true");
    };

    document.addEventListener("stayora:popover-open", (event) => {
        if (event.detail && event.detail.source !== "hero-search") {
            closeAll();
        }
    });

    if (cityInput && wherePopover) {
        const cityOpts = Array.from(wherePopover.querySelectorAll(".ab-city-opt"));

        const filterCities = () => {
            const q = cityInput.value.trim().toLowerCase();
            for (const opt of cityOpts) {
                const hay = opt.dataset.search || "";
                opt.hidden = q !== "" && !hay.includes(q);
            }
        };

        cityInput.addEventListener("focus", () => {
            filterCities();
            openPanel("where");
        });
        cityInput.addEventListener("click", () => {
            filterCities();
            openPanel("where");
        });
        cityInput.addEventListener("input", () => {
            filterCities();
            openPanel("where");
        });

        for (const opt of cityOpts) {
            opt.addEventListener("click", () => {
                cityInput.value = opt.dataset.cityOpt || "";
                closeAll();
            });
        }
    }

    if (typeTrigger && typePopover && typeInput && typeDisplay) {
        const opts = Array.from(typePopover.querySelectorAll("[data-type-val]"));
        typeTrigger.addEventListener("click", () => {
            if (typePopover.hidden) openPanel("type");
            else closeAll();
        });

        for (const opt of opts) {
            opt.addEventListener("click", () => {
                const val = opt.dataset.typeVal || "All Types";
                const label = opt.dataset.label || "Any stay";
                typeInput.value = val;
                typeDisplay.textContent = label;
                typeDisplay.classList.toggle("is-placeholder", val === "All Types");
                for (const other of opts) {
                    const selected = other === opt;
                    other.classList.toggle("is-selected", selected);
                    other.setAttribute("aria-selected", String(selected));
                }
                closeAll();
            });
        }
    }

    if (priceTrigger && pricePopover && priceInput && priceDisplay) {
        const opts = Array.from(pricePopover.querySelectorAll("[data-price-val]"));
        priceTrigger.addEventListener("click", () => {
            if (pricePopover.hidden) openPanel("price");
            else closeAll();
        });

        for (const opt of opts) {
            opt.addEventListener("click", () => {
                const val = opt.dataset.priceVal || "Any Price";
                const label = opt.dataset.label || "Any budget";
                priceInput.value = val;
                priceDisplay.textContent = label;
                priceDisplay.classList.toggle("is-placeholder", val === "Any Price");
                for (const other of opts) {
                    const selected = other === opt;
                    other.classList.toggle("is-selected", selected);
                    other.setAttribute("aria-selected", String(selected));
                }
                closeAll();
            });
        }
    }

    document.addEventListener("click", (event) => {
        if (!form.contains(event.target)) {
            closeAll();
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeAll();
        }
    });
}

function initCategoryRail() {
    const track = document.getElementById("abCatTrack");
    if (!track) return;

    const tabs = Array.from(track.querySelectorAll(".ab-cat-item"));
    const grid = document.getElementById("abLiveStayGrid");
    const section = document.getElementById("featuredStaysSection");
    const titleEl = document.getElementById("abLiveShelfTitle");
    const countEl = document.getElementById("abLiveShelfCount");
    const linkEl = document.getElementById("abLiveShelfLink");
    const emptyEl = document.getElementById("abLiveEmpty");
    const emptyLink = document.getElementById("abLiveEmptyLink");

    const titles = {
        all: "Guest favourite stays across India",
        villa: "Private villas across India",
        resort: "Resorts and sanctuaries",
        hotel: "Boutique hotels across India",
        beachfront: "Coastal and beachfront stays",
        heritage: "Heritage stays and lakefront havelis",
        mountains: "Mountain and alpine escapes",
        estates: "Coffee estates and hill retreats",
        apartment: "City lofts and modern residences",
        guesthouse: "Warm guesthouses and homestays",
    };

    const cards = grid ? Array.from(grid.querySelectorAll(".ab-stay-card")) : [];

    const selectCategory = (tab, userTriggered) => {
        const cat = tab.dataset.cat || "all";
        const href = tab.dataset.href || "/listings";

        if (!grid || cards.length === 0) {
            if (userTriggered) window.location.href = href;
            return;
        }

        for (const t of tabs) {
            const active = t === tab;
            t.classList.toggle("is-active", active);
            t.setAttribute("aria-selected", String(active));
        }

        let visibleCount = 0;
        const maxVisible = 8;

        for (const card of cards) {
            const tags = (card.dataset.tags || "").split(/\s+/);
            const matches = cat === "all" ? card.dataset.initial === "1" : tags.includes(cat);
            if (matches && visibleCount < maxVisible) {
                card.hidden = false;
                visibleCount += 1;
            } else {
                card.hidden = true;
            }
        }

        if (titleEl) titleEl.textContent = titles[cat] || "Verified stays across India";
        if (countEl) {
            countEl.textContent =
                cat === "all"
                    ? `${visibleCount} curated`
                    : `${visibleCount} ${visibleCount === 1 ? "stay" : "stays"}`;
        }
        if (linkEl) linkEl.setAttribute("href", href);
        if (emptyLink) emptyLink.setAttribute("href", href);
        if (emptyEl) emptyEl.hidden = visibleCount > 0;

        if (userTriggered && cat !== "all" && section) {
            const rect = section.getBoundingClientRect();
            const navOffset = window.innerWidth >= 901 ? 148 : 80;
            if (rect.top < navOffset || rect.top > window.innerHeight * 0.65) {
                const targetY = Math.max(0, window.scrollY + rect.top - navOffset);
                window.scrollTo({ top: targetY, behavior: "smooth" });
            }
        }
    };

    for (const tab of tabs) {
        tab.addEventListener("click", () => selectCategory(tab, true));
    }
}

function initStayCarousels() {
    const controlGroups = Array.from(document.querySelectorAll("[data-carousel-controls]"));

    for (const group of controlGroups) {
        const targetId = group.dataset.carouselControls;
        const track = targetId ? document.getElementById(targetId) : null;
        if (!track) continue;

        const prevBtn = group.querySelector('[data-dir="prev"]');
        const nextBtn = group.querySelector('[data-dir="next"]');

        let rafId = 0;
        const syncButtons = () => {
            rafId = 0;
            const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
            if (prevBtn) prevBtn.disabled = track.scrollLeft <= 4;
            if (nextBtn) nextBtn.disabled = track.scrollLeft >= maxScroll - 4;
        };

        const scheduleSync = () => {
            if (!rafId) rafId = window.requestAnimationFrame(syncButtons);
        };

        const scrollByPage = (direction) => {
            const step = Math.max(280, Math.round(track.clientWidth * 0.78));
            track.scrollBy({ left: direction * step, behavior: "smooth" });
        };

        if (prevBtn) prevBtn.addEventListener("click", () => scrollByPage(-1));
        if (nextBtn) nextBtn.addEventListener("click", () => scrollByPage(1));

        track.addEventListener("scroll", scheduleSync, { passive: true });
        window.addEventListener("resize", scheduleSync, { passive: true });
        syncButtons();
    }
}
