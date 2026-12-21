(() => {
  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initScrollNav() {
    const nav = document.getElementById("site-nav");
    if (!nav) return;

    let ticking = false;
    window.addEventListener(
      "scroll",
      () => {
        if (ticking) return;
        requestAnimationFrame(() => {
          nav.classList.toggle("scrolled", window.scrollY > 70);
          ticking = false;
        });
        ticking = true;
      },
      { passive: true }
    );
  }

  // Handy-Menue: Knopf oeffnet/schliesst, Link/Escape/Vergroessern schliesst ebenfalls
  function initMenu() {
    const nav = document.getElementById("site-nav");
    const btn = nav && nav.querySelector(".nav-toggle");
    if (!btn) return;
    const set = (open) => {
      nav.classList.toggle("menu-open", open);
      document.body.classList.toggle("menu-open", open);
      btn.setAttribute("aria-expanded", String(open));
      btn.setAttribute("aria-label", open ? "Menü schließen" : "Menü öffnen");
    };
    btn.addEventListener("click", () => set(!nav.classList.contains("menu-open")));
    nav.querySelectorAll(".nav-menu a").forEach((a) => a.addEventListener("click", () => set(false)));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
    window.matchMedia("(min-width: 701px)").addEventListener("change", () => set(false));
  }

  // ── Bildausschnitt (Gegenstueck zu partials/crop.php: gleiche Ausgabe) ──
  function cropNorm(c, alt) {
    if (typeof c === "string") c = { src: c };
    c = c && typeof c === "object" ? c : {};
    const pos = /^\d{1,3}(\.\d+)?% \d{1,3}(\.\d+)?%$/.test(c.pos || "") ? c.pos : "50% 50%";
    const z = parseFloat(c.zoom);
    return { src: String(c.src || "").trim(), alt: c.alt != null ? String(c.alt) : alt || "", pos, zoom: z >= 1 && z <= 3 ? Math.round(z * 100) / 100 : 1 };
  }
  function cropVars(c) {
    const [x, y] = c.pos.split(" ");
    return `--px:${x};--py:${y};--z:${c.zoom}`;
  }
  function cropHtml(c, alt, cls, imgAttrs) {
    c = cropNorm(c, alt);
    return `<span class="crop${cls ? " " + escapeHtml(cls) : ""}"><img src="${escapeHtml(c.src)}" alt="${escapeHtml(c.alt)}" style="${escapeHtml(cropVars(c))}"${imgAttrs ? " " + imgAttrs : ""}></span>`;
  }

  // ── Aktuelles: Bilder durchklicken / wischen (scroll-snap), Pfeile + Punkte ──
  function initNewsSlides(root) {
    (root || document).querySelectorAll("[data-news-media]").forEach((media) => {
      if (media.dataset.ready) return;
      media.dataset.ready = "1";
      const track = media.querySelector(".news-track");
      const dots = [...media.querySelectorAll(".news-dot")];
      const go = (dir) => track.scrollBy({ left: dir * track.clientWidth, behavior: "smooth" });
      media.querySelector(".news-prev")?.addEventListener("click", () => go(-1));
      media.querySelector(".news-next")?.addEventListener("click", () => go(1));
      const sync = () => {
        const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
        dots.forEach((d, k) => d.classList.toggle("on", k === i));
      };
      track.addEventListener("scroll", sync, { passive: true });
      sync();
    });
  }

  function onReady(callback) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", callback);
    } else {
      callback();
    }
  }

  window.Site = {
    escapeHtml,
    cropNorm,
    cropVars,
    cropHtml,
    initNewsSlides,
    onReady,
    scrollToTop(behavior = "auto") {
      window.scrollTo({ top: 0, behavior });
    },
  };

  onReady(initScrollNav);
  onReady(initMenu);
  onReady(() => initNewsSlides());
})();
