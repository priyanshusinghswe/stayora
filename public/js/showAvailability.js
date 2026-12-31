// Smooth Airbnb-style availability calendar & live price estimator for show.ejs
// Public read-only via GET /listings/:id/availability; /bookings/* auth stays completely untouched.

const planner = document.getElementById("stayPlanner");

if (planner) {
    const propertyId = planner.getAttribute("data-property-id");
    const isPropertyAvailable = planner.getAttribute("data-property-available") === "1";
    const isLoggedIn = planner.getAttribute("data-is-logged-in") === "1";
    const isAdmin = planner.getAttribute("data-is-admin") === "1";

    const roomSelect = document.getElementById("plannerRoomSelect");
    const roomsCountSelect = document.getElementById("plannerRoomsSelect");
    const guestsSelect = document.getElementById("plannerGuestsSelect");

    const priceLabelEl = document.getElementById("plannerPriceLabel");
    const nightlyPriceEl = document.getElementById("plannerNightlyPrice");
    const statusEl = document.getElementById("plannerStatus");
    const breakdownEl = document.getElementById("plannerBreakdown");
    const calcLabelEl = document.getElementById("plannerCalcLabel");
    const calcAmountEl = document.getElementById("plannerCalcAmount");
    const totalAmountEl = document.getElementById("plannerTotalAmount");
    const bookBtn = document.getElementById("plannerBookBtn");

    const checkInCellEl = document.getElementById("plannerCheckInCell");
    const checkOutCellEl = document.getElementById("plannerCheckOutCell");
    const checkInTextEl = document.getElementById("plannerCheckInText");
    const checkOutTextEl = document.getElementById("plannerCheckOutText");
    const calPopover = document.getElementById("plannerCalendarPopover");
    const calRoomEl = document.getElementById("plannerCalRoom");
    const calHintEl = document.getElementById("plannerCalHint");
    const calMonthEl = document.getElementById("plannerCalMonth");
    const calGridEl = document.getElementById("plannerCalGrid");
    const prevMonthBtn = document.getElementById("plannerPrevMonth");
    const nextMonthBtn = document.getElementById("plannerNextMonth");
    const clearDatesBtn = document.getElementById("plannerClearDates");
    const closeCalBtn = document.getElementById("plannerCloseCal");

    const MONTHS = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
    ];
    const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    const todayStr = formatDate(new Date());

    const state = {
        roomsById: new Map(),
        earliestCheckIn: todayStr,
        maxStayNights: 60,
        maxAdvanceDays: 365,
        checkIn: "",
        checkOut: "",
        activeField: "checkIn",
        viewYear: new Date().getFullYear(),
        viewMonth: new Date().getMonth(),
        isOpen: false,
    };

    // Cached references to current month's day cells for lag-free hover range preview
    let renderedDayCells = [];
    let closeTimer = null;
    let openRafId = 0;
    let hasUserNavigated = false;

    function cancelCloseTimer() {
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
    }

    // --- 1. Simple Date Helpers ---

    function formatDate(dateObj) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, "0");
        const d = String(dateObj.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    function formatShortDate(dateStr) {
        if (!dateStr) return "Add date";
        const parts = dateStr.split("-").map(Number);
        return `${parts[2]} ${SHORT_MONTHS[parts[1] - 1]}`;
    }

    function countNights(checkInStr, checkOutStr) {
        const start = new Date(`${checkInStr}T00:00:00`);
        const end = new Date(`${checkOutStr}T00:00:00`);
        return Math.round((end - start) / (1000 * 60 * 60 * 24));
    }

    function addDays(dateStr, days) {
        const dt = new Date(`${dateStr}T00:00:00`);
        dt.setDate(dt.getDate() + days);
        return formatDate(dt);
    }

    // --- 2. Peak Nightly Occupancy Helpers (same logic as routes/booking.js) ---

    function getSelectedRoom() {
        if (!roomSelect) return null;
        const id = roomSelect.value;
        if (state.roomsById.has(id)) {
            return state.roomsById.get(id);
        }
        const opt = roomSelect.options[roomSelect.selectedIndex];
        if (!opt) return null;
        return {
            id,
            roomType: opt.textContent.split(" (")[0].trim(),
            pricePerNight: Number(opt.getAttribute("data-price")) || 0,
            capacity: Number(opt.getAttribute("data-capacity")) || 1,
            totalRooms: Number(opt.getAttribute("data-total")) || 1,
            bookings: [],
        };
    }

    function getOccupiedOnNight(room, nightStr) {
        let used = 0;
        for (const booking of room.bookings) {
            if (booking.checkIn <= nightStr && booking.checkOut > nightStr) {
                used += Number(booking.roomsCount || 1);
            }
        }
        return used;
    }

    function getAvailableRoomsForRange(room, checkInStr, checkOutStr) {
        const nights = countNights(checkInStr, checkOutStr);
        if (nights < 1) return room.totalRooms;

        const currentDate = new Date(`${checkInStr}T00:00:00`);
        let peakOccupied = 0;

        for (let i = 0; i < nights; i++) {
            const nightStr = formatDate(currentDate);
            const used = getOccupiedOnNight(room, nightStr);
            if (used > peakOccupied) peakOccupied = used;
            currentDate.setDate(currentDate.getDate() + 1);
        }

        return Math.max(0, room.totalRooms - peakOccupied);
    }

    // --- 3. Smooth GPU Popover & Calendar Rendering ---

    function resolveActiveField(preferredField) {
        if (preferredField === "checkOut") {
            return state.checkIn ? "checkOut" : "checkIn";
        }
        if (preferredField === "checkIn") {
            return "checkIn";
        }
        return state.checkIn && !state.checkOut ? "checkOut" : "checkIn";
    }

    function updateActiveFieldHighlight() {
        if (!checkInCellEl || !checkOutCellEl) return;
        const selectingCheckOut = state.isOpen && state.activeField === "checkOut" && Boolean(state.checkIn);
        const selectingCheckIn = state.isOpen && !selectingCheckOut;
        checkInCellEl.classList.toggle("is-active", selectingCheckIn);
        checkOutCellEl.classList.toggle("is-active", selectingCheckOut);
        checkInCellEl.setAttribute("aria-expanded", String(selectingCheckIn));
        checkOutCellEl.setAttribute("aria-expanded", String(selectingCheckOut));
    }

    function updateCalendarHint() {
        const room = getSelectedRoom();
        if (calRoomEl && room) {
            calRoomEl.textContent = `Check room availability · ${room.roomType}`;
        }
        if (!calHintEl) return;
        if (!state.checkIn) {
            calHintEl.textContent = "Select check-in date";
        } else if ((state.isOpen && state.activeField === "checkOut") || !state.checkOut) {
            calHintEl.textContent = `Check-in ${formatShortDate(state.checkIn)} · Select check-out`;
        } else {
            const nights = countNights(state.checkIn, state.checkOut);
            calHintEl.textContent = `${nights} ${nights === 1 ? "night" : "nights"} · ${formatShortDate(state.checkIn)} to ${formatShortDate(state.checkOut)}`;
        }
    }

    function openCalendar(preferredField) {
        if (!calPopover) return;
        cancelCloseTimer();

        const nextField = resolveActiveField(preferredField);
        state.activeField = nextField;

        const focusDate = nextField === "checkOut" ? (state.checkOut || state.checkIn) : state.checkIn;
        if (focusDate) {
            const [y, m] = focusDate.split("-").map(Number);
            state.viewYear = y;
            state.viewMonth = m - 1;
        }

        const wasOpen = state.isOpen;
        state.isOpen = true;
        renderCalendar();
        updateActiveFieldHighlight();
        if (!wasOpen) {
            calPopover.setAttribute("aria-hidden", "false");
            if (openRafId && typeof cancelAnimationFrame === "function") {
                cancelAnimationFrame(openRafId);
            }
            openRafId = requestAnimationFrame(() => {
                openRafId = 0;
                if (state.isOpen) calPopover.classList.add("is-open");
            });
        }
    }

    function closeCalendar() {
        cancelCloseTimer();
        if (openRafId && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(openRafId);
            openRafId = 0;
        }
        if (!calPopover || !state.isOpen) return;
        state.isOpen = false;
        calPopover.classList.remove("is-open");
        calPopover.setAttribute("aria-hidden", "true");
        updateActiveFieldHighlight();
        refreshUI();
    }

    // Lag-free hover preview: only toggles classes on existing DOM nodes (zero DOM rebuild)
    function applyHoverPreview(hoverDateStr) {
        if (!state.checkIn || state.activeField !== "checkOut") return;
        const room = getSelectedRoom();
        if (!room) return;

        let validHoverEnd = "";
        if (hoverDateStr && hoverDateStr > state.checkIn) {
            const nights = countNights(state.checkIn, hoverDateStr);
            if (nights >= 1 && nights <= state.maxStayNights) {
                if (getAvailableRoomsForRange(room, state.checkIn, hoverDateStr) > 0) {
                    validHoverEnd = hoverDateStr;
                }
            }
        }

        for (const item of renderedDayCells) {
            const inHover = Boolean(validHoverEnd && item.date > state.checkIn && item.date < validHoverEnd);
            const isHoverEnd = Boolean(validHoverEnd && item.date === validHoverEnd);
            item.cell.classList.toggle("is-hover-range", inHover);
            item.cell.classList.toggle("is-hover-end", isHoverEnd);
        }
    }

    function clearHoverPreview() {
        for (const item of renderedDayCells) {
            item.cell.classList.remove("is-hover-range", "is-hover-end");
        }
    }

    function renderCalendar() {
        if (!calGridEl || !calMonthEl) return;
        const room = getSelectedRoom();
        if (!room) return;

        calMonthEl.textContent = `${MONTHS[state.viewMonth]} ${state.viewYear}`;
        updateCalendarHint();

        const firstOfMonth = new Date(state.viewYear, state.viewMonth, 1);
        const startWeekday = firstOfMonth.getDay();
        const daysInMonth = new Date(state.viewYear, state.viewMonth + 1, 0).getDate();
        const maxDateStr = addDays(state.earliestCheckIn, state.maxAdvanceDays);

        const [minYear, minMonth] = state.earliestCheckIn.split("-").map(Number);
        if (prevMonthBtn) {
            prevMonthBtn.disabled =
                state.viewYear < minYear || (state.viewYear === minYear && state.viewMonth <= minMonth - 1);
        }

        // Build entire month in 1 off-DOM DocumentFragment -> 1 single paint, zero layout stutter
        const fragment = document.createDocumentFragment();
        renderedDayCells = [];

        for (let blank = 0; blank < startWeekday; blank++) {
            const spacer = document.createElement("span");
            spacer.className = "planner-cal-blank";
            fragment.appendChild(spacer);
        }

        for (let day = 1; day <= daysInMonth; day++) {
            const dateStr = formatDate(new Date(state.viewYear, state.viewMonth, day));
            const cell = document.createElement("div");
            cell.className = "planner-cal-cell";

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "planner-cal-day";
            btn.textContent = String(day);

            const isPast = dateStr < state.earliestCheckIn;
            const isTooFar = dateStr > maxDateStr;
            const isNightSoldOut =
                !isPropertyAvailable || getOccupiedOnNight(room, dateStr) >= room.totalRooms;

            // Allow selecting a sold-out date as CHECK-OUT if every night before it is free
            let canSelectAsCheckout = false;
            if (state.checkIn && state.activeField === "checkOut" && dateStr > state.checkIn) {
                const nights = countNights(state.checkIn, dateStr);
                if (nights >= 1 && nights <= state.maxStayNights) {
                    canSelectAsCheckout = getAvailableRoomsForRange(room, state.checkIn, dateStr) > 0;
                }
            }

            if (dateStr === todayStr) {
                btn.classList.add("is-today");
            }

            if (isPast || isTooFar) {
                btn.disabled = true;
                btn.classList.add("is-past");
            } else if (isNightSoldOut && !canSelectAsCheckout) {
                btn.disabled = true;
                btn.classList.add("is-soldout");
                btn.title = "Sold out";
            } else {
                btn.classList.add("is-available");
                btn.dataset.date = dateStr;
            }

            const isStart = dateStr === state.checkIn;
            const isEnd = dateStr === state.checkOut;
            const hasFullRange = Boolean(state.checkIn && state.checkOut);
            const inRange = Boolean(hasFullRange && dateStr > state.checkIn && dateStr < state.checkOut);

            if (isStart) {
                cell.classList.add("is-start");
                if (hasFullRange) cell.classList.add("has-range");
                btn.classList.add("is-selected");
            }
            if (isEnd) {
                cell.classList.add("is-end");
                if (hasFullRange) cell.classList.add("has-range");
                btn.classList.add("is-selected");
            }
            if (inRange) {
                cell.classList.add("is-in-range");
            }

            cell.appendChild(btn);
            fragment.appendChild(cell);
            renderedDayCells.push({ date: dateStr, cell });
        }

        calGridEl.replaceChildren(fragment);
    }

    function handleDateClick(dateStr) {
        const room = getSelectedRoom();
        if (!room) return;
        cancelCloseTimer();
        hasUserNavigated = true;

        // First click, editing check-in, or picking a date on/before current check-in starts a fresh range
        if (!state.checkIn || state.activeField === "checkIn" || dateStr <= state.checkIn) {
            state.checkIn = dateStr;
            state.checkOut = "";
            state.activeField = "checkOut";
            renderCalendar();
            updateActiveFieldHighlight();
            refreshUI();
            return;
        }

        const nights = countNights(state.checkIn, dateStr);
        if (nights > state.maxStayNights) {
            const msg = `Maximum ${state.maxStayNights} nights per booking`;
            if (calHintEl) calHintEl.textContent = msg;
            setStatus("unavailable", msg);
            return;
        }

        const freeRooms = getAvailableRoomsForRange(room, state.checkIn, dateStr);
        if (freeRooms <= 0) {
            const msg = "Some nights in that range are sold out";
            if (calHintEl) calHintEl.textContent = msg;
            setStatus("unavailable", msg);
            return;
        }

        state.checkOut = dateStr;
        renderCalendar();
        refreshUI();
        // Brief pause so user sees the crisp completed pill range before popover glides shut
        closeTimer = setTimeout(closeCalendar, 140);
    }

    // --- 4. Dropdowns, Price Breakdown & Room Cards Sync ---

    function setStatus(type, text, rightLabel, isAction) {
        if (!statusEl) return;
        const dotClass =
            type === "available"
                ? "is-available"
                : type === "warning"
                    ? "is-warning"
                    : type === "idle"
                        ? "is-idle"
                        : "is-soldout";

        statusEl.hidden = false;
        statusEl.className = `planner-avail-bar is-state-${type}`;
        statusEl.innerHTML = "";

        const left = document.createElement("div");
        left.className = "planner-avail-left";

        const dot = document.createElement("span");
        dot.className = `planner-avail-dot ${dotClass}`;
        dot.setAttribute("aria-hidden", "true");

        const label = document.createElement("span");
        label.className = "planner-avail-text";
        label.textContent = text;

        left.appendChild(dot);
        left.appendChild(label);
        statusEl.appendChild(left);

        if (rightLabel) {
            if (isAction) {
                const actionBtn = document.createElement("button");
                actionBtn.type = "button";
                actionBtn.className = "planner-avail-action";
                actionBtn.textContent = rightLabel;
                actionBtn.addEventListener("click", openCalendar);
                statusEl.appendChild(actionBtn);
            } else {
                const meta = document.createElement("span");
                meta.className = "planner-avail-meta";
                meta.textContent = rightLabel;
                statusEl.appendChild(meta);
            }
        }
    }

    function syncRoomAndGuestSelects(room, maxBookableRooms) {
        if (!roomsCountSelect || !guestsSelect) return;

        const safeMaxRooms = Math.max(1, maxBookableRooms);
        const prevRooms = Number(roomsCountSelect.value) || 1;
        if (roomsCountSelect.options.length !== safeMaxRooms) {
            const frag = document.createDocumentFragment();
            for (let r = 1; r <= safeMaxRooms; r++) {
                const opt = document.createElement("option");
                opt.value = String(r);
                opt.textContent = r === 1 ? "1 Room" : `${r} Rooms`;
                frag.appendChild(opt);
            }
            roomsCountSelect.replaceChildren(frag);
        }
        roomsCountSelect.value = String(Math.min(prevRooms, safeMaxRooms));
        roomsCountSelect.disabled = maxBookableRooms <= 0;

        const chosenRooms = Number(roomsCountSelect.value) || 1;
        const maxGuests = room.capacity * chosenRooms;
        const prevGuests = Number(guestsSelect.value) || 1;

        if (guestsSelect.options.length !== maxGuests) {
            const frag = document.createDocumentFragment();
            for (let g = 1; g <= maxGuests; g++) {
                const opt = document.createElement("option");
                opt.value = String(g);
                opt.textContent = g === 1 ? "1 Guest" : `${g} Guests`;
                frag.appendChild(opt);
            }
            guestsSelect.replaceChildren(frag);
        }
        guestsSelect.value = String(Math.min(prevGuests, maxGuests));
        guestsSelect.disabled = maxBookableRooms <= 0;
    }

    function updateRoomCardsBelow() {
        const statusEls = document.querySelectorAll("[data-room-live-status]");
        statusEls.forEach((el) => {
            const rId = el.getAttribute("data-room-live-status");
            const room = state.roomsById.get(rId);

            if (!room || !state.checkIn || !state.checkOut) {
                el.hidden = true;
                el.textContent = "";
                return;
            }

            const nights = countNights(state.checkIn, state.checkOut);
            const free = isPropertyAvailable ? getAvailableRoomsForRange(room, state.checkIn, state.checkOut) : 0;
            el.hidden = false;

            if (free > 0) {
                const est = (nights * room.pricePerNight).toLocaleString("en-IN");
                el.className = "room-live-status is-available";
                el.textContent = `${free} ${free === 1 ? "room" : "rooms"} available (${nights} ${nights === 1 ? "night" : "nights"}: ₹${est}/room)`;
            } else {
                el.className = "room-live-status is-soldout";
                el.textContent = "Sold out for selected dates";
            }
        });
    }

    function refreshUI() {
        const room = getSelectedRoom();
        if (!room) return;

        if (priceLabelEl) priceLabelEl.textContent = room.roomType;
        if (nightlyPriceEl) nightlyPriceEl.textContent = `₹${room.pricePerNight.toLocaleString("en-IN")}`;

        if (checkInTextEl) {
            checkInTextEl.textContent = formatShortDate(state.checkIn);
            checkInTextEl.classList.toggle("is-placeholder", !state.checkIn);
        }
        if (checkOutTextEl) {
            checkOutTextEl.textContent = formatShortDate(state.checkOut);
            checkOutTextEl.classList.toggle("is-placeholder", !state.checkOut);
        }

        const hasRange = Boolean(state.checkIn && state.checkOut);
        const availableRooms = !isPropertyAvailable
            ? 0
            : hasRange
                ? getAvailableRoomsForRange(room, state.checkIn, state.checkOut)
                : room.totalRooms;

        syncRoomAndGuestSelects(room, availableRooms);

        if (!isPropertyAvailable) {
            setStatus("unavailable", "Currently unavailable");
            if (breakdownEl) breakdownEl.hidden = true;
        } else if (!state.checkIn) {
            if (statusEl) statusEl.hidden = true;
            if (breakdownEl) breakdownEl.hidden = true;
        } else if (!state.checkOut) {
            setStatus("warning", "Select check-out date", formatShortDate(state.checkIn), false);
            if (breakdownEl) breakdownEl.hidden = true;
        } else if (availableRooms <= 0) {
            setStatus("unavailable", "Sold out for selected dates", "", false);
            if (breakdownEl) breakdownEl.hidden = true;
        } else {
            const nights = countNights(state.checkIn, state.checkOut);
            const chosenRooms = Number(roomsCountSelect.value) || 1;
            const total = nights * room.pricePerNight * chosenRooms;

            setStatus(
                "available",
                `${availableRooms} ${availableRooms === 1 ? "room" : "rooms"} available`,
                `${nights} ${nights === 1 ? "night" : "nights"}`,
                false
            );

            if (calcLabelEl) {
                calcLabelEl.textContent = `₹${room.pricePerNight.toLocaleString("en-IN")} × ${nights} ${nights === 1 ? "night" : "nights"} × ${chosenRooms} ${chosenRooms === 1 ? "room" : "rooms"}`;
            }
            if (calcAmountEl) calcAmountEl.textContent = `₹${total.toLocaleString("en-IN")}`;
            if (totalAmountEl) totalAmountEl.textContent = `₹${total.toLocaleString("en-IN")}`;
            if (breakdownEl) breakdownEl.hidden = false;
        }

        // Keeps existing /bookings/new/:roomId auth completely untouched:
        // Before dates are picked -> button acts as "Check availability" (opens calendar)
        // Once valid available dates are picked -> switches to "Reserve" / "Log in to reserve"
        if (bookBtn && !isAdmin && bookBtn.tagName === "A") {
            bookBtn.href = `/bookings/new/${room.id}`;
            if (!isPropertyAvailable) {
                bookBtn.dataset.mode = "disabled";
                bookBtn.classList.add("planner-cta-disabled");
                bookBtn.textContent = "Currently unavailable";
                bookBtn.setAttribute("aria-disabled", "true");
            } else if (!hasRange) {
                bookBtn.dataset.mode = "check";
                bookBtn.classList.remove("planner-cta-disabled");
                bookBtn.textContent = "Check availability";
                bookBtn.removeAttribute("aria-disabled");
            } else if (availableRooms <= 0) {
                bookBtn.dataset.mode = "disabled";
                bookBtn.classList.add("planner-cta-disabled");
                bookBtn.textContent = "Sold out for selected dates";
                bookBtn.setAttribute("aria-disabled", "true");
            } else {
                bookBtn.dataset.mode = "reserve";
                bookBtn.classList.remove("planner-cta-disabled");
                bookBtn.textContent = isLoggedIn ? "Reserve" : "Log in to reserve";
                bookBtn.removeAttribute("aria-disabled");
            }
        }

        // Sync active border, title-side "Selected" pill, and bottom "Select room" button
        document.querySelectorAll("[data-room-card]").forEach((card) => {
            card.classList.toggle("is-selected-room", card.getAttribute("data-room-card") === room.id);
        });
        document.querySelectorAll("[data-selected-pill]").forEach((pill) => {
            pill.hidden = pill.getAttribute("data-selected-pill") !== room.id;
        });
        document.querySelectorAll("[data-select-room]").forEach((btn) => {
            btn.hidden = btn.getAttribute("data-select-room") === room.id;
        });

        updateRoomCardsBelow();
    }

    // --- 5. Event Delegation (1 listener on grid = minimal memory & zero lag) ---

    if (calGridEl) {
        calGridEl.addEventListener("click", (e) => {
            const btn = e.target.closest(".planner-cal-day.is-available");
            if (btn && btn.dataset.date) {
                handleDateClick(btn.dataset.date);
            }
        });

        calGridEl.addEventListener("pointerover", (e) => {
            const btn = e.target.closest(".planner-cal-day.is-available");
            if (btn && btn.dataset.date) {
                applyHoverPreview(btn.dataset.date);
            }
        });

        calGridEl.addEventListener("pointerleave", clearHoverPreview);
    }

    function handleTriggerClick(field) {
        if (!closeTimer && state.isOpen && state.activeField === field) {
            closeCalendar();
            return;
        }
        openCalendar(field);
    }

    if (checkInCellEl) {
        checkInCellEl.addEventListener("click", () => handleTriggerClick("checkIn"));
    }

    if (checkOutCellEl) {
        checkOutCellEl.addEventListener("click", () => handleTriggerClick("checkOut"));
    }

    if (prevMonthBtn) {
        prevMonthBtn.addEventListener("click", () => {
            cancelCloseTimer();
            hasUserNavigated = true;
            state.viewMonth -= 1;
            if (state.viewMonth < 0) {
                state.viewMonth = 11;
                state.viewYear -= 1;
            }
            renderCalendar();
        });
    }

    if (nextMonthBtn) {
        nextMonthBtn.addEventListener("click", () => {
            cancelCloseTimer();
            hasUserNavigated = true;
            state.viewMonth += 1;
            if (state.viewMonth > 11) {
                state.viewMonth = 0;
                state.viewYear += 1;
            }
            renderCalendar();
        });
    }

    if (clearDatesBtn) {
        clearDatesBtn.addEventListener("click", () => {
            cancelCloseTimer();
            state.checkIn = "";
            state.checkOut = "";
            state.activeField = "checkIn";
            renderCalendar();
            updateActiveFieldHighlight();
            refreshUI();
        });
    }

    if (closeCalBtn) {
        closeCalBtn.addEventListener("click", closeCalendar);
    }

    if (roomSelect) {
        roomSelect.addEventListener("change", () => {
            cancelCloseTimer();
            if (state.isOpen) renderCalendar();
            refreshUI();
        });
    }

    // Clicking "Select room" on a room card switches the sidebar planner to that room
    document.querySelectorAll("[data-select-room]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const targetRoomId = btn.getAttribute("data-select-room");
            if (!roomSelect || !targetRoomId) return;
            cancelCloseTimer();
            roomSelect.value = targetRoomId;
            if (state.isOpen) renderCalendar();
            refreshUI();
            planner.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
    });

    if (roomsCountSelect) {
        roomsCountSelect.addEventListener("change", refreshUI);
    }

    if (bookBtn && bookBtn.tagName === "A") {
        bookBtn.addEventListener("click", (e) => {
            if (bookBtn.getAttribute("aria-disabled") === "true") {
                e.preventDefault();
                return;
            }
            if (bookBtn.dataset.mode === "check") {
                e.preventDefault();
                openCalendar();
            }
        });
    }

    document.addEventListener("click", (e) => {
        if (state.isOpen && !planner.contains(e.target)) {
            closeCalendar();
        }
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && state.isOpen) {
            closeCalendar();
        }
    });

    // --- 6. Fetch Public Live Availability (1 single lightweight call) ---

    async function loadAvailability() {
        try {
            const response = await fetch(`/listings/${encodeURIComponent(propertyId)}/availability`);
            if (!response.ok) return;
            const data = await response.json();

            state.earliestCheckIn = data.earliestCheckIn || state.earliestCheckIn;
            state.maxStayNights = Number(data.maxStayNights) || 60;
            state.maxAdvanceDays = Number(data.maxAdvanceDays) || 365;
            state.roomsById.clear();

            for (const room of data.rooms || []) {
                state.roomsById.set(room.id, room);
            }

            if (!state.isOpen && !state.checkIn && !hasUserNavigated) {
                const [y, m] = state.earliestCheckIn.split("-").map(Number);
                state.viewYear = y;
                state.viewMonth = m - 1;
            }

            refreshUI();
            if (state.isOpen) renderCalendar();
        } catch (err) {
            console.error("Failed to fetch availability:", err);
        }
    }

    loadAvailability();
}
