(() => {
  let styles = [];
  let works = [];
  let anfrageStandard = null; // gallery.json "anfrage": was bei Werken ohne eigene Auswahl angeboten wird
  let currentStyleId = null;
  let lightboxImages = [];
  let lightboxIndex = 0;
  let lightboxTitle = "";

  async function fetchJson(endpoints) {
    for (const endpoint of endpoints) {
      try {
        const response = await fetch(endpoint);
        if (!response.ok) continue;
        return await response.json();
      } catch (error) {
        // Try the next endpoint. This keeps the POC usable with simple local servers.
      }
    }
    throw new Error("Galerie konnte nicht geladen werden.");
  }

  async function loadGalleryData() {
    const data = await fetchJson(["api/gallery.php", "data/gallery.json"]);
    styles = (data.styles || []).map((style) => ({
      id: style.id,
      name: style.name,
      description: style.description,
      thumbnail: style.thumbnail,
      thumbnailPosition: style.thumbnailPosition || null,
    }));
    anfrageStandard = data.anfrage || null;
    works = (window.AnfrageArten ? window.AnfrageArten.werke(data) : data.works || []).map((work) => ({
      id: work.id,
      styleId: work.styleId,
      title: work.title,
      technique: work.technique,
      price: work.price || "",
      description: work.description,
      images: Array.isArray(work.images) ? work.images : work.image ? [work.image] : [],
      sold: !!work.sold,
      anfrage: work.anfrage || null,
    }));
    window.Anfrage?.sync(works, anfrageStandard);
  }

  function textNode(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text || "";
    return element;
  }

  function renderOverview() {
    const overview = document.getElementById("gov");
    const detail = document.getElementById("gdet");
    const grid = document.getElementById("sgrid");
    if (!overview || !detail || !grid) return;

    overview.style.display = "block";
    detail.style.display = "none";
    grid.replaceChildren();

    styles.forEach((style) => {
      const count = works.filter((work) => work.styleId === style.id).length;
      const card = document.createElement("article");
      card.className = "style-card";
      card.tabIndex = 0;
      card.addEventListener("click", () => openStyle(style.id));
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openStyle(style.id);
        }
      });

      const image = document.createElement("img");
      image.className = "sthumb";
      image.src = style.thumbnail;
      image.alt = style.name;
      image.loading = "lazy";
      image.style.objectPosition = style.thumbnailPosition || "50% 50%";

      const info = document.createElement("div");
      info.className = "sinfo";
      info.append(
        textNode("div", "sname", style.name),
        textNode("div", "scount", `${count} Werk${count !== 1 ? "e" : ""}`),
        textNode("div", "sdesc", style.description),
        textNode("span", "senter", "Werke ansehen ->")
      );

      card.append(image, info);
      grid.append(card);
    });
  }

  function openStyle(id) {
    currentStyleId = id;
    const style = styles.find((item) => item.id === id);
    if (!style) return;

    document.getElementById("g-title").textContent = style.name;
    document.getElementById("g-desc").textContent = style.description;
    renderWorksList();

    document.getElementById("gov").style.display = "none";
    document.getElementById("gdet").style.display = "block";
    window.Site?.scrollToTop();
  }

  function backToOverview() {
    document.getElementById("gdet").style.display = "none";
    document.getElementById("gov").style.display = "block";
    window.Site?.scrollToTop();
  }

  // Zum verlinkten Werk springen (Startseite, Highlights). Die Bilder davor laden sonst erst spaeter
  // (loading="lazy") und schieben das Ziel beim Nachladen aus dem Bild: erst laden, dann scrollen.
  async function highlightWork(workId) {
    const target = document.getElementById("work-" + workId);
    if (!target) return;
    const items = [...document.querySelectorAll("#wlist .witem")];
    const images = items.slice(0, items.indexOf(target) + 1).flatMap((item) => [...item.querySelectorAll("img")]);
    images.forEach((img) => { img.loading = "eager"; });
    await Promise.race([
      Promise.all(images.map((img) => img.decode().catch(() => {}))),
      new Promise((resolve) => setTimeout(resolve, 4000)), // langsame Leitung: trotzdem springen
    ]);
    target.scrollIntoView({ block: "start" });
    target.classList.add("witem-highlighted");
    setTimeout(() => target.classList.remove("witem-highlighted"), 2500);
  }

  function renderWorksList() {
    const list = works.filter((work) => work.styleId === currentStyleId);
    const count = document.getElementById("wcount");
    const wrap = document.getElementById("wlist");
    if (!count || !wrap) return;

    count.textContent = `${list.length} Werk${list.length !== 1 ? "e" : ""}`;
    wrap.replaceChildren();

    if (!list.length) {
      wrap.append(textNode("p", "empty", "Keine Werke gefunden."));
      return;
    }

    list.forEach((work) => {
      const item = document.createElement("article");
      item.className = "witem";
      item.id = "work-" + work.id;

      let previewIndex = 0;

      const imageWrap = document.createElement("div");
      imageWrap.className = "witem-image";

      const image = document.createElement("img");
      image.src = work.images[0] || "";
      image.alt = work.title;
      image.loading = "lazy";

      if (work.images.length) {
        imageWrap.classList.add("is-zoomable");
        imageWrap.tabIndex = 0;
        imageWrap.setAttribute("role", "button");
        imageWrap.setAttribute("aria-label", `${work.title} groß ansehen`);
        imageWrap.addEventListener("click", () => openLightbox(work.images, previewIndex, work.title));
        imageWrap.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openLightbox(work.images, previewIndex, work.title);
          }
        });
      }

      imageWrap.append(image);

      if (work.images.length > 1) {
        const showPreview = (index) => {
          previewIndex = (index + work.images.length) % work.images.length;
          image.src = work.images[previewIndex];
        };

        const prevBtn = document.createElement("button");
        prevBtn.type = "button";
        prevBtn.className = "witem-nav witem-prev";
        prevBtn.innerHTML = "‹";
        prevBtn.setAttribute("aria-label", "Vorheriges Bild");
        prevBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          showPreview(previewIndex - 1);
        });

        const nextBtn = document.createElement("button");
        nextBtn.type = "button";
        nextBtn.className = "witem-nav witem-next";
        nextBtn.innerHTML = "›";
        nextBtn.setAttribute("aria-label", "Nächstes Bild");
        nextBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          showPreview(previewIndex + 1);
        });

        imageWrap.append(prevBtn, nextBtn);
      }

      if (work.sold) {
        imageWrap.append(textNode("span", "sold-badge", "Verkauft"));
      }

      const details = document.createElement("div");
      details.className = "wdet";
      if (work.sold) details.append(textNode("p", "wsold", "Original verkauft"));
      details.append(
        textNode("h3", "wtitle", work.title),
        textNode("p", "wmeta", work.technique),
        textNode("p", "wdesc", work.description)
      );
      if (work.price) {
        details.append(textNode("p", "wprice", work.price));
      }

      // Ein Knopf fuer alles: Original, Postkarte oder Druck waehlt man im Fenster (anfrage.js).
      // Was angeboten wird, bestimmt Annette im Admin (arten.js); wird nichts angeboten, gibt es keinen Knopf.
      const offered = window.AnfrageArten ? window.AnfrageArten.optionen(work, anfrageStandard) : { arten: ["original"] };
      if (offered.arten.length) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "abtn";
        button.textContent = "Werk anfragen";
        button.addEventListener("click", () => window.Anfrage?.open(work, anfrageStandard));
        details.append(button);
      }

      item.append(imageWrap, details);
      wrap.append(item);
    });
  }

  function openLightbox(images, index, title = "") {
    if (!images?.length) return;
    lightboxImages = images;
    lightboxIndex = index;
    lightboxTitle = title;
    showLightboxImage();
    document.getElementById("glightbox")?.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function showLightboxImage() {
    const img = document.getElementById("glightbox-img");
    const counter = document.getElementById("glightbox-counter");
    const prevBtn = document.querySelector("[data-lightbox-prev]");
    const nextBtn = document.querySelector("[data-lightbox-next]");
    if (!img) return;

    img.src = lightboxImages[lightboxIndex];
    img.alt = lightboxTitle;

    const multiple = lightboxImages.length > 1;
    if (counter) {
      counter.textContent = multiple ? `${lightboxIndex + 1} / ${lightboxImages.length}` : "";
      counter.style.display = multiple ? "block" : "none";
    }
    if (prevBtn) prevBtn.style.display = multiple ? "flex" : "none";
    if (nextBtn) nextBtn.style.display = multiple ? "flex" : "none";
  }

  function nextLightboxImage() {
    if (lightboxImages.length < 2) return;
    lightboxIndex = (lightboxIndex + 1) % lightboxImages.length;
    showLightboxImage();
  }

  function prevLightboxImage() {
    if (lightboxImages.length < 2) return;
    lightboxIndex = (lightboxIndex - 1 + lightboxImages.length) % lightboxImages.length;
    showLightboxImage();
  }

  function closeLightbox() {
    document.getElementById("glightbox")?.classList.remove("open");
    document.body.style.overflow = "";
  }

  async function initGallery() {
    if (!document.getElementById("page-galerie")) return;

    const backButton = document.querySelector("[data-gallery-back]");
    backButton?.addEventListener("click", backToOverview);

    const lightbox = document.getElementById("glightbox");
    lightbox?.addEventListener("click", (event) => {
      if (event.target === lightbox) closeLightbox();
    });
    document.querySelector("[data-lightbox-close]")?.addEventListener("click", closeLightbox);
    document.querySelector("[data-lightbox-prev]")?.addEventListener("click", prevLightboxImage);
    document.querySelector("[data-lightbox-next]")?.addEventListener("click", nextLightboxImage);
    document.addEventListener("keydown", (event) => {
      if (!lightbox?.classList.contains("open")) return;
      if (event.key === "Escape") closeLightbox();
      if (event.key === "ArrowLeft") prevLightboxImage();
      if (event.key === "ArrowRight") nextLightboxImage();
    });

    try {
      await loadGalleryData();

      const params = new URLSearchParams(window.location.search);
      const requestedStyleId = params.get("style");
      const requestedWorkId = params.get("work");
      const styleExists = requestedStyleId && styles.some((style) => style.id === requestedStyleId);

      if (styleExists) {
        openStyle(requestedStyleId);
        if (requestedWorkId) {
          highlightWork(requestedWorkId);
        }
      } else {
        renderOverview();
      }
    } catch (error) {
      const grid = document.getElementById("sgrid");
      grid?.replaceChildren(textNode("p", "empty", "Galerie konnte nicht geladen werden."));
      console.error(error);
    }
  }

  window.Site?.onReady(initGallery);
})();
