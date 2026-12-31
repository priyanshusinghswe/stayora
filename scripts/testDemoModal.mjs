import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const scriptSource = fs.readFileSync(path.resolve("public/js/navbar.js"), "utf8");

function runNavbar(storageImpl, { initialFocused = null } = {}) {
    const modal = { hidden: true };
    let ackFocused = false;
    const ackListeners = [];
    const ack = {
        focus() {
            ackFocused = true;
        },
        addEventListener(type, fn) {
            if (type === "click") ackListeners.push(fn);
        },
    };

    const docListeners = [];
    const winListeners = [];
    const body = { style: { overflow: "auto" } };

    const doc = {
        documentElement: { style: { setProperty() {} } },
        body,
        activeElement: initialFocused || body,
        getElementById: (id) => (id === "demoModal" ? modal : id === "demoModalAck" ? ack : null),
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener(type, fn, capture = false) {
            docListeners.push({ type, fn, capture: Boolean(capture) });
        },
        removeEventListener(type, fn, capture = false) {
            const idx = docListeners.findIndex(
                (l) => l.type === type && l.fn === fn && l.capture === Boolean(capture)
            );
            if (idx !== -1) docListeners.splice(idx, 1);
        },
    };

    const win = {
        sessionStorage: storageImpl,
        location: { hash: "" },
        scrollY: 0,
        addEventListener(type, fn) {
            winListeners.push({ type, fn });
        },
        requestAnimationFrame: (cb) => cb(),
        setTimeout() {},
        clearTimeout() {},
    };

    vm.runInNewContext(scriptSource, { window: win, document: doc, console });
    for (const l of docListeners.filter((x) => x.type === "DOMContentLoaded")) l.fn();

    const dispatchKeydown = (key, extraBubbleListener) => {
        let defaultPrevented = false;
        let stoppedImmediate = false;
        const evt = {
            key,
            preventDefault() {
                defaultPrevented = true;
            },
            stopImmediatePropagation() {
                stoppedImmediate = true;
            },
            stopPropagation() {},
        };
        // Run capture listeners first, then bubble listeners (matches DOM event flow)
        for (const l of [...docListeners].filter((x) => x.type === "keydown" && x.capture)) {
            l.fn(evt);
            if (stoppedImmediate) break;
        }
        if (!stoppedImmediate && extraBubbleListener) {
            extraBubbleListener(evt);
        }
        return { defaultPrevented, stoppedImmediate };
    };

    return {
        modal,
        body,
        wasAckFocused: () => ackFocused,
        resetAckFocused: () => {
            ackFocused = false;
        },
        clickAck: () => ackListeners.forEach((fn) => fn()),
        dispatchKeydown,
        dispatchPageshow: () => winListeners.filter((x) => x.type === "pageshow").forEach((l) => l.fn({ persisted: true })),
        keydownListenerCount: () => docListeners.filter((x) => x.type === "keydown").length,
    };
}

// 1. First visit: opens modal, locks overflow, focuses CTA, traps Tab, restores focus + overflow on click
const store = new Map();
const memStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
};

let prevRestored = false;
const prevEl = { isConnected: true, focus() { prevRestored = true; } };
const r1 = runNavbar(memStorage, { initialFocused: prevEl });
assert.equal(r1.modal.hidden, false);
assert.equal(r1.wasAckFocused(), true);
assert.equal(r1.body.style.overflow, "hidden");

// Tab stays trapped on #demoModalAck
r1.resetAckFocused();
const tabRes = r1.dispatchKeydown("Tab");
assert.equal(tabRes.defaultPrevented, true);
assert.equal(r1.wasAckFocused(), true);

// Clicking button closes modal, restores overflow & prior focus, persists ack, and cleans up keydown
r1.clickAck();
assert.equal(r1.modal.hidden, true);
assert.equal(r1.body.style.overflow, "auto");
assert.equal(prevRestored, true);
assert.equal(store.get("stayora_demo_ack"), "1");
assert.equal(r1.keydownListenerCount(), 0);

// 2. Repeat visit skips modal completely
const r2 = runNavbar(memStorage);
assert.equal(r2.modal.hidden, true);
assert.equal(r2.body.style.overflow, "auto");

// 3. Escape closes only #demoModal and stops propagation before background modal listeners
store.clear();
const r3 = runNavbar(memStorage);
assert.equal(r3.modal.hidden, false);
let bgModalDismissed = false;
const escRes = r3.dispatchKeydown("Escape", () => {
    bgModalDismissed = true;
});
assert.equal(escRes.defaultPrevented, true);
assert.equal(escRes.stoppedImmediate, true);
assert.equal(bgModalDismissed, false, "Escape on #demoModal must not dismiss background modals");
assert.equal(r3.modal.hidden, true);
assert.equal(store.get("stayora_demo_ack"), "1");

// 4. bfcache pageshow hides stale open modal when another page already set stayora_demo_ack
store.clear();
const r4 = runNavbar(memStorage);
assert.equal(r4.modal.hidden, false);
assert.equal(r4.body.style.overflow, "hidden");
store.set("stayora_demo_ack", "1");
r4.dispatchPageshow();
assert.equal(r4.modal.hidden, true);
assert.equal(r4.body.style.overflow, "auto");
assert.equal(r4.keydownListenerCount(), 0);

// 5. Restricted sessionStorage throwing still allows opening and dismissing cleanly
const throwingStorage = {
    getItem() {
        throw new Error("SecurityError");
    },
    setItem() {
        throw new Error("SecurityError");
    },
};
const r5 = runNavbar(throwingStorage);
assert.equal(r5.modal.hidden, false);
r5.clickAck();
assert.equal(r5.modal.hidden, true);
assert.equal(r5.body.style.overflow, "auto");

console.log("All demoModal assertions passed.");
