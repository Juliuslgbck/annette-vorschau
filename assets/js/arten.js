(() => {
  // Was man bei einem Werk anfragen kann. Gemeinsam genutzt von der Website (anfrage.js, gallery.js)
  // und vom Admin (admin.js). Die Schluessel stehen in orders.json und muessen mit ORDER_ARTEN
  // und ORDER_FORMATE in api/orders.php uebereinstimmen.
  const ARTEN = [["original", "Original"], ["postkarte", "Postkarte"], ["druck", "Druck"]];
  // Druckformate = Poster-Formate des dm Fotoservice, Angabe in cm
  const FORMATE = [["20x30", "20 × 30"], ["30x40", "30 × 40"], ["40x60", "40 × 60"], ["60x90", "60 × 90"]];
  const STANDARD = { arten: ["original", "postkarte", "druck"], formate: ["20x30", "30x40", "40x60", "60x90"], rahmen: true };

  const keep = (catalog, wanted) => catalog.map(([key]) => key).filter((key) => (wanted || []).includes(key));

  // Wirksame Optionen eines Werks: eigene Auswahl (work.anfrage), sonst Standard aus der Galerie
  // (galerie.anfrage), sonst alles. Verkaufte Werke gibt es nicht mehr als Original (soldOriginal
  // merkt sich das, damit der Dialog es durchgestrichen zeigen kann). Ohne Format kein Druck.
  function optionen(work, standard) {
    const o = work?.anfrage || standard || STANDARD;
    const formate = keep(FORMATE, o.formate);
    let arten = keep(ARTEN, o.arten).filter((a) => a !== "druck" || formate.length);
    const soldOriginal = !!work?.sold && arten.includes("original");
    if (work?.sold) arten = arten.filter((a) => a !== "original");
    return { arten, formate, rahmen: !!o.rahmen, soldOriginal };
  }

  const nameOf = (catalog, key) => (catalog.find(([k]) => k === key) || [])[1] || "";
  // "Druck 30 × 40 cm" / "Postkarte" / "Original"
  const label = (art, format) => (art === "druck" ? `Druck ${nameOf(FORMATE, format)} cm` : nameOf(ARTEN, art));

  // Werke mit der wirksamen Auswahl: die eigene (work.anfrage), sonst die der Serie (style.anfrage);
  // gibt es beides nicht, gilt der Standard der Galerie (siehe optionen)
  const werke = (data) => (data.works || []).map((w) => (w.anfrage ? w : { ...w, anfrage: (data.styles || []).find((s) => s.id === w.styleId)?.anfrage || null }));

  const api = { ARTEN, FORMATE, STANDARD, optionen, label, werke };
  if (typeof module !== "undefined") module.exports = api;
  else window.AnfrageArten = api;
})();
