/* ==========================================================================
   STAYORA x TIDEWELL (COASTAL-CARDS) SCROLL STORY & BOOKING CONTROLLER
   Zero inline scripts, 100% CSP-safe, native scrolling (zero wheel lockups).
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
    const prefersReduced =
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
    const lerp = (a, b, t) => a + (b - a) * t;
    const eInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const eOutCubic = (t) => 1 - Math.pow(1 - t, 3);
    const eBackOut = (t, s = 1.15) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);

    // 1. Scaling metrics + live Stayora booking interactions first (never blocked)
    const cardsContainer = document.getElementById("twCards");
    const metrics = { W: window.innerWidth, H: window.innerHeight, mobile: false, cw: 218 };

    initHeroSearch();
    initCategoryRail();
    initSectionReveals(prefersReduced);
    const pillApi = initFloatingPill(metrics);

    // 2. Scaling tokens on :root + card size (--cw)

    const updateScale = () => {
        const W = window.innerWidth;
        const H = window.innerHeight;
        const mobile = W < 820 && W < H * 1.1;
        metrics.W = W;
        metrics.H = H;
        metrics.mobile = mobile;

        const u = Math.min(W / 1440, H / 800);
        const n = mobile ? Math.min(1, W / 560) : clamp(W / 1440, 0.62, 1.25);
        const hfs = mobile ? Math.min(W * 0.072, H * 0.068) : Math.min(W * 0.056, H * 0.11);
        const ic = hfs * 0.62;
        const pfs = mobile ? Math.min(W * 0.082, 38) : Math.min(W * 0.034, H * 0.062);
        const sfs = mobile ? Math.min(W * 0.088, 42) : Math.min(W * 0.042, H * 0.078);
        const mfs = mobile ? Math.min(W * 0.105, H * 0.075) : Math.min(W * 0.05, H * 0.098);
        const camw = mobile ? Math.min(W * 0.6, H * 0.34) : Math.min(W * 0.19, H * 0.36);
        const cw = mobile ? Math.min(W * 0.3, H * 0.2) : Math.min(W / 1440, H / 780) * 218;
        metrics.cw = cw;

        const root = document.documentElement.style;
        root.setProperty("--tw-u", `${u.toFixed(3)}px`);
        root.setProperty("--tw-n", `${n.toFixed(3)}px`);
        root.setProperty("--tw-hfs", `${Math.round(hfs)}px`);
        root.setProperty("--tw-ic", `${Math.round(ic)}px`);
        root.setProperty("--tw-pfs", `${Math.round(pfs)}px`);
        root.setProperty("--tw-sfs", `${Math.round(sfs)}px`);
        root.setProperty("--tw-mfs", `${Math.round(mfs)}px`);
        root.setProperty("--tw-camw", `${Math.round(camw)}px`);
        if (cardsContainer) cardsContainer.style.setProperty("--cw", cw.toFixed(1));
    };

    updateScale();
    window.addEventListener("resize", updateScale, { passive: true });

    // 3. Build Tidewell Hero Pixel Icons + Morphing Headline ("Stay like you belong")
    const heroWord = "Stay like you belong";
    const heroController = initHeroLoadSequence({
        word: heroWord,
        wordRow: document.getElementById("twWordRow"),
        iconRow: document.getElementById("twIconRow"),
        planeEl: document.getElementById("twPlane"),
        subEl: document.getElementById("twHeroSub"),
        metrics,
        prefersReduced,
        clamp,
    });

    // 4. Story Choreography (12 Cards Fan -> Scatter -> Pile -> Wheel -> Direct Portal Zoom)
    const storyController = initStoryStage({
        storyEl: document.getElementById("twStory"),
        heroWrap: document.getElementById("twHeadline"),
        heroSub: document.getElementById("twHeroSub"),
        processEl: document.getElementById("twProcess"),
        procSub: document.getElementById("twProcSub"),
        procBtn: document.getElementById("twProcBtn"),
        cardsContainer,
        portalEl: document.getElementById("twPortal"),
        portalInner: document.getElementById("twPortalInner"),
        metrics,
        prefersReduced,
        clamp,
        lerp,
        eInOut,
        eBackOut,
    });

    // 5. Horizontal Dark Manifesto (#twManifesto)
    const manifestoEl = document.getElementById("twManifesto");
    const manifestoController = initManifesto({
        sectionEl: manifestoEl,
        trackEl: document.getElementById("twManTrack"),
        metrics,
        prefersReduced,
        clamp,
    });

    // 6. Anchor links (including story percentage jump for Showcase)
    initAnchorLinks(document.getElementById("twStory"));

    // 7. Sleepable unified rAF loop with cached layout geometry (0% CPU when idle, 0 forced reflows!)
    const layoutCache = { manTop: 0, manBottom: 0 };
    const measureAll = () => {
        updateScale();
        storyController.measure();
        manifestoController.measure();
        pillApi.measure();
        if (manifestoEl) {
            const top = manifestoEl.offsetTop;
            layoutCache.manTop = top;
            layoutCache.manBottom = top + manifestoEl.offsetHeight;
        }
    };

    window.removeEventListener("resize", updateScale);
    measureAll();
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
            measureAll();
            wakeLoop();
        });
    }
    window.addEventListener("load", () => {
        measureAll();
        wakeLoop();
    });

    let sy = window.scrollY;
    let lastNow = performance.now();
    const loadT0 = performance.now();
    let rafId = 0;

    function tick(now) {
        rafId = 0;
        const dt = clamp(now - lastNow, 0, 50);
        lastNow = now;
        const tSec = (now - loadT0) / 1000;

        // Smooth visual chase of native window.scrollY
        const targetY = window.scrollY;
        let scrollSettled = true;
        if (prefersReduced || Math.abs(targetY - sy) < 0.35) {
            sy = targetY;
        } else {
            const k = 1 - Math.pow(1 - 0.16, dt / 16.67);
            sy += (targetY - sy) * k;
            scrollSettled = false;
        }

        let heroBusy = false;
        let storyBusy = false;

        try {
            heroBusy = heroController.frame(tSec) === true;
        } catch (_e) {}
        try {
            storyBusy = storyController.frame(sy, dt, tSec) === true;
        } catch (_e) {}
        try {
            manifestoController.frame(sy);
        } catch (_e) {}
        try {
            let navOverDark = storyController.isDarkStage();
            if (!navOverDark && manifestoEl) {
                const top = layoutCache.manTop - sy;
                const bottom = layoutCache.manBottom - sy;
                navOverDark = top <= 72 && bottom > 72;
            }
            pillApi.update(navOverDark, sy);
        } catch (_e) {}

        // Keep running ONLY while intro, scroll chase, or card/portal inertia is actively moving
        if (heroBusy || storyBusy || !scrollSettled) {
            rafId = window.requestAnimationFrame(tick);
        }
    }

    function wakeLoop() {
        if (!rafId) {
            lastNow = performance.now();
            rafId = window.requestAnimationFrame(tick);
        }
    }

    let resizeTimer = 0;
    window.addEventListener(
        "resize",
        () => {
            if (resizeTimer) window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(() => {
                resizeTimer = 0;
                measureAll();
                wakeLoop();
            }, 80);
        },
        { passive: true }
    );

    window.addEventListener("scroll", wakeLoop, { passive: true });
    wakeLoop();
});

/* ==========================================================================
   PART 1: PIXEL ICONS + FLYING PAPER PLANE + ICON-TO-LETTER MORPH HERO
   ========================================================================== */
function createPixelIconSvg(rows) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 9 9");
    svg.setAttribute("shape-rendering", "crispEdges");
    svg.classList.add("tw-px-icon");
    const colors = { k: "#1F2430", b: "#7DA3BB", w: "#FFFFFF", p: "#DDAD95" };
    rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
            const ch = row[x];
            if (ch === "." || !colors[ch]) continue;
            const rect = document.createElementNS(ns, "rect");
            rect.setAttribute("x", String(x));
            rect.setAttribute("y", String(y));
            rect.setAttribute("width", "1.02");
            rect.setAttribute("height", "1.02");
            rect.setAttribute("fill", colors[ch]);
            svg.appendChild(rect);
        }
    });
    return svg;
}

function initHeroLoadSequence({ word, wordRow, iconRow, planeEl, subEl, metrics, prefersReduced, clamp }) {
    if (!wordRow || !iconRow) return { frame: () => {} };

    const ICON_DATA = [
        ["........k", "......kkb", "....kkwkb", "..kkwwkb.", "kkwwwkbb.", "..kkkbb..", "....kb...", "....k....", "........."],
        ["...kkk...", "..kbwbk..", ".kbwbwbk.", "kbwbwbwbk", "kwbwbwbwk", ".kbwbwbk.", "..kbbbk..", "...kkk...", "........."],
        ["....k....", "....kb...", "....kbb..", "...wkbbb.", "..wwkbbb.", "....k....", "kkkkkkkkk", ".kpppppk.", "..kkkkk.."],
        ["...kkk...", "..kbbbk..", "...kwk...", "...kbk...", "...kwk...", "...kbk...", "..kwwwk..", "..kbbbk..", ".kkkkkkk."],
        [".........", "...kkk..k", "..kbbbkkk", ".kbwbbbbk", "kbbbbbkkk", ".kbbbbk.k", "..kkkk...", ".........", "........."],
        [".........", "...kkk...", "..kbbbk..", ".kbwwbbk.", "kbw..kbbk", "kb....kbk", "bbbbbbbbb", "kkkkkkkkk", "........."],
        ["....p....", ".p..k..p.", "...kpk...", "..kpppk..", "pkpppppkp", "..kpppk..", "...kpk...", ".p..k..p.", "....p...."],
    ];

    const charSpans = [];
    for (let i = 0; i < word.length; i++) {
        const sp = document.createElement("span");
        sp.className = "tw-ch";
        sp.textContent = word[i];
        wordRow.appendChild(sp);
        charSpans.push(sp);
    }

    const icons = ICON_DATA.map((rows) => {
        const svg = createPixelIconSvg(rows);
        iconRow.appendChild(svg);
        return svg;
    });

    if (prefersReduced) {
        charSpans.forEach((sp) => sp.classList.add("in"));
        icons.forEach((ic) => ic.classList.add("gone"));
        iconRow.classList.add("is-empty");
        if (subEl) subEl.classList.add("in");
        return { frame: () => {} };
    }

    // Catmull-Rom waypoints for paper plane flight (t, x%, y%)
    const pts = [
        [0.06, -3, 73],
        [0.16, 4, 71],
        [0.27, 13, 65],
        [0.36, 22, 55],
        [0.45, 31, 44],
        [0.52, 32.5, 47.5],
        [0.58, 26, 48],
        [0.64, 21.5, 45],
        [0.7, 23.5, 50],
        [0.78, 32, 42],
        [0.86, 42, 39],
    ];

    const evalPlane = (t) => {
        let idx = 0;
        while (idx < pts.length - 2 && t > pts[idx + 1][0]) idx++;
        const p0 = pts[Math.max(0, idx - 1)];
        const p1 = pts[idx];
        const p2 = pts[Math.min(pts.length - 1, idx + 1)];
        const p3 = pts[Math.min(pts.length - 1, idx + 2)];
        const span = Math.max(0.001, p2[0] - p1[0]);
        const u = clamp((t - p1[0]) / span);
        const u2 = u * u;
        const u3 = u2 * u;
        const cr = (a, b, c, d) =>
            0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);
        return {
            x: (cr(p0[1], p1[1], p2[1], p3[1]) / 100) * metrics.W,
            y: (cr(p0[2], p1[2], p2[2], p3[2]) / 100) * metrics.H,
        };
    };

    // Timed sequence: icons pop in, then morph cleanly into "Stay like you belong"
    let planeDone = false;
    let iconsPopped = false;
    let morphStarted = false;
    let revealedChars = 0;
    let consumedIcons = 0;

    const frame = (t) => {
        // 1. Paper plane flight (0.06s -> 0.92s)
        if (planeEl && !planeDone) {
            if (t >= 0.06 && t <= 0.92) {
                const pos = evalPlane(t);
                const next = evalPlane(Math.min(0.86, t + 0.02));
                const ang = (Math.atan2(next.y - pos.y, next.x - pos.x) * 180) / Math.PI + 18;
                const fadeOut = t > 0.86 ? 1 - clamp((t - 0.86) / 0.06) : 1;
                const sc = t > 0.86 ? 0.6 + 0.4 * fadeOut : 1;
                planeEl.style.opacity = fadeOut.toFixed(3);
                planeEl.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) rotate(${ang.toFixed(1)}deg) scale(${sc.toFixed(2)})`;
            } else if (t > 0.92) {
                planeEl.style.opacity = "0";
                planeDone = true;
            }
        }

        // 2. Pop 7 pixel icons (starts at 0.76s)
        if (!iconsPopped && t >= 0.76) {
            iconsPopped = true;
            icons.forEach((svg, idx) => {
                setTimeout(() => svg.classList.add("in"), idx * 42);
            });
        }

        // 3. Morph icons -> letters ("Stay like you belong", snappy 52ms per char starting at 1.12s)
        if (!morphStarted && t >= 1.12) {
            morphStarted = true;
            const total = charSpans.length;
            const stepMs = 52;

            for (let i = 0; i < total; i++) {
                setTimeout(() => {
                    charSpans[i].classList.add("in");
                    revealedChars = i + 1;
                    const lettersLeft = total - revealedChars;
                    const iconsShouldRemain = Math.ceil((icons.length * lettersLeft) / total);
                    while (icons.length - consumedIcons > iconsShouldRemain && consumedIcons < icons.length) {
                        const targetIcon = icons[consumedIcons];
                        consumedIcons++;
                        targetIcon.classList.add("morph");
                        setTimeout(() => {
                            targetIcon.classList.remove("morph");
                            targetIcon.classList.add("gone");
                        }, 80);
                    }
                    if (revealedChars === total) {
                        iconRow.classList.add("is-empty");
                        if (subEl) setTimeout(() => subEl.classList.add("in"), 140);
                    }
                }, i * stepMs);
            }
        }

        return !planeDone || !iconsPopped || !morphStarted;
    };

    return { frame };
}

/* ==========================================================================
   PART 2 & 3: 12-CARD FAN/SCATTER/PILE/WHEEL + GATED SKY CAMERA LENS ZOOM
   ========================================================================== */
function initStoryStage({
    storyEl,
    heroWrap,
    heroSub,
    processEl,
    procSub,
    procBtn,
    cardsContainer,
    portalEl,
    portalInner,
    metrics,
    prefersReduced,
    clamp,
    lerp,
    eInOut,
    eBackOut,
}) {
    if (!storyEl || !cardsContainer) {
        return { frame: () => false, measure: () => {}, isDarkStage: () => false };
    }

    const cards = Array.from(cardsContainer.querySelectorAll(".tw-card"));
    const procWords = processEl ? Array.from(processEl.querySelectorAll(".tw-pw")) : [];

    // Initial displayed poses for per-card inertia + last written style cache
    const disp = cards.map(() => ({ x: metrics.W * 0.5, y: metrics.H * 1.4, rot: 0, sc: 1, op: 0 }));
    const lastCardStyle = cards.map(() => ({ op: "", pe: "", tf: "" }));
    const heroRiseOrder = [5, 2, 0, 1, 3, 4];
    const heroRiseStarts = [0.14, 0.21, 0.27, 0.34, 0.41, 0.48];

    let procRevealed = false;
    let portalProgress = 0;
    let darkStage = false;
    let cachedStoryTop = 0;
    let cachedMaxScroll = 1;
    let cachedStoryBottom = 0;
    let offscreenSkipped = false;

    const measure = () => {
        cachedStoryTop = storyEl.offsetTop;
        cachedMaxScroll = Math.max(1, storyEl.offsetHeight - metrics.H);
        cachedStoryBottom = cachedStoryTop + storyEl.offsetHeight;
    };
    measure();

    const getCardPose = (i, p) => {
        const W = metrics.W;
        const H = metrics.H;
        const cw = metrics.cw;
        const mobile = metrics.mobile;

        const step = (R) => 2 * Math.asin(clamp((1.05 * cw) / (2 * R), -0.95, 0.95));

        // 1. Fan pose (cards 0..5)
        const fanPose = () => {
            if (i >= 6) return { x: W * 0.5, y: H * 1.4, rot: 0, sc: 0.92, op: 0 };
            const R = mobile ? W * 1.35 : (1250 * W) / 1440;
            const theta = (i - 2.5) * step(R);
            const cx = mobile ? W * 0.5 : W * 0.52;
            const cy = H * 0.87 + R;
            return {
                x: cx + R * Math.sin(theta) - (mobile ? 0 : W * 0.015),
                y: cy - R * Math.cos(theta) + (mobile ? cw * 0.2 : 0),
                rot: (theta * 180) / Math.PI,
                sc: 1,
                op: 1,
            };
        };

        // 2. Scatter pose (cards 0..5 clear of process text & nav)
        const scatterPose = () => {
            if (i >= 6) return { x: W * 0.5, y: H * 1.4, rot: 0, sc: 0.92, op: 0 };
            const coords = mobile
                ? [
                      [0.06, 0.62, -20],
                      [0.45, 0.7, 12],
                      [0.94, 0.62, 16],
                      [0.22, 0.93, -14],
                      [0.74, 0.95, 9],
                      [0.5, 1.25, 0],
                  ]
                : [
                      [0.08, 0.46, -20],
                      [0.2, 0.85, -12],
                      [0.8, 0.84, 14],
                      [0.37, 1.02, -8],
                      [0.92, 0.42, 16],
                      [0.63, 1.02, 9],
                  ];
            const c = coords[i];
            return { x: W * c[0], y: H * c[1], rot: c[2], sc: 0.96, op: 1 };
        };

        // 3. Pile pose (all 12 gather center)
        const pilePose = () => ({
            x: W * 0.5 + ((i % 3) - 1) * cw * 0.08,
            y: H * 0.64 + (((i * 7) % 5) - 2) * cw * 0.04,
            rot: (i % 2 === 0 ? 1 : -1) * (4 + i * 1.25),
            sc: 0.94,
            op: 1,
        });

        // 4. Wheel / rotating arc pose
        const wheelPose = (wheelP) => {
            const rotSlots = -3.2 * wheelP;
            const slot = (((i + rotSlots) % 12) + 12) % 12 - 5.5;
            const R = mobile ? W * 1.2 : (920 * W) / 1440;
            const angRad = slot * step(R);
            const angDeg = (angRad * 180) / Math.PI;
            const cx = W * 0.5;
            const cy = H * (mobile ? 0.78 : 0.84) + R;
            const visible = Math.abs(angDeg) < 62 ? 1 : 0;
            return {
                x: cx + R * Math.sin(angRad),
                y: cy - R * Math.cos(angRad),
                rot: angDeg,
                sc: 1,
                op: visible,
            };
        };

        const blend = (a, b, t) => ({
            x: lerp(a.x, b.x, t),
            y: lerp(a.y, b.y, t),
            rot: lerp(a.rot, b.rot, t),
            sc: lerp(a.sc, b.sc, t),
            op: lerp(a.op, b.op, t),
        });

        if (p <= 0.005) return fanPose();
        if (p < 0.12) return blend(fanPose(), scatterPose(), eInOut((p - 0.005) / 0.115));
        if (p < 0.27) return scatterPose();
        if (p < 0.41) return blend(scatterPose(), pilePose(), eInOut((p - 0.27) / 0.14));
        if (p < 0.54) return blend(pilePose(), wheelPose(0), eInOut((p - 0.41) / 0.13));
        if (p < 0.74) return wheelPose(eInOut((p - 0.54) / 0.2));
        return wheelPose(1);
    };

    const frame = (sy, dt, tSec) => {
        const W = metrics.W;
        const H = metrics.H;
        const cw = metrics.cw;
        const mobile = metrics.mobile;

        const storyTop = cachedStoryTop;
        const maxScroll = cachedMaxScroll;

        // Skip all story DOM work once scrolled well past the story stage
        if (sy > cachedStoryBottom + H * 0.5) {
            darkStage = false;
            if (!offscreenSkipped) {
                offscreenSkipped = true;
            }
            return false;
        }
        offscreenSkipped = false;

        const p = clamp((sy - storyTop) / maxScroll);

        // Fade hero headline before it touches top nav
        if (heroWrap) {
            const fade = 1 - clamp(p / 0.075);
            heroWrap.style.opacity = fade.toFixed(3);
            if (heroSub) heroSub.style.opacity = fade < 0.99 ? fade.toFixed(3) : "";
        }

        // Process block visibility & word reveal
        if (processEl) {
            const pOp = p < 0.07 ? 0 : p < 0.11 ? (p - 0.07) / 0.04 : p > 0.76 ? 1 - clamp((p - 0.76) / 0.07) : 1;
            processEl.style.opacity = pOp.toFixed(3);
            processEl.classList.toggle("is-interactive", pOp > 0.5);

            if (p > 0.1 && !procRevealed) {
                procRevealed = true;
                procWords.forEach((w, idx) => {
                    setTimeout(() => w.classList.add("in"), idx * 70);
                });
                if (procSub) setTimeout(() => procSub.classList.add("in"), 460);
                if (procBtn) setTimeout(() => procBtn.classList.add("in"), 580);
            } else if (p < 0.05 && procRevealed) {
                procRevealed = false;
                procWords.forEach((w) => w.classList.remove("in"));
                if (procSub) procSub.classList.remove("in");
                if (procBtn) procBtn.classList.remove("in");
            }
        }

        // Cards pose + load rise + staggered per-card inertia
        let stillMoving = false;
        cards.forEach((card, i) => {
            const target = getCardPose(i, p);

            if (p < 0.005 && i < 6 && !prefersReduced) {
                const orderIdx = heroRiseOrder.indexOf(i);
                const startT = heroRiseStarts[orderIdx] || 0.25;
                const u = clamp((tSec - startT) / 0.64);
                if (u < 1) stillMoving = true;
                const e = u >= 1 ? 1 : eBackOut(u, 1.12);
                const curY = lerp(H + cw * 1.15, target.y, e);
                const curRot = lerp(target.rot + 8, target.rot, e);
                const curOp = u > 0 ? clamp(u * 4) : 0;
                disp[i] = { x: target.x, y: curY, rot: curRot, sc: target.sc, op: curOp };
            } else if (prefersReduced || p < 0.005) {
                disp[i] = { ...target };
            } else {
                const w = 0.09 + (i % 4) * 0.014;
                const k = 1 - Math.pow(1 - w, dt / 16.67);
                const dx = target.x - disp[i].x;
                const dy = target.y - disp[i].y;
                const dr = target.rot - disp[i].rot;
                const ds = target.sc - disp[i].sc;
                const dop = target.op - disp[i].op;
                if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25 || Math.abs(dr) > 0.08 || Math.abs(dop) > 0.005) {
                    stillMoving = true;
                    disp[i].x += dx * k;
                    disp[i].y += dy * k;
                    disp[i].rot += dr * k;
                    disp[i].sc += ds * k;
                    disp[i].op += dop * Math.min(1, k * 2.2);
                } else {
                    disp[i].x = target.x;
                    disp[i].y = target.y;
                    disp[i].rot = target.rot;
                    disp[i].sc = target.sc;
                    disp[i].op = target.op;
                }
            }

            const d = disp[i];
            const prev = lastCardStyle[i];
            const nextOp = d.op.toFixed(3);
            const nextPe = d.op > 0.5 && p < 0.78 ? "auto" : "none";
            if (nextOp !== prev.op) {
                prev.op = nextOp;
                card.style.opacity = nextOp;
            }
            if (nextPe !== prev.pe) {
                prev.pe = nextPe;
                card.style.pointerEvents = nextPe;
            }
            if (d.op > 0.001 || prev.tf === "") {
                const nextTf = `translate3d(${d.x.toFixed(1)}px, ${d.y.toFixed(1)}px, 0) rotate(${d.rot.toFixed(2)}deg) scale(${d.sc.toFixed(3)})`;
                if (nextTf !== prev.tf) {
                    prev.tf = nextTf;
                    card.style.transform = nextTf;
                }
            }
        });

        // Direct Architectural Portal Zoom (0.76 -> 0.98) straight into the rest of the page
        if (portalEl) {
            const targetPortal = p > 0.75 ? clamp((p - 0.75) / 0.2) : 0;
            const pk = 1 - Math.pow(1 - 0.16, dt / 16.67);
            if (Math.abs(targetPortal - portalProgress) > 0.002) {
                portalProgress += (targetPortal - portalProgress) * pk;
                stillMoving = true;
            } else {
                portalProgress = targetPortal;
            }

            const sp = eInOut(clamp(portalProgress));
            const visible = sp > 0.005;
            portalEl.style.opacity = visible ? clamp(sp * 3.2).toFixed(3) : "0";
            darkStage = sp > 0.65 && sy <= storyTop + maxScroll + 20;

            if (visible) {
                const padX = lerp(mobile ? 32 : 43, 0, sp);
                const padY = lerp(mobile ? 36 : 38, 0, sp);
                const rad = lerp(26, 0, sp);
                portalEl.style.clipPath = `inset(${padY.toFixed(2)}% ${padX.toFixed(2)}% ${padY.toFixed(2)}% ${padX.toFixed(2)}% round ${rad.toFixed(1)}px)`;

                if (portalInner) {
                    const innerScale = lerp(0.82, 2.4, Math.pow(sp, 1.8));
                    const innerOp = sp < 0.62 ? clamp(sp * 2.4) : 1 - clamp((sp - 0.62) / 0.32);
                    portalInner.style.transform = `scale(${innerScale.toFixed(3)})`;
                    portalInner.style.opacity = innerOp.toFixed(3);
                }
            }
        }

        return stillMoving;
    };

    return { frame, measure, isDarkStage: () => darkStage };
}

/* ==========================================================================
   PART 4: HORIZONTAL DARK MANIFESTO (#twManifesto)
   ========================================================================== */
function initManifesto({ sectionEl, trackEl, metrics, prefersReduced, clamp }) {
    if (!sectionEl || !trackEl) return { frame: () => {}, measure: () => {} };

    // Split manifesto words into rotating character spans
    const wordEls = Array.from(trackEl.querySelectorAll(".tw-mw"));
    wordEls.forEach((el) => {
        const txt = el.textContent || "";
        el.textContent = "";
        for (let i = 0; i < txt.length; i++) {
            const sp = document.createElement("span");
            sp.className = "tw-mch";
            sp.textContent = txt[i];
            el.appendChild(sp);
        }
    });

    const items = Array.from(trackEl.querySelectorAll(".tw-man-item"));
    items.forEach((item) => {
        const rot = item.getAttribute("data-rot");
        if (rot !== null) item.style.setProperty("--rot", `${rot}deg`);
    });

    if (prefersReduced) {
        trackEl.querySelectorAll(".tw-mch").forEach((ch) => ch.classList.add("in"));
        items.forEach((it) => it.classList.add("in"));
        return { frame: () => {}, measure: () => {} };
    }

    const revealedSet = new WeakSet();
    let manTop = 0;
    let manHeight = 1;
    let manMaxScroll = 1;
    let manTrackW = 0;
    let itemOffsets = [];
    let lastTx = null;

    const measure = () => {
        manTop = sectionEl.offsetTop;
        manHeight = sectionEl.offsetHeight;
        manMaxScroll = Math.max(1, manHeight - metrics.H);
        manTrackW = trackEl.scrollWidth;
        itemOffsets = items.map((item) => item.offsetLeft);
    };
    measure();

    const frame = (sy) => {
        const W = metrics.W;
        const H = metrics.H;
        const rectTop = manTop - sy;
        const rectBottom = rectTop + manHeight;
        if (rectBottom < -120 || rectTop > H * 1.25) return;

        const mp = clamp((sy - manTop) / manMaxScroll);
        const startX = W * (metrics.mobile ? 0.08 : 0.06);
        const endX = -(Math.max(0, manTrackW - W * 0.88));
        const tx = startX + (endX - startX) * mp;

        if (lastTx === null || Math.abs(tx - lastTx) > 0.08) {
            lastTx = tx;
            trackEl.style.transform = `translate3d(${tx.toFixed(1)}px, -50%, 0)`;
        }

        // Reveal characters and stickers using cached offsetLeft (zero getBoundingClientRect!)
        if (rectTop <= H * 0.25) {
            const triggerX = W * (metrics.mobile ? 0.94 : 0.88);
            for (let idx = 0; idx < items.length; idx++) {
                const item = items[idx];
                if (revealedSet.has(item)) continue;
                const liveLeft = tx + (itemOffsets[idx] || 0);
                if (liveLeft <= triggerX) {
                    revealedSet.add(item);
                    const type = item.getAttribute("data-man-type");
                    if (type === "sticker") {
                        setTimeout(() => item.classList.add("in"), 90);
                    } else {
                        const chars = item.querySelectorAll(".tw-mch");
                        chars.forEach((ch, cIdx) => {
                            setTimeout(() => ch.classList.add("in"), cIdx * 28);
                        });
                    }
                }
            }
        }
    };

    return { frame, measure };
}

/* ==========================================================================
   FLOATING PILL NAVBAR, ANCHORS, SECTION REVEALS, SEARCH & CATEGORY RAIL
   ========================================================================== */
function initFloatingPill(metrics) {
    const pill = document.getElementById("slFloatPill");
    if (!pill) return { update: () => {}, measure: () => {} };
    const linksWrap = document.getElementById("slPillLinks");
    const slider = document.getElementById("slPillSlider");
    const links = Array.from(pill.querySelectorAll(".sl-pill-link"));

    let hoveredLink = null;
    let activeLink = null;
    // Cached link geometry avoids forced reflow when moveSlider runs inside rAF
    const linkRects = new Map();

    const moveSlider = (el) => {
        if (!slider || !linksWrap) return;
        if (!el) {
            slider.classList.remove("is-visible");
            return;
        }
        const rect = linkRects.get(el);
        const w = rect ? rect.width : el.offsetWidth;
        const l = rect ? rect.left : el.offsetLeft;
        slider.style.width = `${w}px`;
        slider.style.transform = `translate3d(${l}px, 0, 0)`;
        slider.classList.add("is-visible");
    };

    links.forEach((a) => {
        a.addEventListener("mouseenter", () => {
            hoveredLink = a;
            moveSlider(a);
        });
    });

    if (linksWrap) {
        linksWrap.addEventListener("mouseleave", () => {
            hoveredLink = null;
            moveSlider(activeLink);
        });
    }

    const userBtn = document.getElementById("slPillUserBtn");
    const userMenu = document.getElementById("slPillUserMenu");
    if (userBtn && userMenu) {
        const closeMenu = () => {
            userMenu.hidden = true;
            userBtn.setAttribute("aria-expanded", "false");
        };
        userBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const open = userMenu.hidden;
            userMenu.hidden = !open;
            userBtn.setAttribute("aria-expanded", String(open));
        });
        document.addEventListener("click", (e) => {
            if (!userMenu.hidden && !userMenu.contains(e.target) && e.target !== userBtn) closeMenu();
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") closeMenu();
        });
    }

    const targets = links.map((a) => ({
        a,
        el: document.querySelector(a.getAttribute("href")),
        top: 0,
        bottom: 0,
    }));

    const measure = () => {
        const syNow = window.scrollY;
        for (const a of links) {
            linkRects.set(a, { width: a.offsetWidth, left: a.offsetLeft });
        }
        for (const item of targets) {
            if (!item.el) continue;
            const r = item.el.getBoundingClientRect();
            item.top = r.top + syNow;
            item.bottom = r.bottom + syNow;
        }
        if (hoveredLink || activeLink) moveSlider(hoveredLink || activeLink);
    };
    measure();

    let lastIsDark = null;

    return {
        measure,
        update(isDark, sy) {
            if (isDark !== lastIsDark) {
                lastIsDark = isDark;
                pill.classList.toggle("is-light-stage", !isDark);
            }
            const mid = sy + (metrics ? metrics.H : window.innerHeight) * 0.45;
            let nextActive = null;
            for (const item of targets) {
                if (!item.el) continue;
                const active = item.top <= mid && item.bottom >= mid;
                item.a.classList.toggle("is-active", active);
                if (active) nextActive = item.a;
            }
            if (nextActive !== activeLink) {
                activeLink = nextActive;
                if (!hoveredLink) moveSlider(activeLink);
            }
        },
    };
}

function initAnchorLinks(storyEl) {
    const links = document.querySelectorAll('.tw-home a[href^="#"]');
    for (const link of links) {
        link.addEventListener("click", (e) => {
            const storyJump = link.getAttribute("data-jump-story");
            if (storyJump && storyEl) {
                e.preventDefault();
                const frac = Number(storyJump) || 0;
                const dest = storyEl.offsetTop + (storyEl.offsetHeight - window.innerHeight) * frac;
                window.scrollTo({ top: Math.round(dest), behavior: "smooth" });
                return;
            }
            const href = link.getAttribute("href");
            if (!href || href.length < 2) return;
            const target = document.querySelector(href);
            if (!target) return;
            e.preventDefault();
            const top = target.getBoundingClientRect().top + window.scrollY;
            const offset = href === "#twStory" || href === "#twManifesto" ? 0 : 88;
            window.scrollTo({ top: Math.max(0, Math.round(top - offset)), behavior: "smooth" });
        });
    }
}

function initSectionReveals(prefersReduced) {
    const items = document.querySelectorAll(
        ".sl-proof .sl-rv, .sl-proof .sl-fadeup, .sl-stays .sl-rv, .sl-stays .sl-fadeup, .sl-destinations .sl-rv, .sl-destinations .sl-fadeup"
    );
    if (prefersReduced || typeof IntersectionObserver === "undefined") {
        items.forEach((el) => el.classList.add("in"));
        return;
    }
    const io = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                if (entry.isIntersecting) {
                    entry.target.classList.add("in");
                    io.unobserve(entry.target);
                }
            }
        },
        { threshold: 0.16 }
    );
    items.forEach((el) => io.observe(el));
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
        panel.popover.hidden = false;
        if (panel.seg) panel.seg.classList.add("is-open");
        if (panel.trigger) panel.trigger.setAttribute("aria-expanded", "true");
    };

    if (cityInput && wherePopover) {
        const cityOpts = Array.from(wherePopover.querySelectorAll(".ab-city-opt"));
        const filterCities = () => {
            const q = cityInput.value.trim().toLowerCase();
            for (const opt of cityOpts) {
                const hay = opt.dataset.search || "";
                opt.hidden = q !== "" && !hay.includes(q);
            }
        };
        cityInput.addEventListener("focus", () => { filterCities(); openPanel("where"); });
        cityInput.addEventListener("click", () => { filterCities(); openPanel("where"); });
        cityInput.addEventListener("input", () => { filterCities(); openPanel("where"); });
        for (const opt of cityOpts) {
            opt.addEventListener("click", () => {
                cityInput.value = opt.dataset.cityOpt || "";
                closeAll();
            });
        }
    }

    if (typeTrigger && typePopover && typeInput && typeDisplay) {
        const opts = Array.from(typePopover.querySelectorAll("[data-type-val]"));
        typeTrigger.addEventListener("click", () => (typePopover.hidden ? openPanel("type") : closeAll()));
        for (const opt of opts) {
            opt.addEventListener("click", () => {
                const val = opt.dataset.typeVal || "All Types";
                const label = opt.dataset.label || "Any stay";
                typeInput.value = val;
                typeDisplay.textContent = label;
                typeDisplay.classList.toggle("is-placeholder", val === "All Types");
                for (const other of opts) {
                    const sel = other === opt;
                    other.classList.toggle("is-selected", sel);
                    other.setAttribute("aria-selected", String(sel));
                }
                closeAll();
            });
        }
    }

    if (priceTrigger && pricePopover && priceInput && priceDisplay) {
        const opts = Array.from(pricePopover.querySelectorAll("[data-price-val]"));
        priceTrigger.addEventListener("click", () => (pricePopover.hidden ? openPanel("price") : closeAll()));
        for (const opt of opts) {
            opt.addEventListener("click", () => {
                const val = opt.dataset.priceVal || "Any Price";
                const label = opt.dataset.label || "Any budget";
                priceInput.value = val;
                priceDisplay.textContent = label;
                priceDisplay.classList.toggle("is-placeholder", val === "Any Price");
                for (const other of opts) {
                    const sel = other === opt;
                    other.classList.toggle("is-selected", sel);
                    other.setAttribute("aria-selected", String(sel));
                }
                closeAll();
            });
        }
    }

    document.addEventListener("click", (e) => {
        if (!form.contains(e.target)) closeAll();
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeAll();
    });
}

function initCategoryRail() {
    const track = document.getElementById("abCatTrack");
    const grid = document.getElementById("abLiveStayGrid");
    if (!track || !grid) return;

    const tabs = Array.from(track.querySelectorAll("[data-cat]"));
    const cards = Array.from(grid.querySelectorAll(".sl-stay-card"));
    const countEl = document.getElementById("abLiveShelfCount");
    const linkEl = document.getElementById("abLiveShelfLink");
    const emptyEl = document.getElementById("abLiveEmpty");
    const emptyLink = document.getElementById("abLiveEmptyLink");

    for (const tab of tabs) {
        tab.addEventListener("click", () => {
            const cat = tab.dataset.cat || "all";
            const href = tab.dataset.href || "/listings";
            for (const other of tabs) {
                const active = other === tab;
                other.classList.toggle("is-active", active);
                other.setAttribute("aria-selected", String(active));
            }
            let visibleCount = 0;
            for (const card of cards) {
                if (cat === "all") {
                    const show = card.dataset.initial === "1";
                    card.hidden = !show;
                    if (show) visibleCount++;
                } else {
                    const tags = (card.dataset.tags || "").split(/\s+/);
                    const match = tags.includes(cat) && visibleCount < 8;
                    card.hidden = !match;
                    if (match) visibleCount++;
                }
            }
            if (countEl) {
                countEl.textContent = visibleCount > 0 ? `${visibleCount} ${visibleCount === 1 ? "stay" : "stays"}` : "0 on shelf";
            }
            if (linkEl) linkEl.setAttribute("href", href);
            if (emptyLink) emptyLink.setAttribute("href", href);
            if (emptyEl) emptyEl.hidden = visibleCount > 0;
        });
    }
}
