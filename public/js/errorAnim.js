(function () {
    const container = document.getElementById("stayoraErrorLottie");
    if (!container) return;

    const codeText = container.getAttribute("data-error-code") || "404";

    const showTextFallback = () => {
        container.classList.add("is-ready");
        container.innerHTML = `<div class="error-glitch-wrap"><span class="error-glitch-code" data-text="${codeText}">${codeText}</span></div>`;
    };

    if (typeof window.lottie === "undefined") {
        showTextFallback();
        return;
    }

    const animPath = container.getAttribute("data-lottie-src");
    if (!animPath) {
        showTextFallback();
        return;
    }

    const reducedMotion =
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    try {
        const anim = window.lottie.loadAnimation({
            container,
            renderer: "svg",
            loop: !reducedMotion,
            autoplay: !reducedMotion,
            path: animPath,
            rendererSettings: {
                preserveAspectRatio: "xMidYMid meet",
                progressiveLoad: true,
            },
        });

        anim.addEventListener("DOMLoaded", () => {
            if (reducedMotion) {
                anim.goToAndStop(0, true);
            }
            container.classList.add("is-ready");
        });

        anim.addEventListener("data_failed", showTextFallback);
    } catch {
        showTextFallback();
    }
})();
