(function () {
    const CITY_COORDS = {
        goa: [15.4909, 73.8278],
        jaipur: [26.9124, 75.7873],
        manali: [32.2432, 77.1892],
        udaipur: [24.5854, 73.7125],
        mumbai: [19.076, 72.8777],
        "new delhi": [28.6139, 77.209],
        delhi: [28.6139, 77.209],
        bengaluru: [12.9716, 77.5946],
        bangalore: [12.9716, 77.5946],
        coorg: [12.3375, 75.8069],
        madikeri: [12.4244, 75.7382],
        munnar: [10.0889, 77.0595],
        rishikesh: [30.0869, 78.2676],
        shimla: [31.1048, 77.1734],
        mussoorie: [30.4598, 78.0644],
        alibaug: [18.6414, 72.8722],
        lonavala: [18.7557, 73.4091],
        leh: [34.1526, 77.5771],
        srinagar: [34.0837, 74.7973],
        ooty: [11.4102, 76.695],
        pondicherry: [11.9416, 79.8083],
        puducherry: [11.9416, 79.8083],
        kochi: [9.9312, 76.2673],
        darjeeling: [27.041, 88.2663],
        gangtok: [27.3389, 88.6065],
        agra: [27.1767, 78.0081],
        hyderabad: [17.385, 78.4867],
        varanasi: [25.3176, 82.9739],
        pune: [18.5204, 73.8567],
        chennai: [13.0827, 80.2707],
        kolkata: [22.5726, 88.3639],
        ahmedabad: [23.0225, 72.5714],
        chandigarh: [30.7333, 76.7794],
        dehradun: [30.3165, 78.0322],
        nainital: [29.3919, 79.4542],
        wayanad: [11.6854, 76.132],
        kodaikanal: [10.2381, 77.4892],
        hampi: [15.335, 76.46],
        gokarna: [14.5479, 74.3188],
        varkala: [8.7379, 76.7163],
        jodhpur: [26.2389, 73.0243],
        jaisalmer: [26.9157, 70.9083],
    };

    function lookupCityCoords(cityName) {
        const key = String(cityName || "").trim().toLowerCase();
        if (!key) return null;
        if (CITY_COORDS[key]) return CITY_COORDS[key];
        for (const name of Object.keys(CITY_COORDS)) {
            if (key.includes(name) || name.includes(key)) {
                return CITY_COORDS[name];
            }
        }
        return null;
    }

    document.addEventListener("DOMContentLoaded", () => {
        const mapEl = document.getElementById("propertyLocationMap");
        if (!mapEl || typeof window.L === "undefined") return;

        const rawLat = mapEl.dataset.lat;
        const rawLng = mapEl.dataset.lng;
        const city = mapEl.dataset.city || "";
        const propId = mapEl.dataset.propertyId || "";
        const chipLabel = document.getElementById("locationMapChipLabel");

        const parsedLat = rawLat !== "" && rawLat !== undefined ? Number(rawLat) : NaN;
        const parsedLng = rawLng !== "" && rawLng !== undefined ? Number(rawLng) : NaN;
        const hasExactCoords =
            Number.isFinite(parsedLat) &&
            Number.isFinite(parsedLng) &&
            parsedLat >= -90 &&
            parsedLat <= 90 &&
            parsedLng >= -180 &&
            parsedLng <= 180 &&
            !(parsedLat === 0 && parsedLng === 0);

        let center = null;
        let zoom = 14;
        let radiusMeters = 650;

        if (hasExactCoords) {
            // Coordinates received from the server are already privacy-offset to the approximate neighbourhood
            center = [parsedLat, parsedLng];
            zoom = 14;
            radiusMeters = 650;
            if (chipLabel) chipLabel.textContent = "Approximate area";
        } else {
            const fallback = lookupCityCoords(city);
            center = fallback || [20.5937, 78.9629];
            zoom = fallback ? 12 : 5;
            radiusMeters = fallback ? 2400 : 12000;
            if (chipLabel) chipLabel.textContent = fallback ? `${city} area` : "India";
        }

        const map = window.L.map(mapEl, {
            center,
            zoom,
            scrollWheelZoom: false,
            zoomControl: true,
            attributionControl: true,
        });
        map.attributionControl.setPrefix(false);

        window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 18,
            attribution: "&copy; OpenStreetMap contributors",
        }).addTo(map);

        window.L.circle(center, {
            radius: radiusMeters,
            color: "#1b4d7e",
            weight: 1.5,
            opacity: 0.55,
            fillColor: "#1b4d7e",
            fillOpacity: 0.12,
            interactive: false,
        }).addTo(map);

        const pinIcon = window.L.divIcon({
            className: "stayora-map-pin-icon",
            html: '<div class="stayora-map-pin"></div>',
            iconSize: [18, 18],
            iconAnchor: [9, 9],
        });

        window.L.marker(center, { icon: pinIcon, interactive: false }).addTo(map);

        if ("IntersectionObserver" in window) {
            const observer = new IntersectionObserver(
                (entries) => {
                    if (entries[0] && entries[0].isIntersecting) {
                        map.invalidateSize();
                        observer.disconnect();
                    }
                },
                { threshold: 0.05 }
            );
            observer.observe(mapEl);
        }
    });
})();
