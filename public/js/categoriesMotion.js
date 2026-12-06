(function initCategoriesMotion() {
    const root = document.querySelector(".categories-showcase");
    if (!root) return;

    const prefersReducedMotion =
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const dock = root.querySelector("[data-cat-dock]");
    const dockLinks = Array.from(root.querySelectorAll("[data-cat-link]"));
    const sections = Array.from(root.querySelectorAll("[data-cat-section]"));
    const revealEls = Array.from(root.querySelectorAll("[data-cat-reveal]"));

    let activeSectionId = null;

    const setActivePill = (sectionId) => {
        if (!sectionId || sectionId === activeSectionId) return;
        activeSectionId = sectionId;
        dockLinks.forEach((link) => {
            const isMatch = link.getAttribute("data-cat-link") === sectionId;
            link.classList.toggle("is-active", isMatch);
            if (isMatch) {
                link.setAttribute("aria-current", "true");
                // Scroll ONLY the horizontal dock container so vertical page scroll never stutters
                if (dock && dock.scrollWidth > dock.clientWidth) {
                    const targetLeft = Math.max(
                        0,
                        link.offsetLeft - (dock.clientWidth - link.offsetWidth) / 2
                    );
                    dock.scrollTo({
                        left: targetLeft,
                        behavior: prefersReducedMotion ? "auto" : "smooth",
                    });
                }
            } else {
                link.removeAttribute("aria-current");
            }
        });
    };

    dockLinks.forEach((link) => {
        link.addEventListener("click", (event) => {
            const targetId = link.getAttribute("data-cat-link");
            const targetEl = targetId ? document.getElementById(targetId) : null;
            if (!targetEl) return;

            event.preventDefault();
            setActivePill(targetId);

            targetEl.scrollIntoView({
                behavior: prefersReducedMotion ? "auto" : "smooth",
                block: "start",
            });

            if (history.replaceState) {
                history.replaceState(null, "", `#${targetId}`);
            }
        });
    });

    if ("IntersectionObserver" in window && sections.length > 0) {
        const spyObserver = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((entry) => entry.isIntersecting)
                    .sort((a, b) => b.intersectionRatio - a.intersectionRatio);

                if (visible.length > 0) {
                    const id = visible[0].target.getAttribute("data-cat-section");
                    setActivePill(id);
                }
            },
            {
                rootMargin: "-18% 0px -62% 0px",
                threshold: [0.05, 0.25, 0.5],
            }
        );

        sections.forEach((section) => spyObserver.observe(section));
    }

    const dockWrap = dock ? dock.closest(".cat-dock-wrap") : null;
    if (dock && dockWrap && dockWrap.parentElement && "IntersectionObserver" in window) {
        const sentinel = document.createElement("div");
        sentinel.setAttribute("aria-hidden", "true");
        sentinel.style.cssText = "height:1px;width:100%;margin-bottom:-1px;pointer-events:none;";
        dockWrap.parentElement.insertBefore(sentinel, dockWrap);
        const stickyObserver = new IntersectionObserver(
            (entries) => {
                const entry = entries[0];
                if (entry) {
                    dock.classList.toggle("is-stuck", !entry.isIntersecting);
                }
            },
            { rootMargin: "-74px 0px 0px 0px", threshold: 0 }
        );
        stickyObserver.observe(sentinel);
    }

    revealEls.forEach((el) => {
        el.classList.add("is-revealed");
    });
})();
