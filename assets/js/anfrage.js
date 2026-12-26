(() => {
  // Anfrage-Liste fuer Drucke und Postkarten: Besucher merken beliebig viele Werke vor und
  // schicken sie in einer Anfrage ab (api/orders.php). Die Liste bleibt im Browser (localStorage),
  // Titel und Bild holt der Server beim Speichern selbst aus gallery.json.
  const KEY = "agb-anfrage-v1";
  const KINDS = { postkarte: "Postkarte", druck: "Druck" };
  const MAX_ITEMS = 20;

  const same = (a, b) => a.workId === b.workId && a.kind === b.kind;
  const clampQty = (q) => Math.max(1, Math.min(50, Math.round(Number(q)) || 1));

  // ── Reine Listen-Funktionen (Test: node assets/js/anfrage.test.js) ──
  function clean(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((i) => i && typeof i.workId === "string" && KINDS[i.kind])
      .slice(0, MAX_ITEMS)
      .map((i) => ({ workId: i.workId, kind: i.kind, qty: clampQty(i.qty), title: String(i.title || ""), image: String(i.image || "") }));
  }
  // Ein Klick merkt vor, der zweite nimmt wieder heraus.
  function toggle(list, item) {
    if (list.some((x) => same(x, item))) return list.filter((x) => !same(x, item));
    return list.length >= MAX_ITEMS ? list : [...list, { ...item, qty: 1 }];
  }
  function setQty(list, item, qty) {
    return list.map((x) => (same(x, item) ? { ...x, qty: clampQty(qty) } : x));
  }

  if (typeof module !== "undefined") {
    module.exports = { clean, toggle, setQty, KINDS, MAX_ITEMS };
    return;
  }

  // ── Browser ──
  let list = [];
  try { list = clean(JSON.parse(localStorage.getItem(KEY))); } catch (e) { /* kein Speicher: Liste gilt nur fuer diese Seite */ }

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };

  function commit(next) {
    list = next;
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* siehe oben */ }
    refresh();
  }

  function paint(btn) {
    const on = list.some((x) => x.workId === btn.dataset.work && x.kind === btn.dataset.kind);
    btn.setAttribute("aria-pressed", String(on));
    btn.textContent = on ? `✓ ${KINDS[btn.dataset.kind]}` : `${KINDS[btn.dataset.kind]} anfragen`;
  }

  function refresh() {
    document.querySelectorAll(".apbtn").forEach(paint);
    const pill = $("apill");
    if (pill) {
      pill.hidden = !list.length;
      $("apill-n").textContent = list.reduce((sum, x) => sum + x.qty, 0);
    }
    if ($("amodal")?.classList.contains("open")) renderList();
  }

  // Die zwei Knoepfe unter einem Werk (von gallery.js eingebaut).
  function actions(work) {
    const wrap = el("div", "aprint");
    Object.keys(KINDS).forEach((kind) => {
      const btn = el("button", "apbtn");
      btn.type = "button";
      btn.dataset.work = work.id;
      btn.dataset.kind = kind;
      btn.addEventListener("click", () => commit(toggle(list, { workId: work.id, kind, title: work.title, image: work.images[0] || "" })));
      paint(btn);
      wrap.append(btn);
    });
    return wrap;
  }

  function renderList() {
    const box = $("alist");
    box.replaceChildren();
    $("aform").hidden = !list.length;
    if (!list.length) {
      box.append(el("p", "aempty", "Die Liste ist leer. Bei den Werken auf „Postkarte anfragen“ oder „Druck anfragen“ klicken."));
      return;
    }
    list.forEach((item) => {
      const row = el("div", "arow");
      const img = el("img");
      img.src = item.image;
      img.alt = "";
      const name = el("div", "arow-t", item.title);
      name.prepend(el("span", "arow-k", KINDS[item.kind]));
      const qty = el("input");
      qty.type = "number";
      qty.min = "1";
      qty.max = "50";
      qty.value = item.qty;
      qty.setAttribute("aria-label", `Anzahl ${KINDS[item.kind]} ${item.title}`);
      qty.addEventListener("change", () => commit(setQty(list, item, qty.value)));
      const del = el("button", "arow-x", "×");
      del.type = "button";
      del.setAttribute("aria-label", `${item.title} aus der Liste nehmen`);
      del.addEventListener("click", () => commit(toggle(list, item)));
      row.append(img, name, qty, del);
      box.append(row);
    });
  }

  function setStatus(text, kind) {
    const s = $("a-status");
    s.textContent = text;
    s.className = "astatus" + (kind ? " is-" + kind : "");
  }

  async function send() {
    const name = $("a-name").value.trim();
    const email = $("a-email").value.trim();
    if (!name || !email) return setStatus("Bitte Name und E-Mail angeben.", "error");

    const btn = $("a-send");
    btn.disabled = true;
    setStatus("");
    try {
      const response = await fetch("api/orders.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          message: $("a-msg").value.trim(),
          website: $("a-web").value,
          items: list.map(({ workId, kind, qty }) => ({ workId, kind, qty })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (data.ok) {
        commit([]);
        ["a-name", "a-email", "a-msg", "a-web"].forEach((id) => ($(id).value = ""));
        setStatus("Danke! Ihre Anfrage ist bei Annette angekommen. Sie meldet sich bei Ihnen per E-Mail.", "success");
      } else {
        setStatus(data.error || "Die Anfrage konnte nicht gesendet werden.", "error");
      }
    } catch (e) {
      setStatus("Die Anfrage konnte nicht gesendet werden. Bitte versuchen Sie es später erneut.", "error");
    } finally {
      btn.disabled = false;
    }
  }

  const setOpen = (open) => {
    $("amodal").classList.toggle("open", open);
    if (open) { setStatus(""); renderList(); }
  };

  function init() {
    if (!$("amodal")) return;
    $("apill").addEventListener("click", () => setOpen(true));
    $("amodal").addEventListener("click", (event) => { if (event.target === $("amodal")) setOpen(false); });
    $("a-close").addEventListener("click", () => setOpen(false));
    $("a-send").addEventListener("click", send);
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") setOpen(false); });
    refresh();
  }

  window.Anfrage = { actions };
  window.Site?.onReady(init);
})();
