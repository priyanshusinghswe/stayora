import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const scriptPath = path.resolve("public/js/showAvailability.js");
const scriptSource = fs.readFileSync(scriptPath, "utf8");

class FakeClassList {
    constructor() {
        this.set = new Set();
    }
    add(...names) {
        names.forEach((n) => this.set.add(n));
    }
    remove(...names) {
        names.forEach((n) => this.set.delete(n));
    }
    toggle(name, force) {
        if (force === undefined) {
            if (this.set.has(name)) {
                this.set.delete(name);
                return false;
            }
            this.set.add(name);
            return true;
        }
        if (force) this.set.add(name);
        else this.set.delete(name);
        return Boolean(force);
    }
    contains(name) {
        return this.set.has(name);
    }
    syncFromClassName(str) {
        this.set = new Set(String(str || "").split(/\s+/).filter(Boolean));
    }
}

class FakeElement {
    constructor(tagName = "div", id = "") {
        this.tagName = tagName.toUpperCase();
        this.id = id;
        this.attrs = new Map();
        this.dataset = {};
        this.children = [];
        this.parentNode = null;
        this.listeners = new Map();
        this.classList = new FakeClassList();
        this.textContent = "";
        this.value = "";
        this.disabled = false;
        this.hidden = false;
        this.title = "";
        this.href = "";
        this.options = [];
        this.selectedIndex = 0;
    }
    get className() {
        return [...this.classList.set].join(" ");
    }
    set className(val) {
        this.classList.syncFromClassName(val);
    }
    set innerHTML(val) {
        if (val === "") this.children = [];
    }
    get fullText() {
        return [this.textContent, ...this.children.map((c) => c.fullText)].filter(Boolean).join(" ");
    }
    setAttribute(k, v) {
        this.attrs.set(k, String(v));
    }
    getAttribute(k) {
        return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) {
        this.attrs.delete(k);
    }
    appendChild(child) {
        if (child.isFragment) {
            for (const c of child.children) this.appendChild(c);
            child.children = [];
            return child;
        }
        child.parentNode = this;
        this.children.push(child);
        if (this.tagName === "SELECT" && child.tagName === "OPTION") {
            this.options = this.children.filter((c) => c.tagName === "OPTION");
        }
        return child;
    }
    replaceChildren(node) {
        this.children = [];
        if (this.tagName === "SELECT") this.options = [];
        if (node) this.appendChild(node);
    }
    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
    }
    dispatch(type, event = {}) {
        const evt = {
            target: this,
            preventDefault() {},
            ...event,
        };
        for (const fn of this.listeners.get(type) || []) {
            fn(evt);
        }
    }
    contains(node) {
        if (node === this) return true;
        return this.children.some((c) => c.contains(node));
    }
    matches(selector) {
        if (selector === ".planner-cal-day.is-available") {
            return this.classList.contains("planner-cal-day") && this.classList.contains("is-available");
        }
        return false;
    }
    closest(selector) {
        let cur = this;
        while (cur) {
            if (cur.matches(selector)) return cur;
            cur = cur.parentNode;
        }
        return null;
    }
    scrollIntoView() {}
}

async function createHarness(availabilityPayload, { deferFetch = false } = {}) {
    const byId = new Map();
    const mk = (tag, id) => {
        const el = new FakeElement(tag, id);
        if (id) byId.set(id, el);
        return el;
    };

    const planner = mk("div", "stayPlanner");
    planner.setAttribute("data-property-id", "prop-1");
    planner.setAttribute("data-property-available", "1");
    planner.setAttribute("data-is-logged-in", "1");
    planner.setAttribute("data-is-admin", "0");

    const roomSelect = mk("select", "plannerRoomSelect");
    const opt = new FakeElement("option");
    opt.value = "room-1";
    opt.textContent = "Deluxe Suite (₹5000)";
    opt.setAttribute("data-price", "5000");
    opt.setAttribute("data-capacity", "2");
    opt.setAttribute("data-total", "1");
    roomSelect.appendChild(opt);
    roomSelect.value = "room-1";

    mk("select", "plannerRoomsSelect");
    mk("select", "plannerGuestsSelect");
    mk("span", "plannerPriceLabel");
    mk("span", "plannerNightlyPrice");
    const statusEl = mk("div", "plannerStatus");
    mk("div", "plannerBreakdown");
    mk("span", "plannerCalcLabel");
    mk("span", "plannerCalcAmount");
    mk("span", "plannerTotalAmount");
    const bookBtn = mk("a", "plannerBookBtn");

    const checkInCell = mk("button", "plannerCheckInCell");
    const checkOutCell = mk("button", "plannerCheckOutCell");
    const checkInText = mk("span", "plannerCheckInText");
    const checkOutText = mk("span", "plannerCheckOutText");
    const calPopover = mk("div", "plannerCalendarPopover");
    mk("span", "plannerCalRoom");
    const calHint = mk("span", "plannerCalHint");
    const calMonth = mk("span", "plannerCalMonth");
    const calGrid = mk("div", "plannerCalGrid");
    const prevMonth = mk("button", "plannerPrevMonth");
    const nextMonth = mk("button", "plannerNextMonth");
    const clearDates = mk("button", "plannerClearDates");
    const closeCal = mk("button", "plannerCloseCal");

    planner.appendChild(checkInCell);
    planner.appendChild(checkOutCell);
    planner.appendChild(calPopover);
    calPopover.appendChild(calGrid);

    const docListeners = new Map();
    const documentStub = {
        getElementById: (id) => byId.get(id) || null,
        querySelectorAll: () => [],
        createElement: (tag) => new FakeElement(tag),
        createDocumentFragment: () => ({
            isFragment: true,
            children: [],
            appendChild(c) {
                this.children.push(c);
                return c;
            },
        }),
        addEventListener: (type, fn) => {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
    };

    const timers = new Map();
    let nextTimerId = 1;
    const rafQueue = new Map();
    let nextRafId = 1;
    let resolveFetch = null;

    const context = {
        document: documentStub,
        console,
        requestAnimationFrame: (cb) => {
            const id = nextRafId++;
            rafQueue.set(id, cb);
            return id;
        },
        cancelAnimationFrame: (id) => {
            rafQueue.delete(id);
        },
        setTimeout: (fn) => {
            const id = nextTimerId++;
            timers.set(id, fn);
            return id;
        },
        clearTimeout: (id) => {
            timers.delete(id);
        },
        fetch: () =>
            deferFetch
                ? new Promise((res) => {
                      resolveFetch = () => res({ ok: true, json: async () => availabilityPayload });
                  })
                : Promise.resolve({ ok: true, json: async () => availabilityPayload }),
    };

    vm.runInNewContext(scriptSource, context, { filename: "showAvailability.js" });
    if (!deferFetch) {
        await new Promise((r) => setImmediate(r));
    }

    const flushRaf = () => {
        for (const [id, fn] of [...rafQueue.entries()]) {
            rafQueue.delete(id);
            fn();
        }
    };

    const flushTimers = () => {
        for (const [id, fn] of [...timers.entries()]) {
            timers.delete(id);
            fn();
        }
    };

    const dispatchDoc = (type, event = {}) => {
        for (const fn of docListeners.get(type) || []) fn(event);
    };

    const findDayBtn = (dateStr) => {
        for (const cell of calGrid.children) {
            const btn = cell.children[0];
            if (btn && btn.dataset.date === dateStr) return { cell, btn };
        }
        return null;
    };

    const clickDate = (dateStr) => {
        const found = findDayBtn(dateStr);
        assert.ok(found, `Expected selectable day button for ${dateStr}`);
        calGrid.dispatch("click", { target: found.btn });
    };

    const hoverDate = (dateStr) => {
        const found = findDayBtn(dateStr);
        assert.ok(found, `Expected hoverable day button for ${dateStr}`);
        calGrid.dispatch("pointerover", { target: found.btn });
    };

    return {
        statusEl,
        bookBtn,
        checkInCell,
        checkOutCell,
        checkInText,
        checkOutText,
        calPopover,
        calHint,
        calMonth,
        calGrid,
        prevMonth,
        nextMonth,
        clearDates,
        closeCal,
        flushRaf,
        flushTimers,
        dispatchDoc,
        findDayBtn,
        clickDate,
        hoverDate,
        finishFetch: async () => {
            if (resolveFetch) resolveFetch();
            await new Promise((r) => setImmediate(r));
        },
    };
}

// Fixture: room-1 has 1 room, booked 2026-06-15 to 2026-06-16 (night of June 15 is sold out)
const payload = {
    earliestCheckIn: "2026-06-01",
    maxStayNights: 10,
    maxAdvanceDays: 180,
    rooms: [
        {
            id: "room-1",
            roomType: "Deluxe Suite",
            pricePerNight: 5000,
            capacity: 2,
            totalRooms: 1,
            bookings: [{ checkIn: "2026-06-15", checkOut: "2026-06-16", roomsCount: 1 }],
        },
    ],
};

const h = await createHarness(payload);

// 1. Same-frame openCalendar + closeCalendar cancels queued rAF (never stuck open)
h.checkInCell.dispatch("click");
h.closeCal.dispatch("click");
h.flushRaf();
assert.equal(h.calPopover.classList.contains("is-open"), false, "Cancelled rAF must not re-open popover");
assert.equal(h.checkInCell.getAttribute("aria-expanded"), "false");
assert.equal(h.checkOutCell.getAttribute("aria-expanded"), "false");

// 2. Clicking "Check availability" CTA opens calendar via resolveActiveField(undefined)
assert.equal(h.bookBtn.dataset.mode, "check");
h.bookBtn.dispatch("click");
h.flushRaf();
assert.equal(h.calPopover.classList.contains("is-open"), true);
assert.equal(h.checkInCell.classList.contains("is-active"), true);

// Close via Escape and verify aria-expanded resets
h.dispatchDoc("keydown", { key: "Escape" });
assert.equal(h.calPopover.classList.contains("is-open"), false);
assert.equal(h.checkInCell.getAttribute("aria-expanded"), "false");

// 3. Clicking Check-out before Check-in falls back to Check-in
h.checkOutCell.dispatch("click");
h.flushRaf();
assert.equal(h.calPopover.classList.contains("is-open"), true);
assert.equal(h.checkInCell.classList.contains("is-active"), true);
assert.equal(h.checkOutCell.classList.contains("is-active"), false);

// Hover preview is suppressed while activeField === "checkIn"
h.hoverDate("2026-06-12");
assert.equal(h.findDayBtn("2026-06-12").cell.classList.contains("is-hover-end"), false);

// 4. Initial range selection: June 10 -> June 12
h.clickDate("2026-06-10");
assert.equal(h.checkInText.textContent, "10 Jun");
assert.equal(h.checkOutText.textContent, "Add date");
assert.equal(h.checkOutCell.classList.contains("is-active"), true);

h.clickDate("2026-06-12");
assert.equal(h.checkInText.textContent, "10 Jun");
assert.equal(h.checkOutText.textContent, "12 Jun");
assert.equal(h.bookBtn.dataset.mode, "reserve");
h.flushTimers();
assert.equal(h.calPopover.classList.contains("is-open"), false);
assert.equal(h.checkInCell.getAttribute("aria-expanded"), "false");
assert.equal(h.checkOutCell.getAttribute("aria-expanded"), "false");

// 5. Re-open by clicking Check-out: Check-in stays intact, Check-out is active field
h.checkOutCell.dispatch("click");
h.flushRaf();
assert.equal(h.calPopover.classList.contains("is-open"), true);
assert.equal(h.checkOutCell.classList.contains("is-active"), true);
assert.equal(h.checkInCell.classList.contains("is-active"), false);
assert.match(h.calHint.textContent, /Check-in 10 Jun/);

// 6. Hover preview works while editing Check-out even with an existing Check-out set
h.hoverDate("2026-06-14");
assert.equal(h.findDayBtn("2026-06-14").cell.classList.contains("is-hover-end"), true);
assert.equal(h.findDayBtn("2026-06-13").cell.classList.contains("is-hover-range"), true);

// 7. Sold-out night (June 15) IS selectable as checkout morning while editing Check-out
assert.ok(h.findDayBtn("2026-06-15"), "Sold-out night June 15 should be selectable as check-out morning");
h.clickDate("2026-06-15");
assert.equal(h.checkInText.textContent, "10 Jun");
assert.equal(h.checkOutText.textContent, "15 Jun");

// 8. Pending closeTimer is cancelled on nextMonth / clearDates / trigger click
h.nextMonth.dispatch("click");
h.flushTimers();
assert.equal(h.calPopover.classList.contains("is-open"), true, "Paging month within 140ms must cancel closeTimer");
assert.equal(h.calMonth.textContent, "July 2026");
h.prevMonth.dispatch("click");
assert.equal(h.calMonth.textContent, "June 2026");

// 9. Rejected checkout edit (sold-out night in between) preserves dates, and closing restores #plannerStatus
h.clickDate("2026-06-17");
assert.equal(h.checkInText.textContent, "10 Jun");
assert.equal(h.checkOutText.textContent, "15 Jun");
assert.match(h.calHint.textContent, /sold out/i);
assert.equal(h.statusEl.className, "planner-avail-bar is-state-unavailable");

// Closing via outside click restores available status bar for preserved valid range
h.dispatchDoc("click", { target: new FakeElement("div") });
assert.equal(h.calPopover.classList.contains("is-open"), false);
assert.equal(h.statusEl.className, "planner-avail-bar is-state-available");
assert.equal(h.bookBtn.dataset.mode, "reserve");

// 10. Max-nights rejection + Escape recovery
h.checkOutCell.dispatch("click");
h.flushRaf();
h.clickDate("2026-06-25");
assert.match(h.calHint.textContent, /Maximum 10 nights/);
h.dispatchDoc("keydown", { key: "Escape" });
assert.equal(h.statusEl.className, "planner-avail-bar is-state-available");

// 11. Cross-month focusDate jump: select June 28 -> July 2, verify Check-out opens July and Check-in opens June
h.checkInCell.dispatch("click");
h.flushRaf();
h.clickDate("2026-06-28");
h.nextMonth.dispatch("click");
assert.equal(h.calMonth.textContent, "July 2026");
h.clickDate("2026-07-02");
h.flushTimers();
assert.equal(h.checkInText.textContent, "28 Jun");
assert.equal(h.checkOutText.textContent, "2 Jul");

h.checkInCell.dispatch("click");
h.flushRaf();
assert.equal(h.calMonth.textContent, "June 2026", "Clicking Check-in should jump to check-in month");
h.checkOutCell.dispatch("click");
assert.equal(h.calMonth.textContent, "July 2026", "Switching to Check-out should jump to check-out month");
assert.equal(h.calPopover.classList.contains("is-open"), true);

// Clicking Check-out again while already active closes the calendar
h.checkOutCell.dispatch("click");
assert.equal(h.calPopover.classList.contains("is-open"), false);

// 12. Clicking <= checkIn while editing Check-out restarts Check-in and keeps Check-out active
h.checkOutCell.dispatch("click");
h.flushRaf();
h.prevMonth.dispatch("click");
h.clickDate("2026-06-08");
assert.equal(h.checkInText.textContent, "8 Jun");
assert.equal(h.checkOutText.textContent, "Add date");
assert.equal(h.checkOutCell.classList.contains("is-active"), true);

// Complete range and immediately hit Clear within 140ms: closeTimer must be cancelled
h.clickDate("2026-06-11");
h.clearDates.dispatch("click");
h.flushTimers();
assert.equal(h.calPopover.classList.contains("is-open"), true, "Clear within 140ms must cancel closeTimer");
assert.equal(h.checkInText.textContent, "Add date");
assert.equal(h.checkOutText.textContent, "Add date");
assert.equal(h.checkInCell.classList.contains("is-active"), true);

// 13. Async loadAvailability() does not clobber user-navigated month
const hAsync = await createHarness(payload, { deferFetch: true });
hAsync.checkInCell.dispatch("click");
hAsync.flushRaf();
hAsync.nextMonth.dispatch("click");
const chosenMonth = hAsync.calMonth.textContent;
await hAsync.finishFetch();
assert.equal(hAsync.calMonth.textContent, chosenMonth, "Async availability resolve must keep user's viewed month");

console.log("All showAvailability calendar assertions passed.");
