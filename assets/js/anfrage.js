(() => {
  // Werk anfragen: Besucher waehlen je Werk Original, Postkarte oder Druck (Format, mit/ohne Rahmen,
  // Anzahl), sammeln beliebig viele Werke und schicken sie in einer Anfrage ab (api/orders.php).
  // Zwei Schritte im selben Fenster: 1 Auswahl, 2 Angaben. Die Liste bleibt im Browser (localStorage),
  // Titel und Bild holt der Server beim Speichern selbst aus gallery.json.
  const KEY = "agb-anfrage-v3";
  const MAX_ITEMS = 20;
  const A = typeof module !== "undefined" ? require("./arten.js") : window.AnfrageArten;

  const clampQty = (q) => Math.max(1, Math.min(50, Math.round(Number(q)) || 1));
  const keys = (catalog) => catalog.map(([key]) => key);
  const known = (catalog, wanted) => keys(catalog).filter((key) => Array.isArray(wanted) && wanted.includes(key));

  // ── Reine Listen-Funktionen (Test: node assets/js/anfrage.test.js) ──
  function cleanOpts(o) {
    return { arten: known(A.ARTEN, o?.arten), formate: known(A.FORMATE, o?.formate), rahmen: !!o?.rahmen, soldOriginal: !!o?.soldOriginal };
  }
  // Ohne Original, wenn es das Werk nur noch als Druck/Postkarte gibt; sonst Druck vor Postkarte
  const pickArt = (opts) => ["original", "druck", "postkarte"].find((a) => opts.arten.includes(a)) || "";

  // Eine Position in sich stimmig machen: Art, Format, Rahmen und Anzahl muessen zu den Optionen des Werks passen
  function fix(i) {
    const opts = cleanOpts(i.opts);
    const art = opts.arten.includes(i.art) ? i.art : pickArt(opts);
    const format = art === "druck" ? (opts.formate.includes(i.format) ? i.format : opts.formate[0]) : "";
    return {
      workId: String(i.workId), title: String(i.title || ""), technique: String(i.technique || ""), image: String(i.image || ""),
      opts, art, format, frame: art === "druck" && opts.rahmen && !!i.frame, qty: art === "original" ? 1 : clampQty(i.qty),
    };
  }
  function clean(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter((i) => i && typeof i.workId === "string").slice(0, MAX_ITEMS).map(fix).filter((i) => i.art);
  }
  // Ein Werk steht nur einmal in der Liste (weitere Varianten: copy)
  function add(list, work, standard) {
    if (list.some((x) => x.workId === work.id) || list.length >= MAX_ITEMS) return list;
    const item = fix({ workId: work.id, title: work.title, technique: work.technique, image: work.images?.[0], opts: A.optionen(work, standard) });
    return item.art ? [...list, item] : list;
  }
  // Gemerkte Werke an den heutigen Stand der Galerie anpassen: Annette kann die Optionen jederzeit
  // aendern oder ein Werk loeschen, waehrend die Liste noch im Browser des Besuchers liegt.
  function sync(list, works, standard) {
    return list.flatMap((i) => {
      const work = works.find((w) => w.id === i.workId);
      return work ? [fix({ ...i, title: work.title, technique: work.technique, image: work.images?.[0] || i.image, opts: A.optionen(work, standard) })] : [];
    }).filter((i) => i.art);
  }
  const patch = (list, index, change) => list.map((x, n) => (n === index ? fix({ ...x, ...change }) : x));
  function copy(list, index) {
    if (list.length >= MAX_ITEMS || !list[index]) return list;
    return [...list.slice(0, index + 1), { ...list[index] }, ...list.slice(index + 1)];
  }
  const remove = (list, index) => list.filter((_, n) => n !== index);
  // "Druck 40 × 60 cm, mit Rahmen · 1 ×"
  function summary(i) {
    const what = A.label(i.art, i.format) + (i.art === "druck" ? (i.frame ? ", mit Rahmen" : ", ohne Rahmen") : "");
    return i.art === "original" ? what : `${what} · ${i.qty} ×`;
  }

  if (typeof module !== "undefined") {
    module.exports = { clean, add, sync, patch, copy, remove, summary, MAX_ITEMS };
    return;
  }

  // ── Browser ──
  let list = [];
  try { list = clean(JSON.parse(localStorage.getItem(KEY))); } catch (e) { /* kein Speicher: Liste gilt nur fuer diese Seite */ }

  let view = "list";      // list = Schritt 1, form = Schritt 2, done = abgeschickt
  let openIdx = 0;        // welche Position in Schritt 1 aufgeklappt ist
  let focusKey = "";      // damit der Fokus nach dem Neuzeichnen am selben Knopf bleibt
  let busy = false;
  let sent = [];
  let formError = "";
  let bad = {};
  const form = { name: "", email: "", street: "", zip: "", city: "", msg: "", web: "", addr: false, note: false };

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const button = (cls, text, onClick) => {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  };

  function save(next) {
    list = next;
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* siehe oben */ }
    const nav = $("nav-anfrage");
    if (nav) {
      nav.hidden = !list.length;
      $("nav-anfrage-n").textContent = list.length;
    }
  }
  function commit(next) { save(next); render(); }

  // Auswahl-Chips: Radio-Knoepfe im Gewand von Karten (Tastatur: Pfeile)
  function chips(group, options, value, onPick, cols) {
    const wrap = el("div", "chips" + (cols ? " g" + cols : ""));
    wrap.setAttribute("role", "radiogroup");
    options.forEach(([key, name, disabled]) => {
      const lab = el("label", "chip");
      const input = el("input");
      input.type = "radio";
      input.name = group;
      input.value = key;
      input.checked = key === value;
      input.disabled = !!disabled;
      input.dataset.k = `${group}:${key}`;
      input.addEventListener("change", () => { focusKey = input.dataset.k; onPick(key); });
      lab.classList.toggle("is-on", input.checked);
      lab.classList.toggle("is-off", !!disabled);
      lab.append(input, el("span", null, name));
      wrap.append(lab);
    });
    return wrap;
  }

  function stepper(index, qty) {
    const box = el("div", "stepper");
    const change = (n, k) => { focusKey = k; commit(patch(list, index, { qty: n })); };
    const minus = button("stepper-b", "−", () => change(qty - 1, `q${index}:-`));
    const plus = button("stepper-b", "+", () => change(qty + 1, `q${index}:+`));
    minus.dataset.k = `q${index}:-`;
    plus.dataset.k = `q${index}:+`;
    minus.disabled = qty <= 1;
    plus.disabled = qty >= 50;
    minus.setAttribute("aria-label", "Weniger");
    plus.setAttribute("aria-label", "Mehr");
    box.append(minus, el("span", "stepper-n", qty), plus);
    return box;
  }

  const labeled = (text, node) => {
    const group = el("div", "agroup");
    group.append(el("p", "alabel", text), node);
    return group;
  };
  const thumb = (item) => {
    const img = el("img");
    img.src = item.image;
    img.alt = "";
    return img;
  };

  // Aufgeklappte Position (Schritt 1)
  function card(item, i) {
    const box = el("div", "acard");
    const head = el("div", "acard-h");
    const name = el("div", "acard-t");
    name.append(el("div", "arow-t", item.title), el("div", "ameta", item.technique));
    const del = button("axbtn", "×", () => commit(remove(list, i)));
    del.setAttribute("aria-label", `${item.title} aus der Anfrage nehmen`);
    head.append(thumb(item), name, del);
    box.append(head);

    const o = item.opts;
    const arten = [...(o.soldOriginal ? [["original", "Original", true]] : []), ...A.ARTEN.filter(([k]) => o.arten.includes(k))];
    box.append(labeled("Art", chips(`art${i}`, arten, item.art, (art) => commit(patch(list, i, { art })), Math.min(3, arten.length))));
    if (o.soldOriginal) box.append(el("p", "ahint", "Das Original ist verkauft."));
    if (item.art === "original") box.append(el("p", "ahint", "Ein Unikat."));

    if (item.art === "druck") {
      const formate = A.FORMATE.filter(([k]) => o.formate.includes(k));
      box.append(labeled("Format in cm", chips(`fmt${i}`, formate, item.format, (format) => commit(patch(list, i, { format })), 4)));
    }
    const row = el("div", "arow2");
    if (item.art === "druck" && o.rahmen) {
      row.append(labeled("Rahmen", chips(`rah${i}`, [["ohne", "Ohne"], ["mit", "Mit Rahmen"]], item.frame ? "mit" : "ohne", (v) => commit(patch(list, i, { frame: v === "mit" })))));
    }
    if (item.art !== "original") row.append(labeled("Anzahl", stepper(i, item.qty)));
    if (row.children.length) box.append(row);
    // Eine weitere Variante gibt es nur, wenn das Werk mehr als eine Moeglichkeit hat (nicht bei "nur Original")
    const moeglich = o.arten.reduce((n, a) => n + (a === "druck" ? o.formate.length * (o.rahmen ? 2 : 1) : 1), 0);
    if (moeglich > 1) box.append(button("alink", "Noch eine Variante dieses Werks", () => { openIdx = i + 1; commit(copy(list, i)); }));
    return box;
  }

  // Zugeklappte Position als eine Zeile
  function line(item, i) {
    const row = el("div", "aline");
    const body = el("div", "aline-b");
    body.append(el("div", "arow-t", item.title), el("div", "ameta", summary(item)));
    const del = button("axbtn", "×", () => commit(remove(list, i)));
    del.setAttribute("aria-label", `${item.title} aus der Anfrage nehmen`);
    row.append(thumb(item), body, button("alink", "Ändern", () => { openIdx = i; render(); }), del);
    return row;
  }

  // Kleine Uebersicht "Ihre Auswahl" (Schritt 2 und Danke-Seite)
  function overview(items) {
    const ul = el("ul", "asum");
    items.forEach((item) => {
      const li = el("li");
      li.append(el("span", "asum-t", item.title), el("span", null, summary(item)));
      ul.append(li);
    });
    return ul;
  }

  function field(id, label, key, opts = {}) {
    const wrap = el("div", "afield" + (opts.cls ? " " + opts.cls : ""));
    const lab = el("label", null, label);
    lab.htmlFor = id;
    const input = el("input");
    input.id = id;
    input.type = opts.type || "text";
    input.value = form[key];
    if (opts.auto) input.autocomplete = opts.auto;
    if (opts.ph) input.placeholder = opts.ph;
    input.addEventListener("input", () => { form[key] = input.value; });
    if (bad[key]) {
      input.classList.add("is-bad");
      input.setAttribute("aria-invalid", "true");
      wrap.append(lab, input, el("p", "aerr", bad[key]));
    } else {
      wrap.append(lab, input);
    }
    return wrap;
  }

  // Aufklappbarer Bereich fuer freiwillige Angaben
  function fold(key, title, content) {
    const wrap = el("div", "fold");
    const head = el("button", "fold-h");
    head.type = "button";
    head.setAttribute("aria-expanded", String(form[key]));
    head.append(el("span", null, title), el("span", "fold-opt", "freiwillig"), el("span", "fold-i", form[key] ? "−" : "+"));
    head.addEventListener("click", () => { form[key] = !form[key]; render(); });
    wrap.append(head);
    if (form[key]) wrap.append(content);
    return wrap;
  }

  function head(eyebrow, title, sub) {
    const h = el("div", "ahead");
    const text = el("div");
    text.append(el("p", "meyebrow", eyebrow), el("h3", null, title));
    text.firstChild.nextSibling.id = "a-title";
    if (sub) text.append(el("p", "asub", sub));
    const close = button("axbtn", "×", () => setOpen(false));
    close.setAttribute("aria-label", "Schließen");
    h.append(text, close);
    return h;
  }

  function render() {
    const box = $("abox");
    box.replaceChildren();
    const body = el("div", "abody");
    const foot = el("div", "afoot");
    let errBar = null;

    if (view === "done") {
      box.append(head("Anfrage gesendet", "Danke für Ihre Anfrage"));
      body.append(el("p", "asub", "Ihre Anfrage ist bei Annette angekommen. Sie meldet sich per E-Mail mit Preis und Lieferzeit bei Ihnen."));
      body.append(el("p", "alabel", "Ihre Anfrage"), overview(sent));
      foot.append(button("abtn-p", "Schließen", () => setOpen(false)));
    } else if (!list.length) {
      box.append(head("Anfrage", "Werk anfragen"));
      body.append(el("p", "aempty", "Noch kein Werk ausgewählt. Bei einem Werk auf „Werk anfragen“ klicken."));
      foot.append(button("abtn-p", "Schließen", () => setOpen(false)));
    } else if (view === "list") {
      box.append(head("Anfrage · Schritt 1 von 2", "Werk anfragen", "Unverbindlich. Annette meldet sich mit Preis und Lieferzeit bei Ihnen."));
      openIdx = Math.min(openIdx, list.length - 1);
      list.forEach((item, i) => body.append(i === openIdx ? card(item, i) : line(item, i)));
      foot.append(button("alink", "+ Weiteres Werk hinzufügen", () => setOpen(false)), button("abtn-p", "Weiter", () => { view = "form"; formError = ""; bad = {}; render(); }));
    } else {
      box.append(head("Anfrage · Schritt 2 von 2", "Ihre Angaben", "Damit Annette sich mit Preis und Lieferzeit melden kann."));
      const sum = el("div", "asumh");
      sum.append(el("p", "alabel", "Ihre Auswahl"), button("alink", "Ändern", () => { view = "list"; render(); }));
      body.append(sum, overview(list));
      const two = el("div", "afields");
      two.append(field("a-name", "Ihr Name", "name", { auto: "name" }), field("a-email", "Ihre E-Mail", "email", { type: "email", auto: "email" }));
      body.append(two);

      const addr = el("div", "fold-b");
      addr.append(el("p", "ahint", "Mit Adresse kann Annette direkt bestellen und verschicken."), field("a-street", "Straße und Hausnummer", "street", { auto: "street-address" }));
      const zc = el("div", "aaddr");
      zc.append(field("a-zip", "PLZ", "zip", { auto: "postal-code" }), field("a-city", "Ort", "city", { auto: "address-level2" }));
      addr.append(zc);
      body.append(fold("addr", "Lieferadresse", addr));

      const note = el("div", "fold-b");
      const area = el("textarea");
      area.id = "a-msg";
      area.value = form.msg;
      area.placeholder = "z. B. Wunsch zum Rahmen oder zur Lieferung";
      area.addEventListener("input", () => { form.msg = area.value; });
      note.append(area);
      body.append(fold("note", "Nachricht", note));

      const hp = el("div", "kontakt-hp");
      hp.setAttribute("aria-hidden", "true");
      const hpIn = el("input");
      hpIn.type = "text";
      hpIn.tabIndex = -1;
      hpIn.autocomplete = "off";
      hpIn.value = form.web;
      hpIn.addEventListener("input", () => { form.web = hpIn.value; });
      hp.append(el("label", null, "Website"), hpIn);
      const privacy = el("p", "adsgvo", "Ihre Angaben werden nur zur Bearbeitung der Anfrage verwendet, siehe ");
      const link = el("a", null, "Datenschutz");
      link.href = "impressum.php";
      privacy.append(link, ".");
      body.append(hp, privacy);

      const sendBtn = button("abtn-p", busy ? "Wird gesendet …" : "Anfrage senden", send);
      sendBtn.disabled = busy;
      foot.append(button("alink", "‹ Zurück", () => { view = "list"; render(); }), sendBtn);
      if (formError) errBar = el("p", "aerrbar", formError);
    }
    box.append(body);
    if (errBar) box.append(errBar);
    box.append(foot);

    if (focusKey) {
      box.querySelector(`[data-k="${focusKey}"]`)?.focus();
      focusKey = "";
    }
  }

  async function send() {
    bad = {};
    formError = "";
    if (!form.name.trim()) bad.name = "Bitte geben Sie Ihren Namen an.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) bad.email = "Bitte prüfen Sie die E-Mail-Adresse.";
    const given = [form.street, form.zip, form.city].filter((v) => v.trim()).length;
    if (given && given < 3) {
      form.addr = true;
      if (!form.street.trim()) bad.street = "Bitte ergänzen Sie Straße und Hausnummer.";
      if (!form.zip.trim()) bad.zip = "Bitte ergänzen Sie die PLZ.";
      if (!form.city.trim()) bad.city = "Bitte ergänzen Sie den Ort.";
    }
    if (Object.keys(bad).length) {
      formError = "Bitte ergänzen Sie die markierten Felder.";
      return render();
    }

    busy = true;
    render();
    try {
      const response = await fetch("api/orders.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          address: { street: form.street.trim(), zip: form.zip.trim(), city: form.city.trim() },
          message: form.msg.trim(),
          website: form.web,
          items: list.map(({ workId, art, format, frame, qty }) => ({ workId, art, format, frame, qty })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (data.ok) {
        sent = list;
        save([]);
        Object.assign(form, { name: "", email: "", street: "", zip: "", city: "", msg: "", web: "", addr: false, note: false });
        view = "done";
      } else {
        formError = data.error || "Die Anfrage konnte nicht gesendet werden.";
      }
    } catch (e) {
      formError = "Die Anfrage konnte nicht gesendet werden. Bitte versuchen Sie es später erneut.";
    }
    busy = false;
    render();
  }

  function setOpen(open) {
    $("amodal").classList.toggle("open", open);
    document.body.classList.toggle("anfrage-open", open);
    if (open) {
      if (view === "done" && list.length) view = "list";
      render();
      $("abox").focus();
    } else if (view === "done") {
      view = "list";
    }
  }

  function init() {
    if (!$("amodal")) return;
    $("amodal").addEventListener("click", (event) => { if (event.target === $("amodal")) setOpen(false); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && $("amodal").classList.contains("open")) setOpen(false); });
    $("nav-anfrage")?.addEventListener("click", () => {
      document.getElementById("site-nav")?.classList.remove("menu-open");
      document.body.classList.remove("menu-open");
      view = "list";
      openIdx = 0;
      setOpen(true);
      refresh();
    });
    save(list);
  }

  // Auf Seiten ohne Galerie die aktuellen Werke selbst holen (gleiche Quellen wie gallery.js)
  async function refresh() {
    if (!list.length) return;
    for (const url of ["api/gallery.php", "data/gallery.json"]) {
      try {
        const response = await fetch(url);
        if (!response.ok) continue;
        const data = await response.json();
        resync(A.werke(data), data.anfrage || null);
        return;
      } catch (e) { /* naechste Quelle */ }
    }
  }
  function resync(works, standard) {
    save(sync(list, works, standard));
    if ($("amodal").classList.contains("open")) render();
  }

  // Vom "Werk anfragen"-Knopf (gallery.js) aufgerufen: Werk vormerken und das Fenster zeigen.
  window.Anfrage = {
    sync: resync,
    open(work, standard) {
      save(add(list, work, standard));
      openIdx = Math.max(0, list.findIndex((x) => x.workId === work.id));
      view = "list";
      setOpen(true);
    },
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
