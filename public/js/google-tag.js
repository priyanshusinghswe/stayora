(function () {
    var scriptEl = document.currentScript;
    var tagId = scriptEl ? (scriptEl.getAttribute("data-ga-id") || "").trim() : "";
    if (!tagId) return;

    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() {
        window.dataLayer.push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("config", tagId);
})();
