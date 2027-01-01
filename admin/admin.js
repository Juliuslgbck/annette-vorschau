/* ═══════════════════════════════════════════════════════════════════════════
   Admin-Panel · Annette Gerke-Bischoff
   Verwaltung der Galerie-Daten über die PHP-API
   ═══════════════════════════════════════════════════════════════════════════ */

const API = {
  auth:     '/api/auth.php',
  gallery:  '/api/gallery.php',
  upload:   '/api/upload.php',
  describe: '/api/describe.php',
  backup:   '/api/backup.php',
  orders:   '/api/orders.php',
};

// ── Globaler State ──────────────────────────────────────────────────────────
let galleryData   = { styles: [], works: [] };
let currentStyleId = null;       // welcher Stil ist gerade geöffnet?
let editingWorkId  = null;       // null = neues Werk, sonst work.id
let editingStyleId = null;       // null = neuer Stil, sonst style.id
let workImages           = [];   // Bild-URLs des Werks, das gerade bearbeitet wird
let pendingStyleImageUrl = null; // bereits hochgeladene Bild-URL (Stil)
let pendingStyleThumbnailPosition = null; // gewaehlter Bildausschnitt (object-position), Stil
let csrfToken            = null; // Schutz-Token fuer aendernde Anfragen, kommt vom Server nach Login

/* ─────────────────────────────────────────────────────────────────────────
   INITIALISIERUNG
   ───────────────────────────────────────────────────────────────────────── */
window.addEventListener('DOMContentLoaded', async () => {
  initWorkImageDropzone();
  initStyleFocusPicker();
  makeFrameDraggable('focus-marker', setFocusPos);
  cropDragSetup();

  // Prüfen ob schon eingeloggt
  const res = await fetch(API.auth + '?action=check').catch(() => null);
  if (res?.ok) {
    const data = await res.json();
    if (data.authenticated) {
      csrfToken = data.csrf;
      await startApp();
      return;
    }
  }
  showScreen('login');

  // Enter-Taste im Login-Formular
  ['l-user', 'l-pass'].forEach(id => {
    document.getElementById(id).addEventListener('keydown', e => {
      if (e.key === 'Enter') doLogin();
    });
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   AUTH
   ───────────────────────────────────────────────────────────────────────── */
async function doLogin() {
  const user = document.getElementById('l-user').value.trim();
  const pass = document.getElementById('l-pass').value.trim();
  hideError('login-error');

  if (!user || !pass) {
    showError('login-error', 'Bitte Benutzername und Passwort eingeben.');
    return;
  }

  const btn = document.getElementById('l-btn');
  btn.disabled = true;
  btn.textContent = '…';

  const res = await fetch(API.auth + '?action=login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user, password: pass })
  }).catch(() => null);

  btn.disabled = false;
  btn.textContent = 'Anmelden';

  if (!res) {
    showError('login-error', 'Server nicht erreichbar.');
    return;
  }

  const data = await res.json().catch(() => ({}));
  if (data.ok) {
    csrfToken = data.csrf;
    await startApp();
  } else {
    showError('login-error', data.error || 'Anmeldung fehlgeschlagen.');
  }
}

function downloadBackup() {
  window.location.href = API.backup;
}

async function doLogout() {
  await fetch(API.auth + '?action=logout', { method: 'POST' }).catch(() => {});
  showScreen('login');
  document.getElementById('l-user').value = '';
  document.getElementById('l-pass').value = '';
}

/* ─────────────────────────────────────────────────────────────────────────
   APP START
   ───────────────────────────────────────────────────────────────────────── */
async function startApp() {
  showScreen('app');
  await loadGallery();
  renderStylesOverview();
  initAnfrageFields();
  await loadOrders(); // fuer das Zaehl-Symbol "neu" am Reiter
  // Link aus der Benachrichtigungs-Mail: /admin/?anfrage=<id>
  const linked = new URLSearchParams(location.search).get('anfrage');
  if (linked) showSection('anfragen', document.getElementById('sbtn-anfragen'), linked);
}

async function loadGallery() {
  const res = await fetch(API.gallery).catch(() => null);
  if (res?.ok) {
    galleryData = await res.json();
  }
}

async function saveGallery() {
  const res = await fetch(API.gallery, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(galleryData)
  }).catch(() => null);

  // Die Fehlermeldung des Servers (z.B. "Inhalt zwischenzeitlich geaendert") auch bei einem Fehlerstatus anzeigen
  const data = await res?.json().catch(() => null);
  if (!data?.ok) throw new Error(data?.error || 'Speichern fehlgeschlagen');
}

/* ─────────────────────────────────────────────────────────────────────────
   STILE-ÜBERSICHT
   ───────────────────────────────────────────────────────────────────────── */
function renderStylesOverview() {
  showView('overview');
  const list = document.getElementById('styles-list');

  if (!galleryData.styles.length) {
    list.innerHTML = '<p style="color:var(--ink-f);padding:1rem 0">Noch keine Stile vorhanden.</p>';
    return;
  }

  list.innerHTML = galleryData.styles.map((style, i) => {
    const count = galleryData.works.filter(w => w.styleId === style.id).length;
    return `<div class="style-card-admin">
      <div class="thumb-wrap" onclick="openStyle('${style.id}')">
        <img src="${escHtml(style.thumbnail)}" alt="${escHtml(style.name)}" loading="lazy" style="object-position:${escAttr(style.thumbnailPosition || '50% 50%')}">
      </div>
      <div class="card-body">
        <div class="card-name">${escHtml(style.name)}</div>
        <div class="card-count">${count} Werk${count !== 1 ? 'e' : ''}</div>
        <div class="card-actions">
          <button class="btn-primary"   onclick="openStyle('${style.id}')">Werke ansehen</button>
          <button class="btn-secondary" onclick="openEditStyle('${style.id}')">Bearbeiten</button>
          <button class="btn-danger"    onclick="deleteStyle('${style.id}')">Löschen</button>
        </div>
        <div class="card-actions card-order">
          <button class="btn-secondary" onclick="moveStyle(${i}, -1)" ${i === 0 ? 'disabled' : ''} title="Serie weiter nach vorn">← Nach vorn</button>
          <button class="btn-secondary" onclick="moveStyle(${i}, 1)" ${i === galleryData.styles.length - 1 ? 'disabled' : ''} title="Serie weiter nach hinten">Nach hinten →</button>
        </div>
      </div>
    </div>`;
  }).join('');
}

function showOverview() {
  currentStyleId = null;
  renderStylesOverview();
}

/* ─────────────────────────────────────────────────────────────────────────
   WERKE EINES STILS
   ───────────────────────────────────────────────────────────────────────── */
function openStyle(styleId) {
  currentStyleId = styleId;
  const style = galleryData.styles.find(s => s.id === styleId);
  document.getElementById('works-style-title').textContent = style.name;
  renderWorksList();
  showView('works');
}

// Robust gegen alte gespeicherte Werke, die noch das fruehere Einzelbild-Feld
// "image" statt "images" haben (z.B. durch eine zwischengespeicherte alte
// Admin-Seite gespeichert).
function workImagesOf(w) {
  return Array.isArray(w.images) ? w.images : (w.image ? [w.image] : []);
}

function renderWorksList() {
  const list  = document.getElementById('works-list');
  const works = galleryData.works.filter(w => w.styleId === currentStyleId);

  if (!works.length) {
    list.innerHTML = '<p style="color:var(--ink-f);padding:1rem 0">Noch keine Werke in diesem Stil.</p>';
    return;
  }

  list.innerHTML = works.map((w, i) => {
    const images = workImagesOf(w);
    return `<div class="work-row">
    <img src="${escHtml(images[0] || '')}" alt="${escHtml(w.title)}" loading="lazy">
    <div class="work-info">
      <div class="work-title">${escHtml(w.title)}${w.sold ? ' <span style="color:var(--red);font-size:0.7rem;text-transform:uppercase;letter-spacing:0.08em">· Verkauft</span>' : ''}${images.length > 1 ? ` <span style="color:var(--ink-f);font-size:0.7rem">(${images.length} Bilder)</span>` : ''}</div>
      <div class="work-meta">${escHtml(w.technique || '')}</div>
    </div>
    <div class="work-actions">
      <button class="btn-secondary" onclick="moveWork('${w.id}', -1)" ${i === 0 ? 'disabled' : ''} title="Weiter nach oben">↑</button>
      <button class="btn-secondary" onclick="moveWork('${w.id}', 1)" ${i === works.length - 1 ? 'disabled' : ''} title="Weiter nach unten">↓</button>
      <button class="btn-secondary" onclick="openEditWork('${w.id}')">Bearbeiten</button>
      <button class="btn-danger"    onclick="deleteWork('${w.id}')">Löschen</button>
    </div>
  </div>`;
  }).join('');
}

// Reihenfolge ändern: Die Website zeigt Serien und Werke in der Reihenfolge der Listen in gallery.json.
async function reorderGallery(key, a, b, rerender) {
  const list = galleryData[key];
  [list[a], list[b]] = [list[b], list[a]];
  try {
    await saveGallery();
  } catch (e) {
    [list[a], list[b]] = [list[b], list[a]]; // zurück
    showToast(e.message);
  }
  rerender();
}

function moveStyle(i, delta) {
  if (i + delta < 0 || i + delta >= galleryData.styles.length) return;
  reorderGallery('styles', i, i + delta, renderStylesOverview);
}

// Die Werke eines Stils liegen in galleryData.works verstreut zwischen den Werken anderer Stile:
// getauscht wird mit dem Nachbarn innerhalb desselben Stils.
function moveWork(workId, delta) {
  const idxs = galleryData.works.map((w, k) => w.styleId === currentStyleId ? k : -1).filter(k => k >= 0);
  const pos = idxs.findIndex(k => galleryData.works[k].id === workId);
  if (pos < 0 || pos + delta < 0 || pos + delta >= idxs.length) return;
  reorderGallery('works', idxs[pos], idxs[pos + delta], renderWorksList);
}

/* ─────────────────────────────────────────────────────────────────────────
   WERK HINZUFÜGEN / BEARBEITEN
   ───────────────────────────────────────────────────────────────────────── */
function openAddWork() {
  editingWorkId = null;
  workImages = [];
  resetWorkForm();
  document.getElementById('modal-work-title').textContent = 'Werk hinzufügen';

  // Stil-Dropdown vorausfüllen
  const sel = document.getElementById('w-style');
  sel.value = currentStyleId || galleryData.styles[0]?.id || '';

  document.getElementById('modal-work').style.display = 'flex';
}

function openEditWork(workId) {
  editingWorkId = workId;
  const work = galleryData.works.find(w => w.id === workId);
  if (!work) return;
  workImages = [...workImagesOf(work)];

  resetWorkForm();
  document.getElementById('modal-work-title').textContent = 'Werk bearbeiten';
  document.getElementById('w-style').value     = work.styleId;
  document.getElementById('w-title').value     = work.title;
  document.getElementById('w-technique').value = work.technique || '';
  document.getElementById('w-price').value     = work.price || '';
  document.getElementById('w-desc').value      = work.description || '';
  document.getElementById('w-sold').checked    = !!work.sold;
  setOwnAnfrage('w', work.anfrage, styleAnfrage(work.styleId) || galleryData.anfrage);

  renderWorkImagesGrid();
  document.getElementById('modal-work').style.display = 'flex';
}

function renderWorkImagesGrid() {
  const grid = document.getElementById('work-images-grid');
  if (!workImages.length) {
    grid.style.display = 'none';
    grid.innerHTML = '';
    return;
  }
  grid.style.display = 'flex';
  grid.innerHTML = workImages.map((url, i) => `
    <div class="work-image-thumb">
      <img src="${escHtml(url)}" alt="">
      <button type="button" class="work-image-remove" onclick="removeWorkImage(${i})" title="Bild entfernen">×</button>
    </div>
  `).join('');
}

function removeWorkImage(index) {
  workImages.splice(index, 1);
  renderWorkImagesGrid();
}

function resetWorkForm() {
  document.getElementById('w-title').value     = '';
  document.getElementById('w-technique').value = '';
  document.getElementById('w-price').value     = '';
  document.getElementById('w-desc').value      = '';
  document.getElementById('w-ai-context').value = '';
  document.getElementById('w-sold').checked    = false;
  setOwnAnfrage('w', null, styleAnfrage(currentStyleId) || galleryData.anfrage);
  document.getElementById('w-ai-status').textContent = '';
  document.getElementById('w-ai-mic').hidden = !SpeechRec;
  document.getElementById('w-ai-status').classList.remove('is-error');

  // Upload zurücksetzen
  document.getElementById('w-file').value             = '';
  document.getElementById('upload-status').style.display = 'none';
  renderWorkImagesGrid();

  // Stil-Dropdown befüllen
  const sel = document.getElementById('w-style');
  sel.innerHTML = galleryData.styles.map(s =>
    `<option value="${s.id}">${escHtml(s.name)}</option>`
  ).join('');

  hideError('modal-error');
}

async function handleFileSelect(input) {
  await uploadWorkFiles(input.files);
  input.value = '';
}

async function uploadWorkFiles(fileList) {
  const files = Array.from(fileList || []).filter(f => f.type.startsWith('image/'));
  if (!files.length) return;

  const status = document.getElementById('upload-status');
  status.style.display = 'block';
  status.style.color = '';

  let uploaded = 0;
  let failed = 0;

  for (const file of files) {
    status.textContent = files.length > 1
      ? `Bild ${uploaded + failed + 1} von ${files.length} wird hochgeladen…`
      : 'Wird hochgeladen…';

    const formData = new FormData();
    formData.append('image', file);

    const res = await fetch(API.upload, { method: 'POST', headers: { 'X-CSRF-Token': csrfToken }, body: formData }).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;

    if (data?.ok) {
      workImages.push(data.url);
      renderWorkImagesGrid();
      uploaded++;
    } else {
      failed++;
    }
  }

  if (failed) {
    status.textContent = `${uploaded} von ${files.length} Bildern hochgeladen, ${failed} fehlgeschlagen.`;
    status.style.color = 'var(--red)';
  } else {
    status.textContent = uploaded > 1 ? `✓ ${uploaded} Bilder hinzugefügt` : '✓ Bild hinzugefügt';
    status.style.color = 'var(--gold)';
  }
}

function initWorkImageDropzone() {
  const area = document.getElementById('upload-area');
  if (!area) return;

  ['dragenter', 'dragover'].forEach(evt => {
    area.addEventListener(evt, (e) => {
      e.preventDefault();
      area.classList.add('is-dragover');
    });
  });

  ['dragleave', 'dragend'].forEach(evt => {
    area.addEventListener(evt, () => area.classList.remove('is-dragover'));
  });

  area.addEventListener('drop', (e) => {
    e.preventDefault();
    area.classList.remove('is-dragover');
    uploadWorkFiles(e.dataTransfer.files);
  });
}

// Diktieren: Spracherkennung des Browsers (Chrome, Edge, Safari); wo es sie nicht gibt, bleibt der Knopf versteckt
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let dictation = null;

function toggleDictation() {
  const btn = document.getElementById('w-ai-mic'), box = document.getElementById('w-ai-context'), status = document.getElementById('w-ai-status');
  if (dictation) { dictation.stop(); return; }
  status.classList.remove('is-error');
  const rec = dictation = new SpeechRec();
  rec.lang = 'de-DE';
  rec.continuous = true;
  rec.interimResults = true;
  const before = box.value.trim() ? box.value.trim() + ' ' : '';
  rec.onresult = e => { box.value = before + [...e.results].map(r => r[0].transcript).join(' ').trim(); };
  rec.onerror = e => {
    status.classList.add('is-error');
    status.textContent = e.error === 'not-allowed' || e.error === 'service-not-allowed'
      ? 'Das Mikrofon ist nicht freigegeben. Bitte im Browser erlauben (Schloss-Symbol neben der Adresse).'
      : e.error === 'no-speech' ? 'Es wurde nichts gehört. Bitte noch einmal versuchen.' : 'Diktieren hat nicht geklappt (' + e.error + ').';
  };
  rec.onend = () => {
    dictation = null;
    btn.classList.remove('is-rec');
    btn.textContent = '🎤 Diktieren';
  };
  rec.start();
  btn.classList.add('is-rec');
  btn.textContent = '■ Aufnahme beenden';
  status.textContent = 'Ich höre zu … einfach erzählen.';
}

async function generateDescription() {
  const btn    = document.getElementById('w-ai-suggest');
  const status = document.getElementById('w-ai-status');
  status.classList.remove('is-error');
  dictation?.stop();

  if (!workImages.length) {
    status.textContent = 'Bitte zuerst ein Bild hochladen.';
    status.classList.add('is-error');
    return;
  }
  if (document.getElementById('w-desc').value.trim() && !confirm('Die vorhandene Beschreibung wird durch den Vorschlag ersetzt. Fortfahren?')) return;

  const title     = document.getElementById('w-title').value.trim();
  const technique = document.getElementById('w-technique').value.trim();
  const context   = document.getElementById('w-ai-context').value.trim();

  btn.disabled = true;
  status.textContent = 'Text wird geschrieben … das dauert einen Moment.';

  try {
    const res = await fetch(API.describe, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ imageUrl: workImages[0], title, technique, context }),
    }).catch(() => null);

    if (!res) throw new Error('Server nicht erreichbar.');
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || 'Unbekannter Fehler.');

    document.getElementById('w-desc').value = data.description;
    status.textContent = 'Vorschlag eingefügt. Bitte lesen und bei Bedarf anpassen. Mit einem neuen Klick schreibt die KI einen anderen Text.';
  } catch (e) {
    status.textContent = e.message;
    status.classList.add('is-error');
  } finally {
    btn.disabled = false;
  }
}

async function saveWork() {
  hideError('modal-error');

  const styleId   = document.getElementById('w-style').value;
  const title     = document.getElementById('w-title').value.trim();
  const technique = document.getElementById('w-technique').value.trim();
  const price     = document.getElementById('w-price').value.trim();
  const desc      = document.getElementById('w-desc').value.trim();
  const sold      = document.getElementById('w-sold').checked;
  const anfrage   = readOwnAnfrage('w');

  if (!title) { showError('modal-error', 'Bitte einen Titel eingeben.'); return; }

  if (!workImages.length) { showError('modal-error', 'Bitte mindestens ein Bild hochladen.'); return; }
  if (anfrage && anfrageProblem(anfrage)) { showError('modal-error', anfrageProblem(anfrage)); return; }

  const btn = document.getElementById('save-work-btn');
  btn.disabled = true;

  if (editingWorkId) {
    // Werk aktualisieren
    const idx = galleryData.works.findIndex(w => w.id === editingWorkId);
    if (idx !== -1) {
      galleryData.works[idx] = { ...galleryData.works[idx], styleId, title, technique, price, description: desc, images: [...workImages], sold };
      if (anfrage) galleryData.works[idx].anfrage = anfrage; else delete galleryData.works[idx].anfrage;
    }
  } else {
    // Neues Werk anlegen
    const newWork = {
      id: 'w' + Date.now(),
      styleId, title, technique, price, description: desc, images: [...workImages], sold
    };
    if (anfrage) newWork.anfrage = anfrage;
    galleryData.works.push(newWork);
  }

  try {
    await saveGallery();
    closeModal('modal-work');
    showToast(editingWorkId ? 'Werk aktualisiert' : 'Werk hinzugefügt');
    if (currentStyleId) renderWorksList();
  } catch (e) {
    showError('modal-error', e.message);
  }

  btn.disabled = false;
}

function closeWorkModal(e) {
  if (e.target === document.getElementById('modal-work')) closeModal('modal-work');
}

/* ─────────────────────────────────────────────────────────────────────────
   WERK LÖSCHEN
   ───────────────────────────────────────────────────────────────────────── */
async function deleteWork(workId) {
  const work = galleryData.works.find(w => w.id === workId);
  if (!work) return;
  if (!confirm(`Werk „${work.title}" wirklich löschen?`)) return;

  galleryData.works = galleryData.works.filter(w => w.id !== workId);

  try {
    await saveGallery();
    showToast('Werk gelöscht');
    renderWorksList();
  } catch (e) {
    alert('Fehler beim Löschen: ' + e.message);
    await loadGallery(); // State wiederherstellen
    renderWorksList();
  }
}

/* ─────────────────────────────────────────────────────────────────────────
   STIL HINZUFÜGEN / BEARBEITEN
   ───────────────────────────────────────────────────────────────────────── */
function openAddStyle() {
  editingStyleId = null;
  pendingStyleImageUrl = null;
  resetStyleForm();
  document.getElementById('modal-style-title').textContent = 'Neuer Stil';
  document.getElementById('modal-style').style.display = 'flex';
}

function openEditStyle(styleId) {
  editingStyleId = styleId;
  pendingStyleImageUrl = null;
  const style = galleryData.styles.find(s => s.id === styleId);
  if (!style) return;

  resetStyleForm();
  document.getElementById('modal-style-title').textContent = 'Stil bearbeiten';
  document.getElementById('s-name').value = style.name;
  document.getElementById('s-desc').value = style.description || '';
  setOwnAnfrage('s', style.anfrage, galleryData.anfrage);

  const wrap  = document.getElementById('style-current-wrap');
  const thumb = document.getElementById('style-current-thumb');
  wrap.style.display = 'block';
  thumb.src = style.thumbnail;

  pendingStyleThumbnailPosition = style.thumbnailPosition || '50% 50%';
  document.getElementById('s-thumb-position').value = pendingStyleThumbnailPosition;
  const showMarker = () => placeFocusMarker(document.getElementById('style-current-marker'), pendingStyleThumbnailPosition);
  thumb.onload = showMarker;
  if (thumb.complete) showMarker();

  document.getElementById('modal-style').style.display = 'flex';
}

function resetStyleForm() {
  document.getElementById('s-name').value = '';
  document.getElementById('s-desc').value = '';
  setOwnAnfrage('s', null, galleryData.anfrage);
  document.getElementById('s-file').value = '';
  document.getElementById('style-preview-wrap').style.display = 'none';
  document.getElementById('style-upload-placeholder').style.display = 'flex';
  document.getElementById('style-current-wrap').style.display = 'none';
  pendingStyleThumbnailPosition = null;
  document.getElementById('s-thumb-position').value = '';
  document.getElementById('style-preview-marker').style.display = 'none';
  document.getElementById('style-current-marker').style.display = 'none';
  hideError('modal-style-error');
}

async function handleStyleFileSelect(input) {
  const file = input.files[0];
  if (!file) return;

  const preview     = document.getElementById('style-upload-preview');
  const previewWrap = document.getElementById('style-preview-wrap');
  const placeholder = document.getElementById('style-upload-placeholder');
  preview.src = URL.createObjectURL(file);
  previewWrap.style.display = 'inline-block';
  placeholder.style.display = 'none';

  setStyleThumbnailPosition('50% 50%');
  preview.onload = () => placeFocusMarker(document.getElementById('style-preview-marker'), pendingStyleThumbnailPosition);

  const formData = new FormData();
  formData.append('image', file);

  const res = await fetch(API.upload, { method: 'POST', headers: { 'X-CSRF-Token': csrfToken }, body: formData }).catch(() => null);
  if (res?.ok) {
    const data = await res.json();
    if (data.ok) pendingStyleImageUrl = data.url;
  }
}

/* ── Fokuspunkt-Picker (Bildausschnitt Stil-Vorschaubild) ── */
// Den quadratischen Rahmen mit Maus oder Finger verschieben. Der Rahmen kann nur entlang der laengeren
// Bildseite wandern (quer dazu ist das Bild schon voll sichtbar). onChange bekommt die CSS-object-position.
function makeFrameDraggable(markerId, onChange) {
  const marker = document.getElementById(markerId);
  if (!marker) return;
  let drag = null;

  marker.addEventListener('pointerdown', (e) => {
    const img = marker.parentElement.querySelector('img');
    if (!img || e.button > 0) return;
    e.preventDefault();
    marker.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, left: parseFloat(marker.style.left) || 0, top: parseFloat(marker.style.top) || 0, img };
    marker.classList.add('is-dragging');
  });

  marker.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const w = drag.img.clientWidth, h = drag.img.clientHeight, side = Math.min(w, h);
    const clamp = (v, max) => Math.min(max, Math.max(0, v));
    if (w > h) onChange((w > side ? clamp(drag.left + e.clientX - drag.x, w - side) / (w - side) * 100 : 50).toFixed(1) + '% 50%');
    else if (h > w) onChange('50% ' + (clamp(drag.top + e.clientY - drag.y, h - side) / (h - side) * 100).toFixed(1) + '%');
  });

  const stop = () => { drag = null; marker.classList.remove('is-dragging'); };
  marker.addEventListener('pointerup', stop);
  marker.addEventListener('pointercancel', stop);

  // Tastatur: Pfeiltasten schieben den Rahmen in 5%-Schritten (Rahmen fokussierbar)
  marker.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -5, ArrowUp: -5, ArrowRight: 5, ArrowDown: 5 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const img = marker.parentElement.querySelector('img');
    const [x, y] = (marker.dataset.pos || '50% 50%').split(' ').map(parseFloat);
    const next = (v) => Math.min(100, Math.max(0, v + step)).toFixed(1) + '%';
    if (img.clientWidth > img.clientHeight) onChange(next(x) + ' 50%');
    else if (img.clientHeight > img.clientWidth) onChange('50% ' + next(y));
  });
}
// Zeichnet den quadratischen Ausschnitt (so wie er auf der Website sichtbar ist) als Rahmen ins Bild.
function placeFocusMarker(markerEl, positionStr) {
  if (!markerEl) return;
  const img = markerEl.parentElement.querySelector('img');
  const dw = img?.clientWidth, dh = img?.clientHeight;
  const parts = (positionStr || '').split(' ').map(v => parseFloat(v));
  if (!dw || !dh || parts.length !== 2 || parts.some(isNaN)) { markerEl.style.display = 'none'; return; }
  const side = Math.min(dw, dh);
  markerEl.style.width  = side + 'px';
  markerEl.style.height = side + 'px';
  markerEl.style.left   = (dw > dh ? (dw - side) * parts[0] / 100 : 0) + 'px';
  markerEl.style.top    = (dh > dw ? (dh - side) * parts[1] / 100 : 0) + 'px';
  markerEl.dataset.pos = positionStr;
  markerEl.tabIndex = 0;
  markerEl.style.display = 'block';
}

function setStyleThumbnailPosition(positionStr) {
  pendingStyleThumbnailPosition = positionStr;
  document.getElementById('s-thumb-position').value = positionStr;
  placeFocusMarker(document.getElementById('style-preview-marker'), positionStr);
  placeFocusMarker(document.getElementById('style-current-marker'), positionStr);
}

function initStyleFocusPicker() {
  ['style-preview-marker', 'style-current-marker'].forEach(id => makeFrameDraggable(id, setStyleThumbnailPosition));
}

async function saveStyle() {
  hideError('modal-style-error');

  const name = document.getElementById('s-name').value.trim();
  const desc = document.getElementById('s-desc').value.trim();
  const anfrage = readOwnAnfrage('s');

  if (!name) { showError('modal-style-error', 'Bitte einen Namen eingeben.'); return; }
  if (anfrage && anfrageProblem(anfrage)) { showError('modal-style-error', anfrageProblem(anfrage)); return; }

  const existingStyle = editingStyleId ? galleryData.styles.find(s => s.id === editingStyleId) : null;
  const thumbnail = pendingStyleImageUrl || existingStyle?.thumbnail || null;
  const thumbnailPosition = document.getElementById('s-thumb-position').value || '50% 50%';

  if (!thumbnail) { showError('modal-style-error', 'Bitte ein Vorschaubild hochladen.'); return; }

  if (editingStyleId) {
    const idx = galleryData.styles.findIndex(s => s.id === editingStyleId);
    if (idx !== -1) {
      galleryData.styles[idx] = { ...galleryData.styles[idx], name, description: desc, thumbnail, thumbnailPosition };
      if (anfrage) galleryData.styles[idx].anfrage = anfrage; else delete galleryData.styles[idx].anfrage;
    }
  } else {
    const newId = name.toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 20) + '_' + Date.now();
    const style = { id: newId, name, description: desc, thumbnail, thumbnailPosition };
    if (anfrage) style.anfrage = anfrage;
    galleryData.styles.push(style);
  }

  try {
    await saveGallery();
    closeModal('modal-style');
    showToast(editingStyleId ? 'Stil aktualisiert' : 'Stil hinzugefügt');
    renderStylesOverview();
  } catch (e) {
    showError('modal-style-error', e.message);
  }
}

function closeStyleModal(e) {
  if (e.target === document.getElementById('modal-style')) closeModal('modal-style');
}

/* ─────────────────────────────────────────────────────────────────────────
   STIL LÖSCHEN
   ───────────────────────────────────────────────────────────────────────── */
async function deleteStyle(styleId) {
  const style  = galleryData.styles.find(s => s.id === styleId);
  const wCount = galleryData.works.filter(w => w.styleId === styleId).length;

  if (!confirm(`Stil „${style?.name}" und alle ${wCount} zugehörigen Werke wirklich löschen?`)) return;

  galleryData.styles = galleryData.styles.filter(s => s.id !== styleId);
  galleryData.works  = galleryData.works.filter(w => w.styleId !== styleId);

  try {
    await saveGallery();
    showToast('Stil gelöscht');
    renderStylesOverview();
  } catch (e) {
    alert('Fehler beim Löschen: ' + e.message);
    await loadGallery();
    renderStylesOverview();
  }
}

/* ─────────────────────────────────────────────────────────────────────────
   HILFSFUNKTIONEN
   ───────────────────────────────────────────────────────────────────────── */
function showScreen(name) {
  document.getElementById('screen-login').style.display = name === 'login' ? 'flex' : 'none';
  document.getElementById('screen-app').style.display   = name === 'app'   ? 'block' : 'none';
}

function showView(name) {
  document.getElementById('view-overview').style.display = name === 'overview' ? 'block' : 'none';
  document.getElementById('view-works').style.display    = name === 'works'    ? 'block' : 'none';
}

function closeModal(id) {
  if (id === 'modal-work') dictation?.stop();
  document.getElementById(id).style.display = 'none';
}

function showError(id, msg) {
  const el = document.getElementById(id);
  el.textContent = msg;
  el.style.display = 'block';
}

function hideError(id) {
  const el = document.getElementById(id);
  el.textContent = '';
  el.style.display = 'none';
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(t._timeout);
  t._timeout = setTimeout(() => { t.style.display = 'none'; }, 3000);
}

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ═══════════════════════════════════════════════════════════════════════
   KURSANGEBOTE — Admin
   ═══════════════════════════════════════════════════════════════════════ */

let coursesData = null;
const MONAT_NAMEN_ADMIN = ['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
const TAG_NAMEN_ADMIN   = ['Mo','Di','Mi','Do','Fr','Sa','So'];

/* ── Section-Switcher ── */
function showSection(name, btn, focusId) {
  document.getElementById('section-galerie').style.display       = name === 'galerie'       ? 'block' : 'none';
  document.getElementById('section-anfragen').style.display      = name === 'anfragen'      ? 'block' : 'none';
  document.getElementById('section-startseite').style.display    = name === 'startseite'    ? 'block' : 'none';
  document.getElementById('section-kurse').style.display         = name === 'kurse'         ? 'block' : 'none';
  document.getElementById('section-ueber').style.display         = name === 'ueber'         ? 'block' : 'none';
  document.getElementById('section-impressum').style.display     = name === 'impressum'     ? 'block' : 'none';
  document.getElementById('section-einstellungen').style.display = name === 'einstellungen' ? 'block' : 'none';
  document.querySelectorAll('.section-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  btn.scrollIntoView({ block: 'nearest', inline: 'center' }); // Handy: Reiterleiste scrollt zum aktiven Reiter
  if (name === 'startseite') loadHome();
  if (name === 'anfragen') { loadOrders(focusId); fillAnfrageStandard(); }
  if ((name === 'ueber' || name === 'impressum') && !pagesData) loadPages();
  if (name === 'kurse' && !coursesData) loadCourses();
  if (name === 'einstellungen' && !settingsData) loadSettings();
}

/* ═══════════════════════════════════════════════════════════════════════
   EINSTELLUNGEN — Admin
   ═══════════════════════════════════════════════════════════════════════ */
let settingsData = null;

async function loadSettings() {
  const res = await fetch('/api/settings.php').catch(() => null);
  if (res?.ok) {
    settingsData = await res.json();
    document.getElementById('set-ai-style-notes').value = settingsData.aiStyleNotes || '';
    document.getElementById('set-instagram').value = settingsData.instagram || '';
    document.getElementById('set-gruppe13').value  = settingsData.gruppe13 || '';
  }
}

async function saveSettings() {
  hideError('settings-error');
  settingsData = settingsData || {};
  settingsData.aiStyleNotes = document.getElementById('set-ai-style-notes').value.trim();
  settingsData.instagram = document.getElementById('set-instagram').value.trim();
  settingsData.gruppe13  = document.getElementById('set-gruppe13').value.trim();
  for (const key of ['instagram', 'gruppe13']) {
    if (settingsData[key] && !/^https:\/\/\S+$/i.test(settingsData[key])) { showError('settings-error', 'Die Links müssen mit https:// beginnen.'); return; }
  }

  try {
    const res = await fetch('/api/settings.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(settingsData)
    });
    const data = await res.json();
    if (data.ok) showToast('Einstellungen gespeichert');
    else showError('settings-error', data.error || 'Speichern fehlgeschlagen');
  } catch (e) {
    showError('settings-error', 'Verbindungsfehler');
  }
}

/* ── Kurs-Tabs ── */
function switchCourseTab(id, btn) {
  document.querySelectorAll('.kurs-admin-panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.kurs-admin-tab').forEach(b => b.classList.remove('active'));
  document.getElementById('cadmin-' + id).classList.add('active');
  btn.classList.add('active');
}

/* ── Laden ── */
async function loadCourses() {
  const res = await fetch('/api/courses.php').catch(() => null);
  if (res?.ok) {
    coursesData = await res.json();
    fillCourseForms();
  }
}

/* ── Formulare befüllen ── */
function fillCourseForms() {
  const k = coursesData.kurse;
  const g = coursesData.geburtstag;
  const a = coursesData.atelier;

  renderAllFotos();

  // Kurse
  setVal('k-eyebrow', k.eyebrow);
  setVal('k-title',   k.title);
  setVal('k-desc',    k.description);
  setVal('k-hint',    k.hinweis);
  ensureAngebot(k);
  renderAngebotAdmin();
  ensureSlideshow(k);
  renderSlideshowAdmin();
  ensureKalender(k);
  renderKursBoxen();
  renderKalSummary();
  renderPreisListAdmin('preise-list', k.preise);
  renderEinzelnList(k.einzelstunden);

  // Geburtstag
  setVal('g-eyebrow', g.eyebrow);
  setVal('g-title',   g.title);
  setVal('g-desc',    g.description);
  setVal('g-text1',   g.text1);
  setVal('g-text2',   g.text2);
  setVal('g-text3',   g.text3);
  renderPreisListAdmin('geb-preise-list', g.preise);

  // Atelier
  setVal('a-eyebrow', a.eyebrow);
  setVal('a-title',   a.title);
  setVal('a-desc',    a.description);
  setVal('a-text1',   a.text1);
  setVal('a-text2',   a.text2);
}

function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val ?? '';
}

/* ── Fotos der Kursseiten ──
   Feste Plaetze wie auf der Seite (Reihenfolge = coursesData.<reiter>.fotos); Annette tauscht das Foto
   oder waehlt Zoom/Ausschnitt. Beschriftung und Seitenverhaeltnis je Platz stehen hier. */
const FOTO_META = {
  kurse:      [['Oben links', '4/3'], ['Oben rechts', '4/3']],
  geburtstag: [['Oben links', '4/3'], ['Oben rechts', '4/3'], ['Reihe unten 1', '4/3'], ['Reihe unten 2', '4/3'], ['Reihe unten 3', '4/3']],
  atelier:    [['Breites Bild oben', '16/7'], ['Reihe 1', '4/3'], ['Reihe 2', '4/3'], ['Reihe 3', '4/3'], ['Unten links', '4/3'], ['Unten rechts', '4/3']],
};
const FOTO_GROUPS = [ // [Container, Reiter, von, bis]
  ['fotos-kurse', 'kurse', 0, 2], ['fotos-geb-1', 'geburtstag', 0, 2], ['fotos-geb-2', 'geburtstag', 2, 5],
  ['fotos-atel-1', 'atelier', 0, 4], ['fotos-atel-2', 'atelier', 4, 6],
];
// Urspruengliche Fotos, falls die Daten (aelterer Stand) noch keine Plaetze enthalten
const FOTO_DEFAULTS = {
  kurse:      [['kurs_erwachsene.jpg', 'Malkurs im Atelier'], ['kurs_kinder_1.jpg', 'Kinder im Kurs']],
  geburtstag: [['kurs_kinder_2.jpg', 'Kinder'], ['kurs_maske.jpg', 'Gipsmaske'], ['kurs_jungen.jpg', 'Jungen'], ['kurs_kinder_3.jpg', 'Kurs'], ['kurs_stein.jpg', 'Stein']],
  atelier:    [['atelier_neu_2.jpg', 'Atelier'], ['atelier_1.jpg', 'Werkstatt'], ['atelier_neu_1.jpg', 'Raum'], ['atelier_2.jpg', 'Eingang'], ['atelier_neu_3.jpg', 'Gang'], ['kurs_zeichnen.jpg', 'Kurs']],
};

function ensureFotos(panel) {
  const d = coursesData[panel];
  if (!Array.isArray(d.fotos)) d.fotos = [];
  FOTO_DEFAULTS[panel].forEach(([file, alt], i) => {
    if (!d.fotos[i]?.src) d.fotos[i] = { src: '/uploads/' + file, alt, pos: panel === 'atelier' && i === 0 ? '50% 40%' : '50% 50%', zoom: 1 };
  });
}

function renderFotoGroup([elId, panel, from, to]) {
  ensureFotos(panel);
  document.getElementById(elId).innerHTML = coursesData[panel].fotos.slice(from, to).map((c, k) => {
    const i = from + k, [label, aspect] = FOTO_META[panel][i];
    return `<div class="img-item">
      ${cropThumb(c, aspect)}
      <small class="foto-label">${escHtml(label)}</small>
      <div class="img-actions">
        <label class="btn-secondary" style="cursor:pointer">Foto ersetzen<input type="file" accept="image/*" style="display:none" onchange="replaceFoto('${panel}', ${i}, this)"></label>
        <button type="button" class="btn-secondary" onclick="editFotoCrop('${panel}', ${i})" title="Zoom und Ausschnitt">Ausschnitt</button>
      </div>
    </div>`;
  }).join('');
}

function renderAllFotos() { FOTO_GROUPS.forEach(renderFotoGroup); }

async function replaceFoto(panel, i, input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try {
    const c = coursesData[panel].fotos[i];
    coursesData[panel].fotos[i] = { src: await uploadImage(file), alt: c.alt || '', pos: '50% 50%', zoom: 1 };
    renderAllFotos();
    showToast('Foto ausgetauscht – unten auf „Änderungen speichern“ klicken');
  } catch (e) { showToast(e.message); }
}

function editFotoCrop(panel, i) {
  const c = coursesData[panel].fotos[i];
  openCropEditor({
    src: c.src, aspect: FOTO_META[panel][i][1], pos: c.pos, zoom: c.zoom, title: 'Ausschnitt für das Foto',
    onApply: v => { coursesData[panel].fotos[i] = { ...c, ...v }; renderAllFotos(); },
  });
}

/* ── Kurs-Boxen (Aufbau wie auf der Kursseite) ── */
// Pro Kursart: Wochentag, Zeit und Details (die Box auf der Kursseite) plus Laufzeit.
// Der Wochentag steuert zugleich den Kalender (assets/js/calendar.js).
const WOCHENTAGE = [[1, 'Montags'], [2, 'Dienstags'], [3, 'Mittwochs'], [4, 'Donnerstags'], [5, 'Freitags'], [6, 'Samstags'], [0, 'Sonntags']];
const KAL_KURSE  = [
  { id: 'erwachsene', label: 'Erwachsenenkurs', weekday: 1, zeit: '', detail: '', from: '', to: '' },
  { id: 'kinder',     label: 'Kinderkurs',      weekday: 4, zeit: '', detail: '', from: '', to: '' },
];

function ensureKalender(k) {
  const kal = k.kalender || {};
  const alt = k.zeiten || []; // frühere Datenform: Zeiten getrennt vom Kalender
  k.kalender = {
    kurse: KAL_KURSE.map(d => {
      const old = (kal.kurse || []).find(x => x.id === d.id) || {};
      const z   = alt.find(z => (z.detail || '').startsWith(d.id === 'kinder' ? 'Kinder' : 'Erwachsene')) || {};
      return { ...d, zeit: z.zeit || '', detail: z.detail || '', ...old };
    }),
    ausfaelle: kal.ausfaelle || [],
    specials: kal.specials || [],
  };
  delete k.termine;
  delete k.zeiten;
}

function updateKal(list, i, key, val) {
  coursesData.kurse.kalender[list][i][key] = val;
  if (tapMonth) renderKalTap(); // der antippbare Kalender im Pop-up zeigt immer den aktuellen Stand
}

function renderKursBoxen() {
  document.getElementById('kurs-boxen').innerHTML = coursesData.kurse.kalender.kurse.map((k, i) => `
    <div class="mirror-box">
      <div class="mirror-box-kopf"><i class="kal-dot kal-dot--${k.id}"></i>${escHtml(k.label)} <small>(Farbe im Kalender)</small></div>
      <select class="mirror-day" onchange="updateKal('kurse',${i},'weekday',+this.value)">
        ${WOCHENTAGE.map(([v, n]) => `<option value="${v}"${v === +k.weekday ? ' selected' : ''}>${n}</option>`).join('')}
      </select>
      <input class="mirror-time" type="text" value="${escAttr(k.zeit)}" placeholder="Uhrzeit, z.B. 18:00 – 19:30 Uhr" oninput="updateKal('kurse',${i},'zeit',this.value)">
      <textarea class="mirror-detail" rows="2" placeholder="Details" oninput="updateKal('kurse',${i},'detail',this.value)">${escHtml(k.detail)}</textarea>
    </div>`).join('');
}

function renderKalSummary() {
  const kal = coursesData.kurse.kalender;
  const n = (c, one, many) => `${c} ${c === 1 ? one : many}`;
  document.getElementById('kal-summary').textContent =
    `${n(kal.ausfaelle.length, 'Ausfall', 'Ausfälle')} · ${n(kal.specials.length, 'besonderer Termin', 'besondere Termine')}`;
}

/* ── Kalender-Pop-up: Laufzeit, Ausfälle, Besondere Termine ── */
let kalSnapshot = null;

function openKalenderModal() {
  kalSnapshot = JSON.stringify(coursesData.kurse.kalender); // für „Abbrechen“
  const now = new Date();
  tapMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  tapDay = '';
  hideError('modal-kal-error');
  renderKalenderModal();
  document.getElementById('modal-kal').style.display = 'flex';
}

function cancelKalenderModal() {
  if (kalSnapshot) coursesData.kurse.kalender = JSON.parse(kalSnapshot);
  kalSnapshot = null;
  renderKursBoxen();
  renderKalSummary();
  closeModal('modal-kal');
}

async function saveKalenderModal() {
  hideError('modal-kal-error');
  if (await saveCourses('modal-kal-error')) {
    kalSnapshot = null;
    closeModal('modal-kal');
  }
}

function renderKalenderModal() {
  const kal = coursesData.kurse.kalender;

  document.getElementById('kal-laufzeit').innerHTML = kal.kurse.map((k, i) => `
    <div class="ca-list-item">
      <div class="ca-fields">
        <strong class="kal-kursname"><i class="kal-dot kal-dot--${k.id}"></i>${escHtml(k.label)}</strong>
        <label class="mini-field">Läuft ab (leer = schon laufend)
          <input type="date" value="${escAttr(k.from)}" onchange="updateKal('kurse',${i},'from',this.value)"></label>
        <label class="mini-field">Läuft bis (leer = unbefristet)
          <input type="date" value="${escAttr(k.to)}" onchange="updateKal('kurse',${i},'to',this.value)"></label>
      </div>
    </div>`).join('');

  document.getElementById('kal-ausfaelle').innerHTML = kal.ausfaelle.length ? kal.ausfaelle.map((a, i) => `
    <div class="ca-list-item">
      <div class="ca-fields">
        <label class="mini-field">Datum (oder von)
          <input type="date" value="${escAttr(a.from)}" onchange="updateKal('ausfaelle',${i},'from',this.value)"></label>
        <label class="mini-field">bis (optional, für Zeiträume)
          <input type="date" value="${escAttr(a.to)}" onchange="updateKal('ausfaelle',${i},'to',this.value)"></label>
        <label class="mini-field">Welcher Kurs?
          <select onchange="updateKal('ausfaelle',${i},'kurse',this.value)">
            <option value="beide"${a.kurse === 'beide' ? ' selected' : ''}>Beide Kurse</option>
            <option value="kinder"${a.kurse === 'kinder' ? ' selected' : ''}>Nur Kinderkurs</option>
            <option value="erwachsene"${a.kurse === 'erwachsene' ? ' selected' : ''}>Nur Erwachsenenkurs</option>
          </select></label>
      </div>
      <button class="remove-btn" onclick="removeKal('ausfaelle',${i})">×</button>
    </div>`).join('') : '<p class="section-hint" style="margin:0 0 .6rem">Keine Ausfälle eingetragen.</p>';

  document.getElementById('kal-specials').innerHTML = kal.specials.length ? kal.specials.map((s, i) => `
    <div class="ca-list-item">
      <div class="ca-fields">
        <label class="mini-field">Datum
          <input type="date" value="${escAttr(s.date)}" onchange="updateKal('specials',${i},'date',this.value)"></label>
        <label class="mini-field">Farbe im Kalender
          <select onchange="updateKal('specials',${i},'color',this.value)">
            <option value="kinder"${s.color === 'kinder' ? ' selected' : ''}>Wie Kinderkurs</option>
            <option value="erwachsene"${s.color === 'erwachsene' ? ' selected' : ''}>Wie Erwachsenenkurs</option>
            <option value="special"${!s.color || s.color === 'special' ? ' selected' : ''}>Eigene Farbe (Bernstein)</option>
          </select></label>
        <label class="mini-field" style="flex-basis:100%">Titel
          <input type="text" value="${escAttr(s.title)}" placeholder="z.B. Weihnachtsmalen" oninput="updateKal('specials',${i},'title',this.value)"></label>
        <label class="mini-field" style="flex-basis:100%">Uhrzeit / Hinweis (optional)
          <input type="text" value="${escAttr(s.time)}" placeholder="z.B. 14:00 – 17:00 Uhr" oninput="updateKal('specials',${i},'time',this.value)"></label>
      </div>
      <button class="remove-btn" onclick="removeKal('specials',${i})">×</button>
    </div>`).join('') : '<p class="section-hint" style="margin:0 0 .6rem">Keine besonderen Termine eingetragen.</p>';
  renderKalTap();
}

/* ── Kalender antippen: Tag wählen, Ausfall oder besonderen Termin eintragen ── */
let tapMonth = null; // erster Tag des gezeigten Monats
let tapDay   = '';   // angetippter Tag (YYYY-MM-DD)
const TAP_MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

function renderKalTap() {
  const K = window.Kalender, kal = coursesData.kurse.kalender;
  const y = tapMonth.getFullYear(), m = tapMonth.getMonth();
  const today = K.isoOf(new Date());
  let cells = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => `<div class="tap-head">${d}</div>`).join('')
    + '<div></div>'.repeat((new Date(y, m, 1).getDay() + 6) % 7);
  for (let d = 1, last = new Date(y, m + 1, 0).getDate(); d <= last; d++) {
    const info = K.dayInfo(new Date(y, m, d), kal);
    const cls = ['tap-day'];
    if (info.specials.length) cls.push('tap-c-' + (info.specials[0].color || 'special'));
    else if (info.courses.length === 2) cls.push('tap-c-both');
    else if (info.courses.length === 1) cls.push('tap-c-' + info.courses[0]);
    else if (info.cancelled.length) cls.push(info.cancelled.some(c => c.reason === 'Entfällt') ? 'tap-off' : 'tap-holiday');
    if (info.key === today) cls.push('tap-today');
    if (info.key === tapDay) cls.push('tap-sel');
    cells += `<button type="button" class="${cls.join(' ')}" onclick="tapSelect('${info.key}')">${d}</button>`;
  }
  document.getElementById('kal-tap').innerHTML = `
    <div class="tap-nav">
      <button type="button" onclick="tapNav(-1)" aria-label="Voriger Monat">‹</button>
      <strong>${TAP_MONATE[m]} ${y}</strong>
      <button type="button" onclick="tapNav(1)" aria-label="Nächster Monat">›</button>
    </div>
    <div class="tap-grid">${cells}</div>
    <div class="tap-legend">${kal.kurse.map(k => `<span><i class="kal-dot kal-dot--${k.id}"></i>${escHtml(k.label)}</span>`).join('')}
      <span><i class="kal-dot kal-dot--special"></i>Besonderer Termin</span><span><i class="kal-dot kal-dot--off"></i>Kurs fällt aus</span><span><i class="kal-dot kal-dot--holiday"></i>Feiertag</span></div>
    <div class="tap-panel">${tapPanel()}</div>`;
}

function tapPanel() {
  if (!tapDay) return '<p class="section-hint" style="margin:0">Noch kein Tag gewählt.</p>';
  const K = window.Kalender, kal = coursesData.kurse.kalender;
  const [y, m, d] = tapDay.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const info = K.dayInfo(date, kal);
  const row = (text, button) => `<div class="tap-row"><span>${text}</span>${button}</div>`;
  const courses = kal.kurse.map(k => {
    const dot = `<i class="kal-dot kal-dot--${k.id}"></i>`;
    const off = info.cancelled.find(c => c.id === k.id);
    if (info.courses.includes(k.id)) return row(`${dot}${escHtml(k.label)} findet statt`, `<button class="btn-secondary" onclick="tapCancel('${k.id}')">Fällt aus</button>`);
    if (!off) return '';
    return off.reason === 'Entfällt'
      ? row(`${dot}${escHtml(k.label)} <strong>fällt aus</strong>`, `<button class="btn-secondary" onclick="tapReopen('${k.id}')">Findet doch statt</button>`)
      : row(`${dot}${escHtml(k.label)} entfällt (${escHtml(off.reason)})`, '');
  }).join('');
  const specials = kal.specials.map((s, i) => s.date === tapDay
    ? row(`<i class="kal-dot kal-dot--special"></i><strong>${escHtml(s.title)}</strong>${s.time ? ' · ' + escHtml(s.time) : ''}`, `<button class="btn-danger" onclick="tapRemoveSpecial(${i})">Löschen</button>`)
    : '').join('');
  return `<h5>${escHtml(date.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</h5>
    ${courses || '<p class="section-hint" style="margin:0 0 .4rem">An diesem Tag ist kein Kurs.</p>'}${specials}
    <div class="tap-form">
      <strong>Besonderen Termin an diesem Tag eintragen</strong>
      <input type="text" id="tap-title" placeholder="Titel, z. B. Weihnachtsmalen">
      <input type="text" id="tap-time" placeholder="Uhrzeit oder Hinweis, z. B. 14:00 – 17:00 Uhr (optional)">
      <select id="tap-color">
        <option value="special">Eigene Farbe (Bernstein)</option>
        <option value="kinder">Wie Kinderkurs</option>
        <option value="erwachsene">Wie Erwachsenenkurs</option>
      </select>
      <button class="btn-primary" onclick="tapAddSpecial()">Termin eintragen</button>
      <div id="tap-error" class="error-msg" style="display:none"></div>
    </div>`;
}

function tapNav(delta) {
  tapMonth = new Date(tapMonth.getFullYear(), tapMonth.getMonth() + delta, 1);
  renderKalTap();
}

function tapSelect(key) {
  tapDay = key;
  renderKalTap();
}

function tapCancel(courseId) {
  coursesData.kurse.kalender.ausfaelle.push({ from: tapDay, to: '', kurse: courseId });
  renderKalenderModal();
}

function tapReopen(courseId) {
  const kal = coursesData.kurse.kalender;
  kal.ausfaelle = window.Kalender.reopenDay(kal.ausfaelle, tapDay, courseId, kal.kurse.map(k => k.id));
  renderKalenderModal();
}

function tapAddSpecial() {
  const title = document.getElementById('tap-title').value.trim();
  if (!title) { showError('tap-error', 'Bitte einen Titel eingeben.'); return; }
  coursesData.kurse.kalender.specials.push({
    id: 's' + Date.now(), date: tapDay, title,
    time: document.getElementById('tap-time').value.trim(), color: document.getElementById('tap-color').value,
  });
  renderKalenderModal();
}

function tapRemoveSpecial(i) {
  coursesData.kurse.kalender.specials.splice(i, 1);
  renderKalenderModal();
}

function addAusfall() {
  coursesData.kurse.kalender.ausfaelle.push({ from: '', to: '', kurse: 'beide' });
  renderKalenderModal();
}

function addSpecial() {
  coursesData.kurse.kalender.specials.push({ id: 's' + Date.now(), date: '', title: '', time: '', color: 'special' });
  renderKalenderModal();
}

function removeKal(list, i) {
  coursesData.kurse.kalender[list].splice(i, 1);
  renderKalenderModal();
}

// Fehlertext oder '' - sortiert nebenbei die Listen nach Datum
function validateKalender() {
  const kal = coursesData.kurse.kalender;
  if (kal.kurse.some(c => c.from && c.to && c.to < c.from)) return 'Beim Kurs liegt „Läuft bis“ vor „Läuft ab“.';
  if (kal.ausfaelle.some(a => !a.from)) return 'Bitte bei jedem Ausfall ein Datum angeben (oder den Eintrag mit × entfernen).';
  if (kal.ausfaelle.some(a => a.to && a.to < a.from)) return 'Bei einem Ausfall liegt „bis“ vor dem Anfangsdatum.';
  if (kal.specials.some(s => !s.date || !s.title.trim())) return 'Bitte bei jedem besonderen Termin Datum und Titel angeben (oder den Eintrag mit × entfernen).';
  kal.ausfaelle.sort((a, b) => a.from.localeCompare(b.from));
  kal.specials.sort((a, b) => a.date.localeCompare(b.date));
  return '';
}

/* ── Slideshow: Werke aus den Kursen (Anfang der Kursseite) ── */
function ensureSlideshow(k) {
  k.slideshow = Array.isArray(k.slideshow) ? k.slideshow : [];
}

function renderSlideshowAdmin() {
  const list = coursesData.kurse.slideshow;
  document.getElementById('slideshow-list').innerHTML = list.map((s, i) => `
    <div class="slide-tile">
      <img src="${escAttr(s.image)}" alt="">
      <div class="slide-tile-btns">
        <button type="button" onclick="moveSlide(${i},-1)" ${i === 0 ? 'disabled' : ''} title="Nach vorn">←</button>
        <button type="button" onclick="moveSlide(${i},1)" ${i === list.length - 1 ? 'disabled' : ''} title="Nach hinten">→</button>
        <button type="button" onclick="removeSlide(${i})" title="Entfernen">×</button>
      </div>
    </div>`).join('') +
    `<button type="button" class="mirror-add slide-add" onclick="document.getElementById('slide-file').click()">+ Bilder hinzufügen</button>`;
}

function moveSlide(i, delta) {
  const list = coursesData.kurse.slideshow;
  [list[i], list[i + delta]] = [list[i + delta], list[i]];
  renderSlideshowAdmin();
}

function removeSlide(i) {
  coursesData.kurse.slideshow.splice(i, 1);
  renderSlideshowAdmin();
}

async function addSlides(input) {
  const files = Array.from(input.files || []).filter(f => f.type.startsWith('image/'));
  input.value = '';
  if (!files.length) return;
  const status = document.getElementById('slideshow-status');
  let failed = 0;
  for (const [n, file] of files.entries()) {
    status.textContent = `Bild ${n + 1} von ${files.length} wird hochgeladen…`;
    try {
      coursesData.kurse.slideshow.push({ image: await uploadImage(file) });
      renderSlideshowAdmin();
    } catch (e) { failed++; }
  }
  status.textContent = (failed ? `${failed} Bild(er) konnten nicht hochgeladen werden. ` : '')
    + 'Zum Übernehmen auf die Website unten auf „Änderungen speichern“ klicken.';
}

/* ── Gutschein / Spezialangebot (Kursseite, unter der Privatstunden-Tabelle) ── */
function ensureAngebot(k) {
  // frühere Datenform: einfache Fußzeile "Titel: Text" in einzelstunden_note
  const note = (k.einzelstunden_note || '').trim();
  const m = note.match(/^([^:]{1,40}):\s*([\s\S]+)$/);
  k.angebot = { titel: m ? m[1].trim() : '', text: m ? m[2].trim() : note, icon: 'geschenk', from: '', to: '', ...(k.angebot || {}) };
  delete k.einzelstunden_note;
}

function angebotStatus(a) {
  const today = todayStr();
  if (!(a.text || '').trim()) return ['ohne Text – wird nicht angezeigt', 'is-expired'];
  if (a.to && a.to < today)     return ['abgelaufen', 'is-expired'];
  if (a.from && a.from > today) return ['geplant', 'is-planned'];
  return ['aktiv', 'is-active'];
}

function renderAngebotAdmin() {
  const a = coursesData.kurse.angebot;
  const [label, cls] = angebotStatus(a);
  document.getElementById('angebot-box').innerHTML = `
    <div class="mirror-box">
      <div class="angebot-icons">
        <button type="button" class="icon-opt${!a.icon ? ' selected' : ''}" onclick="updateAngebot('icon','')" title="Kein Symbol">–</button>
        ${Object.entries(Angebot.ICONS).map(([key, ic]) =>
          `<button type="button" class="icon-opt${a.icon === key ? ' selected' : ''}" onclick="updateAngebot('icon','${key}')" title="${ic.label}">${ic.svg}</button>`
        ).join('')}
      </div>
      <input class="mirror-day" type="text" placeholder="Überschrift, z.B. Weihnachtsspecial" value="${escAttr(a.titel)}" oninput="updateAngebot('titel',this.value,true)">
      <textarea class="mirror-detail" rows="2" placeholder="Kleiner Text, z.B. Gutscheine für Malkurse im Atelier erhältlich" oninput="updateAngebot('text',this.value,true)">${escHtml(a.text)}</textarea>
      <div class="angebot-dates">
        <label class="mini-field">Von (leer = sofort sichtbar)
          <input type="date" value="${escAttr(a.from)}" onchange="updateAngebot('from',this.value)"></label>
        <label class="mini-field">Bis (leer = unbefristet)
          <input type="date" value="${escAttr(a.to)}" onchange="updateAngebot('to',this.value)"></label>
        <span id="angebot-status" class="badge ${cls}">${label}</span>
      </div>
    </div>`;
}

// keepFocus: beim Tippen nur die Status-Anzeige aktualisieren (sonst springt der Cursor)
function updateAngebot(key, val, keepFocus) {
  coursesData.kurse.angebot[key] = val;
  if (!keepFocus) return renderAngebotAdmin();
  const [label, cls] = angebotStatus(coursesData.kurse.angebot);
  const badge = document.getElementById('angebot-status');
  badge.textContent = label;
  badge.className = 'badge ' + cls;
}

/* ── Preise (Boxen wie auf der Kursseite) ── */
function renderPreisListAdmin(listId, preise) {
  document.getElementById(listId).innerHTML = preise.map((p, i) => `
    <div class="mirror-price">
      <button class="mirror-x" onclick="removePreis('${listId}',${i})" title="Box entfernen">×</button>
      <input class="mp-label"  type="text" placeholder="Bezeichnung" value="${escAttr(p.label)}"  oninput="updatePreis('${listId}',${i},'label',this.value)">
      <input class="mp-wert"   type="text" placeholder="Preis"       value="${escAttr(p.wert)}"   oninput="updatePreis('${listId}',${i},'wert',this.value)">
      <input class="mp-detail" type="text" placeholder="Details"     value="${escAttr(p.detail)}" oninput="updatePreis('${listId}',${i},'detail',this.value)">
    </div>`).join('') + `<button class="mirror-add" onclick="addPreis('${listId}')">+ Preis-Box hinzufügen</button>`;
}

function getPreisArray(listId) {
  if (listId === 'preise-list')     return coursesData.kurse.preise;
  if (listId === 'geb-preise-list') return coursesData.geburtstag.preise;
  return [];
}

function updatePreis(listId, i, key, val) { getPreisArray(listId)[i][key] = val; }
function removePreis(listId, i) {
  getPreisArray(listId).splice(i, 1);
  renderPreisListAdmin(listId, getPreisArray(listId));
}
function addPreis(listId) {
  getPreisArray(listId).push({ label: '', wert: '', detail: '' });
  renderPreisListAdmin(listId, getPreisArray(listId));
}

/* ── Privatstunden-Tabelle ── */
function renderEinzelnList(rows) {
  document.getElementById('einzeln-list').innerHTML = `
    <table class="mirror-table">
      <thead><tr><th>Privatstunden – Personen</th><th>Preis je Person</th><th></th></tr></thead>
      <tbody>${rows.map((r, i) => `
        <tr>
          <td><input type="text" value="${escAttr(r.personen)}" oninput="updateEinzeln(${i},'personen',this.value)"></td>
          <td><input type="text" value="${escAttr(r.preis)}"    oninput="updateEinzeln(${i},'preis',this.value)"></td>
          <td><button class="mirror-x mirror-x--row" onclick="removeEinzeln(${i})" title="Zeile entfernen">×</button></td>
        </tr>`).join('')}
      </tbody>
    </table>
    <button class="mirror-add mirror-add--row" onclick="addEinzeln()">+ Zeile hinzufügen</button>`;
}

function updateEinzeln(i, key, val) { coursesData.kurse.einzelstunden[i][key] = val; }
function removeEinzeln(i) {
  coursesData.kurse.einzelstunden.splice(i, 1);
  renderEinzelnList(coursesData.kurse.einzelstunden);
}
function addEinzeln() {
  coursesData.kurse.einzelstunden.push({ personen: '', preis: '' });
  renderEinzelnList(coursesData.kurse.einzelstunden);
}

/* ── Speichern ── */
// errId: wo Fehler erscheinen (Seite oder Kalender-Pop-up). Gibt true zurück, wenn gespeichert wurde.
async function saveCourses(errId = 'courses-error') {
  hideError(errId);
  const kalError = validateKalender();
  if (kalError) { showError(errId, kalError); return false; }
  const ang = coursesData.kurse.angebot;
  if (ang.from && ang.to && ang.to < ang.from) { showError(errId, 'Beim Gutschein/Spezialangebot liegt „Bis“ vor „Von“.'); return false; }

  // Felder auslesen
  const k = coursesData.kurse;
  k.eyebrow     = document.getElementById('k-eyebrow').value;
  k.title       = document.getElementById('k-title').value;
  k.description = document.getElementById('k-desc').value;
  k.hinweis     = document.getElementById('k-hint').value;

  const g = coursesData.geburtstag;
  g.eyebrow     = document.getElementById('g-eyebrow').value;
  g.title       = document.getElementById('g-title').value;
  g.description = document.getElementById('g-desc').value;
  g.text1       = document.getElementById('g-text1').value;
  g.text2       = document.getElementById('g-text2').value;
  g.text3       = document.getElementById('g-text3').value;

  const a = coursesData.atelier;
  a.eyebrow     = document.getElementById('a-eyebrow').value;
  a.title       = document.getElementById('a-title').value;
  a.description = document.getElementById('a-desc').value;
  a.text1       = document.getElementById('a-text1').value;
  a.text2       = document.getElementById('a-text2').value;

  try {
    const res = await fetch('/api/courses.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(coursesData)
    });
    const data = await res.json();
    if (data.ok) {
      showToast('Kursangebote gespeichert');
      renderKalSummary();
      return true;
    }
    showError(errId, data.error || 'Speichern fehlgeschlagen');
  } catch (e) {
    showError(errId, 'Verbindungsfehler');
  }
  return false;
}

function escAttr(s) {
  return String(s||'').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

/* ═══════════════════════════════════════════════════════════════════════
   ÜBER MICH + IMPRESSUM — Admin (api/pages.php, data/pages.json)
   Aufbau wie die Seiten selbst; Texte mit kleiner Auszeichnung (partials/rich-text.php)
   ═══════════════════════════════════════════════════════════════════════ */
let pagesData = null; // { about: {...}, impressum: {...} }

const PG_HINT = 'Formatierung: **fett**, [Linktext](Adresse). E-Mail- und https://-Adressen werden von selbst zu Links. Eine Leerzeile macht einen neuen Absatz.';

async function loadPages() {
  const res  = await fetch('/api/pages.php').catch(() => null);
  const data = res?.ok ? await res.json().catch(() => null) : null;
  if (!data) { showError('pages-error-ueber', 'Die Inhalte konnten nicht geladen werden. Bitte die Seite neu laden.'); return; }
  pagesData = {
    about: { portrait: { src: '', alt: '' }, eyebrow: '', name: '', intro: [], quote: { text: '', author: '' }, sections: [], contact: { title: '', text: '' }, ...data.about },
    impressum: { title: '', blocks: [], stand: '', ...data.impressum },
  };
  pagesData.about.portrait = { src: '', alt: '', ...pagesData.about.portrait };
  pagesData.about.quote    = { text: '', author: '', ...pagesData.about.quote };
  pagesData.about.contact  = { title: '', text: '', ...pagesData.about.contact };
  renderAboutEditor();
  renderImpressumEditor();
}

/* ── Bearbeiten per Pfad ("sections.2.items.1.text") ── */
const pgGet = (root, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), pagesData[root]);
function pgSet(root, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], pagesData[root])[last] = value;
}
const pgRender = (root) => (root === 'about' ? renderAboutEditor() : renderImpressumEditor());
function pgAdd(root, path, item) { pgGet(root, path).push(item); pgRender(root); }
function pgRemove(root, path, i) { pgGet(root, path).splice(i, 1); pgRender(root); }
function pgMove(root, path, i, delta) {
  const list = pgGet(root, path);
  const j = i + delta;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  pgRender(root);
}

// ↑ ↓ ×  für ein Listenelement
function pgBtns(root, path, i, len, what) {
  return `<span class="pg-btns">
    <button type="button" onclick="pgMove('${root}','${path}',${i},-1)" ${i === 0 ? 'disabled' : ''} title="Nach oben">↑</button>
    <button type="button" onclick="pgMove('${root}','${path}',${i},1)" ${i === len - 1 ? 'disabled' : ''} title="Nach unten">↓</button>
    <button type="button" class="pg-del" onclick="pgRemove('${root}','${path}',${i})" title="${what} entfernen">×</button></span>`;
}

/* ── Über mich ── */
function renderAboutEditor() {
  const a = pagesData.about;
  const attr = (v) => escAttr(v);

  const sections = a.sections.map((s, si) => {
    const base = `sections.${si}`;
    const items = (s.items || []).map((it, ii) => `
      <div class="pg-item">
        <input class="pg-year" type="text" placeholder="Jahr" value="${attr(it.year)}" oninput="pgSet('about','${base}.items.${ii}.year',this.value)">
        <input class="pg-text" type="text" placeholder="Eintrag" value="${attr(it.text)}" oninput="pgSet('about','${base}.items.${ii}.text',this.value)">
        ${pgBtns('about', base + '.items', ii, s.items.length, 'Eintrag')}
      </div>`).join('');
    const photos = (s.images || []).map((img, pi) => `
      <div class="pg-photo">
        <img src="${attr(img.src)}" alt="">
        <input type="text" placeholder="Bildbeschreibung" value="${attr(img.alt)}" oninput="pgSet('about','${base}.images.${pi}.alt',this.value)">
        ${pgBtns('about', base + '.images', pi, s.images.length, 'Foto')}
      </div>`).join('');
    return `
      <div class="pg-section">
        <div class="pg-section-head">
          <input class="mirror-day" type="text" placeholder="Überschrift des Abschnitts" value="${attr(s.title)}" oninput="pgSet('about','${base}.title',this.value)">
          ${pgBtns('about', 'sections', si, a.sections.length, 'Abschnitt')}
        </div>
        ${items}
        <button type="button" class="mirror-add mirror-add--row" onclick="pgAdd('about','${base}.items',{year:'',text:''})">+ Eintrag</button>
        <div class="pg-photos">${photos}
          <button type="button" class="mirror-add pg-photo-add" onclick="document.getElementById('pg-file-${si}').click()">+ Fotos</button>
          <input type="file" id="pg-file-${si}" accept="image/*" multiple style="display:none" onchange="pgUploadPhotos(${si}, this)">
        </div>
      </div>`;
  }).join('');

  document.getElementById('ueber-editor').innerHTML = `
    <p class="mirror-hint">Der Aufbau entspricht der Seite „Über mich“. Zum Ändern direkt in einen Text klicken. ${PG_HINT}</p>
    <div class="pg-hero">
      <div class="pg-portrait">
        <img src="${attr(a.portrait.src)}" alt="">
        <button type="button" class="btn-secondary" onclick="document.getElementById('pg-portrait-file').click()">Foto ändern</button>
        <input type="file" id="pg-portrait-file" accept="image/*" style="display:none" onchange="pgUploadPortrait(this)">
        <input type="text" placeholder="Bildbeschreibung" value="${attr(a.portrait.alt)}" oninput="pgSet('about','portrait.alt',this.value)">
      </div>
      <div class="pg-intro">
        <input class="mirror-eyebrow" type="text" placeholder="Kleiner Hinweistext" value="${attr(a.eyebrow)}" oninput="pgSet('about','eyebrow',this.value)">
        <input class="mirror-title" type="text" placeholder="Name" value="${attr(a.name)}" oninput="pgSet('about','name',this.value)">
        ${a.intro.map((p, i) => `
          <div class="pg-row">
            <textarea class="mirror-text" rows="4" placeholder="Absatz" oninput="pgSet('about','intro.${i}',this.value)">${escHtml(p)}</textarea>
            ${pgBtns('about', 'intro', i, a.intro.length, 'Absatz')}
          </div>`).join('')}
        <button type="button" class="mirror-add mirror-add--row" onclick="pgAdd('about','intro','')">+ Absatz</button>
        <textarea class="mirror-text pg-quote" rows="2" placeholder="Zitat" oninput="pgSet('about','quote.text',this.value)">${escHtml(a.quote.text)}</textarea>
        <input class="mirror-small" type="text" placeholder="Von wem stammt das Zitat?" value="${attr(a.quote.author)}" oninput="pgSet('about','quote.author',this.value)">
      </div>
    </div>
    <h4 class="mirror-heading">Werdegang</h4>
    ${sections}
    <button type="button" class="mirror-add mirror-add--row" onclick="pgAdd('about','sections',{title:'',items:[],images:[]})">+ Abschnitt hinzufügen</button>
    <h4 class="mirror-heading">Kontaktkasten (unten auf der Seite)</h4>
    <input class="mirror-day" type="text" placeholder="Überschrift" value="${attr(a.contact.title)}" oninput="pgSet('about','contact.title',this.value)">
    <textarea class="mirror-text" rows="3" placeholder="Adresse, Telefon, E-Mail" oninput="pgSet('about','contact.text',this.value)">${escHtml(a.contact.text)}</textarea>`;
}

async function pgUploadPortrait(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try { pagesData.about.portrait.src = await uploadImage(file); renderAboutEditor(); }
  catch (e) { showError('pages-error-ueber', e.message); }
}

async function pgUploadPhotos(sectionIndex, input) {
  const files = Array.from(input.files || []).filter(f => f.type.startsWith('image/'));
  input.value = '';
  for (const file of files) {
    try { pagesData.about.sections[sectionIndex].images.push({ src: await uploadImage(file), alt: '' }); renderAboutEditor(); }
    catch (e) { showError('pages-error-ueber', e.message); }
  }
}

/* ── Impressum ── */
function renderImpressumEditor() {
  const imp = pagesData.impressum;
  const attr = (v) => escAttr(v);
  document.getElementById('impressum-editor').innerHTML = `
    <p class="mirror-hint">Rechtlich verbindlicher Text – bitte mit Bedacht ändern. ${PG_HINT} Das „Stand“-Datum unten auf der Seite wird beim Speichern automatisch auf heute gesetzt.</p>
    <input class="mirror-title" type="text" placeholder="Überschrift" value="${attr(imp.title)}" oninput="pgSet('impressum','title',this.value)">
    ${imp.blocks.map((b, i) => `
      <div class="pg-section">
        <div class="pg-section-head">
          <input class="mirror-day" type="text" placeholder="Zwischenüberschrift (darf leer sein)" value="${attr(b.heading)}" oninput="pgSet('impressum','blocks.${i}.heading',this.value)">
          ${pgBtns('impressum', 'blocks', i, imp.blocks.length, 'Abschnitt')}
        </div>
        <textarea class="mirror-text" rows="6" placeholder="Text" oninput="pgSet('impressum','blocks.${i}.text',this.value)">${escHtml(b.text)}</textarea>
        <label class="pg-check"><input type="checkbox" ${b.boxed ? 'checked' : ''} onchange="pgSet('impressum','blocks.${i}.boxed',this.checked)"> Als hervorgehobenen Kasten darstellen (z. B. für die Anschrift)</label>
      </div>`).join('')}
    <button type="button" class="mirror-add mirror-add--row" onclick="pgAdd('impressum','blocks',{heading:'',text:'',boxed:false})">+ Abschnitt hinzufügen</button>
    <p class="mirror-small" style="margin:.75rem 0 0;color:var(--ink-f)">Stand der Seite: ${imp.stand ? escHtml(imp.stand.split('-').reverse().join('.')) : '–'}</p>`;
}

/* ── Speichern (beide Seiten zusammen) ── */
async function savePages(which) {
  const errId = which === 'about' ? 'pages-error-ueber' : 'pages-error-impressum';
  hideError(errId);
  if (!pagesData) { showError(errId, 'Die Inhalte wurden nicht vollständig geladen. Bitte die Seite neu laden (Strg + F5).'); return; }

  const a = pagesData.about;
  if (!a.name.trim()) { showError(errId, 'Bitte einen Namen eintragen (Über mich).'); return; }
  if (a.sections.some(s => !s.title.trim())) { showError(errId, 'Jeder Abschnitt unter „Über mich“ braucht eine Überschrift (oder mit × entfernen).'); return; }
  // Leere Zeilen aufraeumen
  a.intro = a.intro.filter(p => p.trim());
  a.sections.forEach(s => {
    s.items  = s.items.filter(i => i.year.trim() || i.text.trim());
    s.images = s.images.filter(i => i.src);
  });
  pagesData.impressum.blocks = pagesData.impressum.blocks.filter(b => b.heading.trim() || b.text.trim());
  if (which === 'impressum') pagesData.impressum.stand = todayStr();

  try {
    const res  = await fetch('/api/pages.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(pagesData),
    });
    const data = await res.json().catch(() => null);
    if (!data?.ok) { showError(errId, data?.error || 'Speichern fehlgeschlagen'); return; }
    showToast(which === 'about' ? 'Über mich gespeichert' : 'Impressum gespeichert');
    renderAboutEditor();
    renderImpressumEditor();
  } catch (e) {
    showError(errId, 'Verbindungsfehler');
  }
}

/* ═══════════════════════════════════════════════════════════════════════
   BILDAUSSCHNITT — gemeinsamer Editor (Aktuelles, Startbild, Kursfotos)
   Gespeichert wird je Bild { src, alt, pos: "30% 50%", zoom: 1.5 }; die Seite zeigt es mit
   partials/crop.php bzw. Site.cropHtml (assets/js/common.js) - dieselbe CSS-Regel wie hier (.crop).
   ═══════════════════════════════════════════════════════════════════════ */
const cropClamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const cropRound = v => Math.round(v * 10) / 10;

function cropPos(c) {
  const m = /^(\d{1,3}(?:\.\d+)?)% (\d{1,3}(?:\.\d+)?)%$/.exec(c?.pos || '');
  return m ? [parseFloat(m[1]), parseFloat(m[2])] : [50, 50];
}
function cropZoomOf(c) { const z = parseFloat(c?.zoom); return z >= 1 && z <= 3 ? z : 1; }
function cropVarsOf(c) { const [x, y] = cropPos(c); return `--px:${x}%;--py:${y}%;--z:${cropZoomOf(c)}`; }
// Vorschau-Bild eines Ausschnitts (Rahmen im gewuenschten Seitenverhaeltnis, z.B. '16/10')
function cropThumb(c, aspect, extraStyle = '') {
  return `<span class="crop" style="aspect-ratio:${escAttr(aspect)};${extraStyle}"><img src="${escAttr(c.src)}" alt="" loading="lazy" style="${cropVarsOf(c)}"></span>`;
}

let cropCtx = null; // { aspect, pos:[x,y], zoom, onApply }

function openCropEditor({ src, aspect, pos, zoom, title, onApply }) {
  const stage = document.getElementById('crop-stage');
  const img   = document.getElementById('crop-img');
  cropCtx = { aspect, pos: cropPos({ pos }), zoom: cropZoomOf({ zoom }), onApply };
  document.getElementById('crop-title').textContent = title || 'Bildausschnitt';
  stage.style.aspectRatio = aspect;
  // Hochformate nicht riesig: Breite aus der Hoehe ableiten
  const [aw, ah] = aspect.split('/').map(Number);
  stage.style.maxWidth = ah > aw ? '300px' : '460px';
  img.src = src;
  document.getElementById('crop-zoom').value = cropCtx.zoom;
  cropRender();
  document.getElementById('modal-crop').style.display = 'flex';
  stage.focus();
}

function cropRender() {
  const [x, y] = cropCtx.pos;
  const img = document.getElementById('crop-img');
  img.style.cssText = `--px:${x}%;--py:${y}%;--z:${cropCtx.zoom}`;
  document.getElementById('crop-zoom-val').textContent = Math.round(cropCtx.zoom * 100) + ' %';
}

function cropSetZoom(v) {
  cropCtx.zoom = cropClamp(parseFloat(v) || 1, 1, 3);
  document.getElementById('crop-zoom').value = cropCtx.zoom;
  cropRender();
}
function cropStep(d) { cropSetZoom(Math.round((cropCtx.zoom + d) * 100) / 100); }

// Verschieben: das Bild folgt dem Finger/der Maus 1:1. Gesamtweg je Prozent von pos
// = (Ueberstand durch "cover" * Zoom + Zoom-Verschiebung) / 100 - siehe .crop in components.css.
function cropDragSetup() {
  const stage = document.getElementById('crop-stage');
  let start = null;
  const range = () => {
    const img = document.getElementById('crop-img');
    const bw = stage.clientWidth, bh = stage.clientHeight, z = cropCtx.zoom;
    const nw = img.naturalWidth || bw, nh = img.naturalHeight || bh;
    const s = Math.max(bw / nw, bh / nh);
    return [z * Math.max(0, nw * s - bw) + (z - 1) * bw, z * Math.max(0, nh * s - bh) + (z - 1) * bh];
  };
  const move = (dx, dy, from) => {
    const [rx, ry] = range();
    cropCtx.pos = [
      rx > 1 ? cropRound(cropClamp(from[0] - dx * 100 / rx, 0, 100)) : from[0],
      ry > 1 ? cropRound(cropClamp(from[1] - dy * 100 / ry, 0, 100)) : from[1],
    ];
    cropRender();
  };
  stage.addEventListener('pointerdown', e => {
    start = { x: e.clientX, y: e.clientY, pos: [...cropCtx.pos] };
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('is-dragging');
  });
  stage.addEventListener('pointermove', e => { if (start) move(e.clientX - start.x, e.clientY - start.y, start.pos); });
  const end = () => { start = null; stage.classList.remove('is-dragging'); };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('keydown', e => {   // Pfeiltasten verschieben, +/- zoomen
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (k) { e.preventDefault(); move(k[0] * -6, k[1] * -6, cropCtx.pos); }
    if (e.key === '+' || e.key === '=') cropStep(0.1);
    if (e.key === '-') cropStep(-0.1);
  });
  stage.addEventListener('wheel', e => { e.preventDefault(); cropStep(e.deltaY < 0 ? 0.1 : -0.1); }, { passive: false });
}

function applyCrop() {
  const { pos, zoom, onApply } = cropCtx;
  closeModal('modal-crop');
  onApply({ pos: `${pos[0]}% ${pos[1]}%`, zoom: Math.round(zoom * 100) / 100 });
}

/* ═══════════════════════════════════════════════════════════════════════
   STARTSEITE — Admin: "Aktuelles" und Highlights (api/home.php, data/home.json)
   ═══════════════════════════════════════════════════════════════════════ */
const MAX_HIGHLIGHTS = 4; // gleicher Wert wie HOME_MAX_HIGHLIGHTS in partials/home-data.php
let homeData      = null; // { highlights: [workId, …], news: [{id,title,text,images:[{src,alt,pos,zoom}],from,to}, …], focus, hero:{eyebrow,image} }
let editingNewsId = null;
let newsImages    = []; // Bilder des Eintrags im Dialog: [{src, alt, pos, zoom}]
const NEWS_ASPECT = '16/10';

const todayStr = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD in lokaler Zeit
const fmtDate  = d => d.split('-').reverse().join('.');

async function loadHome() {
  const res  = await fetch('/api/home.php').catch(() => null);
  const data = res?.ok ? await res.json().catch(() => ({})) : {};
  const ids  = Array.isArray(data.highlights) ? data.highlights : [];
  homeData = {
    // Ids geloeschter Werke aussortieren, damit Reihenfolge-Buttons immer zur Liste passen
    highlights: ids.filter(id => galleryData.works.some(w => w.id === id)),
    news: Array.isArray(data.news) ? data.news : [],
    focus: data.focus && typeof data.focus === 'object' && !Array.isArray(data.focus) ? data.focus : {}, // Werk-ID -> Ausschnitt
    hero: {
      eyebrow: String(data.hero?.eyebrow || ''),
      image: data.hero?.image?.src ? { src: data.hero.image.src, alt: data.hero.image.alt || '', pos: data.hero.image.pos || '50% 50%', zoom: cropZoomOf(data.hero.image) } : null,
    },
  };
  document.getElementById('max-highlights').textContent = MAX_HIGHLIGHTS;
  renderHeroAdmin();
  renderNews();
  renderHighlights();
}

async function saveHome() {
  const res = await fetch('/api/home.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(homeData),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!data?.ok) throw new Error(data?.error || 'Speichern fehlgeschlagen');
}

async function uploadImage(file) {
  const formData = new FormData();
  formData.append('image', file);
  const res  = await fetch(API.upload, { method: 'POST', headers: { 'X-CSRF-Token': csrfToken }, body: formData }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!data?.ok) throw new Error(data?.error || 'Bild konnte nicht hochgeladen werden.');
  return data.url;
}

/* ── Aktuelles ── */
function newsStatus(n) {
  const today = todayStr();
  if (n.to && n.to < today)     return ['abgelaufen', 'is-expired'];
  if (n.from && n.from > today) return ['geplant', 'is-planned'];
  return ['aktiv', 'is-active'];
}

function newsPeriodText(n) {
  if (n.from && n.to) return n.from === n.to ? fmtDate(n.to) : `${fmtDate(n.from)} – ${fmtDate(n.to)}`;
  if (n.from) return 'ab ' + fmtDate(n.from);
  if (n.to)   return 'bis ' + fmtDate(n.to);
  return 'unbefristet';
}

// Bilder eines Eintrags (neue Form "images", ältere Einträge: einzelnes "image")
function newsImagesOf(n) {
  const list = Array.isArray(n.images) ? n.images : (n.image ? [n.image] : []);
  return list.map(i => typeof i === 'string' ? { src: i } : i).filter(i => i?.src);
}
const newsFirstImage = n => newsImagesOf(n)[0]?.src || '';

function renderNews() {
  const list = document.getElementById('news-list');
  if (!homeData.news.length) {
    list.innerHTML = '<p style="color:var(--ink-f);padding:.5rem 0">Noch keine Einträge – auf der Startseite wird „Aktuelles“ deshalb nicht angezeigt.</p>';
    return;
  }
  // Abgelaufene Eintraege stehen unten (stabile Sortierung: sonst bleibt die Reihenfolge wie gespeichert)
  const sorted = newsSorted();
  list.innerHTML = sorted.map((n, i) => {
    const [label, cls] = newsStatus(n);
    const canMove = d => sorted[i + d] && (newsStatus(sorted[i + d])[1] === 'is-expired') === (cls === 'is-expired'); // nicht ueber abgelaufene hinweg
    return `<div class="work-row${cls === 'is-expired' ? ' is-dimmed' : ''}">
    <img src="${escHtml(newsFirstImage(n))}" alt="" loading="lazy">
    <div class="work-info">
      <div class="work-title">${escHtml(n.title)} <span class="badge ${cls}">${label}</span></div>
      <div class="work-meta">${escHtml(newsPeriodText(n))}${newsImagesOf(n).length > 1 ? ` · ${newsImagesOf(n).length} Bilder` : ''}${n.url ? ' · mit Link' : ''}</div>
    </div>
    <div class="work-actions">
      <button class="btn-secondary" onclick="moveNews('${escHtml(n.id)}', -1)" ${canMove(-1) ? '' : 'disabled'} title="Weiter nach oben (wird auf der Startseite früher gezeigt)">↑</button>
      <button class="btn-secondary" onclick="moveNews('${escHtml(n.id)}', 1)" ${canMove(1) ? '' : 'disabled'} title="Weiter nach unten">↓</button>
      <button class="btn-secondary" onclick="openNewsModal('${escHtml(n.id)}')">Bearbeiten</button>
      <button class="btn-danger"    onclick="deleteNews('${escHtml(n.id)}')">Löschen</button>
    </div>
  </div>`;
  }).join('');
}

const newsSorted = () => [...homeData.news].sort((a, b) => (newsStatus(a)[1] === 'is-expired') - (newsStatus(b)[1] === 'is-expired'));

// Zwei Eintraege tauschen ihren Platz in der gespeicherten Reihenfolge (= Reihenfolge auf der Startseite)
async function moveNews(id, delta) {
  const sorted = newsSorted();
  const i = sorted.findIndex(n => n.id === id);
  const other = sorted[i + delta];
  if (i < 0 || !other) return;
  const previous = homeData.news;
  const next = [...previous];
  const a = next.findIndex(n => n.id === id), b = next.findIndex(n => n.id === other.id);
  [next[a], next[b]] = [next[b], next[a]];
  homeData.news = next;
  renderNews();
  try {
    await saveHome();
  } catch (e) {
    homeData.news = previous;
    renderNews();
    alert('Die Reihenfolge konnte nicht gespeichert werden: ' + e.message);
  }
}

function renderNewsImages() {
  document.getElementById('n-images').innerHTML = newsImages.map((c, i) => `<div class="img-item">
    ${cropThumb(c, NEWS_ASPECT)}
    <div class="img-actions">
      <button type="button" class="btn-secondary" onclick="editNewsCrop(${i})" title="Zoom und Ausschnitt">Ausschnitt</button>
      <button type="button" class="btn-secondary" onclick="moveNewsImage(${i}, -1)" ${i === 0 ? 'disabled' : ''} title="Nach vorn">←</button>
      <button type="button" class="btn-secondary" onclick="moveNewsImage(${i}, 1)" ${i === newsImages.length - 1 ? 'disabled' : ''} title="Nach hinten">→</button>
      <button type="button" class="btn-danger" onclick="removeNewsImage(${i})" title="Bild entfernen">×</button>
    </div>
  </div>`).join('') + `<label class="img-add">
    <input type="file" accept="image/*" multiple style="display:none" onchange="handleNewsFile(this)">
    <span>+ Bilder hinzufügen</span><small>mehrere auf einmal möglich · JPG, PNG, WEBP</small>
  </label>`;
}

function editNewsCrop(i) {
  const c = newsImages[i];
  openCropEditor({
    src: c.src, aspect: NEWS_ASPECT, pos: c.pos, zoom: c.zoom, title: 'Ausschnitt für „Aktuelles“',
    onApply: v => { newsImages[i] = { ...c, ...v }; renderNewsImages(); },
  });
}

function moveNewsImage(i, delta) {
  [newsImages[i], newsImages[i + delta]] = [newsImages[i + delta], newsImages[i]];
  renderNewsImages();
}

function removeNewsImage(i) {
  newsImages.splice(i, 1);
  renderNewsImages();
}

function openNewsModal(id) {
  editingNewsId = id || null;
  const n = id ? homeData.news.find(x => x.id === id) : null;
  document.getElementById('modal-news-title').textContent = n ? 'Aktuelles: Eintrag bearbeiten' : 'Aktuelles: Eintrag hinzufügen';
  document.getElementById('n-title').value = n?.title || '';
  document.getElementById('n-text').value  = n?.text  || '';
  document.getElementById('n-from').value  = n?.from  || '';
  document.getElementById('n-to').value    = n?.to    || '';
  document.getElementById('n-url').value        = n?.url || '';
  document.getElementById('n-link-label').value = n?.linkLabel || '';
  newsImages = n ? newsImagesOf(n).map(c => ({ src: c.src, alt: c.alt || '', pos: c.pos || '50% 50%', zoom: cropZoomOf(c) })) : [];
  renderNewsImages();
  hideError('modal-news-error');
  document.getElementById('modal-news').style.display = 'flex';
}

async function handleNewsFile(input) {
  const files = Array.from(input.files || []).filter(f => f.type.startsWith('image/'));
  input.value = '';
  hideError('modal-news-error');
  let failed = 0;
  for (const file of files) {
    try { newsImages.push({ src: await uploadImage(file), alt: '', pos: '50% 50%', zoom: 1 }); renderNewsImages(); }
    catch (e) { failed++; showError('modal-news-error', e.message); }
  }
  if (failed > 1) showError('modal-news-error', `${failed} Bilder konnten nicht hochgeladen werden.`);
}

// Link aus dem Eingabefeld: "" (keiner), eine Web-Adresse (fehlt https://, wird es ergaenzt) oder null (ungueltig)
function normalizeLink(input) {
  let url = input.trim();
  if (!url) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
  try { return /^https?:$/.test(new URL(url).protocol) && /\./.test(new URL(url).hostname) ? url : null; } catch (e) { return null; }
}

async function saveNews() {
  hideError('modal-news-error');
  const title = document.getElementById('n-title').value.trim();
  const text  = document.getElementById('n-text').value.trim();
  const from  = document.getElementById('n-from').value;
  const to    = document.getElementById('n-to').value;
  const link  = normalizeLink(document.getElementById('n-url').value);
  const linkLabel = document.getElementById('n-link-label').value.trim();

  if (!title)     { showError('modal-news-error', 'Bitte eine Überschrift eingeben.'); return; }
  if (!newsImages.length) { showError('modal-news-error', 'Bitte mindestens ein Bild hinzufügen.'); return; }
  if (from && to && to < from) { showError('modal-news-error', '„Bis“ darf nicht vor „Von“ liegen.'); return; }
  if (link === null) { showError('modal-news-error', 'Die Link-Adresse sieht nicht richtig aus. Bitte die Adresse aus der Adresszeile des Browsers kopieren (z. B. https://www.beispiel.de).'); return; }

  const entry = { id: editingNewsId || 'n' + Date.now(), title, text, image: newsImages[0].src, images: newsImages, from, to, url: link, linkLabel: link ? linkLabel : '' };
  const previous = homeData.news;
  homeData.news = editingNewsId
    ? previous.map(n => n.id === editingNewsId ? entry : n)
    : [entry, ...previous]; // neuester Eintrag zuerst

  const btn = document.getElementById('save-news-btn');
  btn.disabled = true;
  try {
    await saveHome();
    closeModal('modal-news');
    showToast(editingNewsId ? 'Eintrag aktualisiert' : 'Eintrag hinzugefügt');
    renderNews();
  } catch (e) {
    homeData.news = previous;
    showError('modal-news-error', e.message);
  }
  btn.disabled = false;
}

async function deleteNews(id) {
  const n = homeData.news.find(x => x.id === id);
  if (!n || !confirm(`Eintrag „${n.title}" wirklich löschen?`)) return;
  const previous = homeData.news;
  homeData.news = previous.filter(x => x.id !== id);
  try {
    await saveHome();
    showToast('Eintrag gelöscht');
  } catch (e) {
    homeData.news = previous;
    alert('Fehler beim Löschen: ' + e.message);
  }
  renderNews();
}

/* ── Startbereich: Stichpunkte + Startbild ── */
const DEFAULT_HERO_IMAGE   = '/uploads/works/11-mischtechnik-auf-papier-50-cm-x-65-cmi.jpg'; // wie HERO_DEFAULT_IMAGE in home-data.php
const DEFAULT_HERO_EYEBROW = 'Malerei · Skulptur · Radierung';
const HERO_ASPECT = '3/4';

const heroImageNow = () => homeData.hero.image || { src: DEFAULT_HERO_IMAGE, alt: '', pos: '50% 50%', zoom: 1 };

function renderHeroAdmin() {
  const h = homeData.hero;
  document.getElementById('hero-admin').innerHTML = `<div class="hero-admin-row">
    ${cropThumb(heroImageNow(), HERO_ASPECT, 'width:120px;flex:none')}
    <div class="hero-admin-fields">
      <label class="mini-field">Stichpunkte über dem Namen
        <input type="text" value="${escAttr(h.eyebrow)}" placeholder="${escAttr(DEFAULT_HERO_EYEBROW)}" oninput="homeData.hero.eyebrow = this.value"></label>
      <div class="img-actions">
        <button type="button" class="btn-secondary" onclick="openHighlightPicker('hero')">Aus der Galerie wählen</button>
        <label class="btn-secondary" style="cursor:pointer">Bild hochladen<input type="file" accept="image/*" style="display:none" onchange="heroUpload(this)"></label>
        <button type="button" class="btn-secondary" onclick="editHeroCrop()">Ausschnitt</button>
        ${h.image ? '<button type="button" class="btn-secondary" onclick="resetHeroImage()">Standardbild</button>' : ''}
      </div>
    </div>
  </div>`;
}

function setHeroImage(src, alt) {
  homeData.hero.image = { src, alt: alt || '', pos: '50% 50%', zoom: 1 };
  renderHeroAdmin();
}

function pickHeroWork(id) {
  const w = galleryData.works.find(x => x.id === id);
  if (!w) return;
  setHeroImage(workImagesOf(w)[0] || '', w.title);
  closeModal('modal-pick');
}

async function heroUpload(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try { setHeroImage(await uploadImage(file)); hideError('hero-error'); }
  catch (e) { showError('hero-error', e.message); }
}

function editHeroCrop() {
  const c = heroImageNow();
  openCropEditor({
    src: c.src, aspect: HERO_ASPECT, pos: c.pos, zoom: c.zoom, title: 'Ausschnitt für das Startbild',
    onApply: v => { homeData.hero.image = { ...c, ...v }; renderHeroAdmin(); },
  });
}

function resetHeroImage() {
  homeData.hero.image = null;
  renderHeroAdmin();
}

async function saveHero() {
  hideError('hero-error');
  try {
    await saveHome();
    showToast('Startbereich gespeichert');
  } catch (e) {
    showError('hero-error', e.message);
  }
}

/* ── Highlights ── */
/* ── Highlights: quadratischen Ausschnitt wählen ── */
let pickMode    = 'highlights'; // wofür der Auswahl-Dialog gerade offen ist: 'highlights' oder 'hero'
let focusWorkId = null;
let focusPos    = '50% 50%';

function openHighlightFocus(i) {
  const work = galleryData.works.find(w => w.id === homeData.highlights[i]);
  if (!work) return;
  focusWorkId = work.id;
  focusPos    = homeData.focus[work.id] || '50% 50%';
  const url = workImagesOf(work)[0] || '';
  const img = document.getElementById('focus-img');
  document.getElementById('focus-preview').style.backgroundImage = `url("${url.replace(/"/g, '%22')}")`;
  img.onload = () => setFocusPos(focusPos);
  img.src = url;
  document.getElementById('modal-focus').style.display = 'flex';
  if (img.complete) setFocusPos(focusPos);
}

function setFocusPos(pos) {
  focusPos = pos;
  placeFocusMarker(document.getElementById('focus-marker'), pos);
  document.getElementById('focus-preview').style.backgroundPosition = pos;
}

// Der Rahmen im Dialog wird per makeFrameDraggable('focus-marker', setFocusPos) bewegt (siehe Start)

async function saveHighlightFocus() {
  const previous = { ...homeData.focus };
  if (focusPos === '50% 50%') delete homeData.focus[focusWorkId];
  else homeData.focus[focusWorkId] = focusPos;
  try {
    await saveHome();
    closeModal('modal-focus');
    showToast('Ausschnitt gespeichert');
    renderHighlights();
  } catch (e) {
    homeData.focus = previous;
    showError('modal-focus-error', e.message);
  }
}

/* ── Highlights: Liste ── */
function renderHighlights() {
  const list  = document.getElementById('highlights-list');
  const works = homeData.highlights.map(id => galleryData.works.find(w => w.id === id));
  document.getElementById('highlight-add-btn').disabled = works.length >= MAX_HIGHLIGHTS;

  if (!works.length) {
    list.innerHTML = '<p style="color:var(--ink-f);padding:.5rem 0">Nichts ausgewählt – die Startseite zeigt automatisch die ersten Werke der Galerie.</p>';
    return;
  }
  list.innerHTML = works.map((w, i) => `<div class="work-row">
    <img src="${escHtml(workImagesOf(w)[0] || '')}" alt="" loading="lazy" style="object-position:${escAttr(homeData.focus[w.id] || '50% 50%')}">
    <div class="work-info">
      <div class="work-title">${i + 1}. ${escHtml(w.title)}</div>
      <div class="work-meta">${escHtml(galleryData.styles.find(s => s.id === w.styleId)?.name || '')}</div>
    </div>
    <div class="work-actions">
      <button class="btn-secondary" onclick="openHighlightFocus(${i})" title="Bildausschnitt wählen">Ausschnitt</button>
      <button class="btn-secondary" onclick="moveHighlight(${i}, -1)" ${i === 0 ? 'disabled' : ''} title="Nach vorn">←</button>
      <button class="btn-secondary" onclick="moveHighlight(${i}, 1)" ${i === works.length - 1 ? 'disabled' : ''} title="Nach hinten">→</button>
      <button class="btn-danger"    onclick="setHighlights(homeData.highlights.filter((_, k) => k !== ${i}))">Entfernen</button>
    </div>
  </div>`).join('');
}

async function setHighlights(ids) {
  const previous = homeData.highlights;
  homeData.highlights = ids;
  try {
    await saveHome();
    hideError('home-error');
  } catch (e) {
    homeData.highlights = previous;
    showError('home-error', e.message);
  }
  renderHighlights();
  if (document.getElementById('modal-pick').style.display === 'flex') renderPickGrid();
}

function moveHighlight(i, delta) {
  const ids = [...homeData.highlights];
  [ids[i], ids[i + delta]] = [ids[i + delta], ids[i]];
  setHighlights(ids);
}

function openHighlightPicker(mode = 'highlights') {
  pickMode = mode;
  document.getElementById('pick-title').textContent = mode === 'hero' ? 'Startbild aus der Galerie wählen' : 'Highlights auswählen';
  const sel = document.getElementById('pick-style');
  sel.innerHTML = '<option value="">Alle Stile</option>' +
    galleryData.styles.map(s => `<option value="${escHtml(s.id)}">${escHtml(s.name)}</option>`).join('');
  document.getElementById('modal-pick').style.display = 'flex';
  renderPickGrid();
}

function renderPickGrid() {
  const styleId = document.getElementById('pick-style').value;
  const works   = galleryData.works.filter(w => !styleId || w.styleId === styleId);
  document.getElementById('pick-hint').textContent = pickMode === 'hero'
    ? 'Das angeklickte Werk wird zum Startbild.'
    : `${homeData.highlights.length} von ${MAX_HIGHLIGHTS} ausgewählt – zum Auswählen oder Abwählen anklicken.`;
  document.getElementById('pick-grid').innerHTML = works.map(w => {
    const selected = pickMode === 'hero' ? false : homeData.highlights.includes(w.id);
    return `<button type="button" class="pick-tile${selected ? ' selected' : ''}" onclick="togglePick('${escHtml(w.id)}')">
      <img src="${escHtml(workImagesOf(w)[0] || '')}" alt="" loading="lazy">
      <span>${escHtml(w.title)}</span>
    </button>`;
  }).join('') || '<p style="color:var(--ink-f)">Keine Werke in diesem Stil.</p>';
}

function togglePick(id) {
  if (pickMode === 'hero') return pickHeroWork(id);
  if (homeData.highlights.includes(id)) return setHighlights(homeData.highlights.filter(x => x !== id));
  if (homeData.highlights.length >= MAX_HIGHLIGHTS) return showToast(`Maximal ${MAX_HIGHLIGHTS} Highlights – zuerst eines abwählen.`);
  setHighlights([...homeData.highlights, id]);
}

/* ═══════════════════════════════════════════════════════════════════════
   ANFRAGE-OPTIONEN: was man bei Werken anfragen kann (assets/js/arten.js)
   Standard: galleryData.anfrage, pro Werk: work.anfrage (nur wenn abweichend)
   ═══════════════════════════════════════════════════════════════════════ */
function anfrageFieldsHtml() {
  const AA = window.AnfrageArten;
  const box = (attr, key, name) => `<label class="checkbox-label"><input type="checkbox" ${attr}="${key}"> ${escHtml(name)}</label>`;
  return `<div class="opt-group"><div class="opt-title">Art</div>${AA.ARTEN.map(([k, n]) => box('data-art', k, n)).join('')}</div>
    <div class="opt-group"><div class="opt-title">Druckformate in cm</div>${AA.FORMATE.map(([k, n]) => box('data-format', k, n)).join('')}</div>
    <div class="opt-group"><div class="opt-title">Rahmen</div>${box('data-rahmen', '1', 'Drucke auch mit Rahmen anbieten')}</div>`;
}

function initAnfrageFields() {
  for (const id of ['anfrage-standard-fields', 'w-anfrage-fields', 's-anfrage-fields']) document.getElementById(id).innerHTML = anfrageFieldsHtml();
  fillAnfrageStandard();
}

function setAnfrageFields(root, o) {
  o = o || window.AnfrageArten.STANDARD;
  root.querySelectorAll('[data-art]').forEach(i => { i.checked = (o.arten || []).includes(i.dataset.art); });
  root.querySelectorAll('[data-format]').forEach(i => { i.checked = (o.formate || []).includes(i.dataset.format); });
  root.querySelector('[data-rahmen]').checked = !!o.rahmen;
}

function getAnfrageFields(root) {
  return {
    arten:   [...root.querySelectorAll('[data-art]:checked')].map(i => i.dataset.art),
    formate: [...root.querySelectorAll('[data-format]:checked')].map(i => i.dataset.format),
    rahmen:  root.querySelector('[data-rahmen]').checked,
  };
}

// Ein Druck ohne Format waere nicht bestellbar
const anfrageProblem = o => o.arten.includes('druck') && !o.formate.length ? 'Bitte bei „Druck“ mindestens ein Format ankreuzen (oder „Druck“ abwählen).' : '';

function fillAnfrageStandard() {
  setAnfrageFields(document.getElementById('anfrage-standard-fields'), galleryData.anfrage);
}

async function saveAnfrageStandard() {
  hideError('anfrage-standard-error');
  const o = getAnfrageFields(document.getElementById('anfrage-standard-fields'));
  if (anfrageProblem(o)) { showError('anfrage-standard-error', anfrageProblem(o)); return; }
  galleryData.anfrage = o;
  try {
    await saveGallery();
    showToast('Gespeichert');
  } catch (e) {
    showError('anfrage-standard-error', e.message);
  }
}

// Wahl "wie Standard" / "eigene Auswahl" fuer ein Werk (Praefix w) oder eine Serie (Praefix s)
function toggleOwnAnfrage(p) {
  document.getElementById(p + '-anfrage-fields').style.display = document.getElementById(p + '-anfrage-eigen').checked ? 'block' : 'none';
}

function setOwnAnfrage(p, own, fallback) {
  document.getElementById(p + '-anfrage-' + (own ? 'eigen' : 'standard')).checked = true;
  setAnfrageFields(document.getElementById(p + '-anfrage-fields'), own || fallback);
  toggleOwnAnfrage(p);
}

function readOwnAnfrage(p) {
  return document.getElementById(p + '-anfrage-eigen').checked ? getAnfrageFields(document.getElementById(p + '-anfrage-fields')) : null;
}

// Was gilt ohne eigene Auswahl beim Werk: die Auswahl der Serie, sonst der Standard
const styleAnfrage = styleId => galleryData.styles.find(s => s.id === styleId)?.anfrage;

/* ═══════════════════════════════════════════════════════════════════════
   ANFRAGEN — Admin (api/orders.php): Original, Postkarte, Druck (mit/ohne Rahmen)
   ═══════════════════════════════════════════════════════════════════════ */
const ORDER_STATUS = { neu: 'Neu', bearbeitung: 'In Bearbeitung', erledigt: 'Erledigt' };
let ordersData = [];

async function loadOrders(focusId) {
  hideError('orders-error');
  const res  = await fetch(API.orders).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!data?.ok) { showError('orders-error', data?.error || 'Die Anfragen konnten nicht geladen werden.'); return; }
  ordersData = data.orders;
  renderOrders(focusId);
}

function renderOrders(focusId) {
  const open = ordersData.filter(o => o.status === 'neu').length;
  const badge = document.getElementById('orders-badge');
  badge.textContent = open;
  badge.style.display = open ? 'inline-block' : 'none';

  const list = document.getElementById('orders-list');
  if (!ordersData.length) {
    list.innerHTML = '<p style="color:var(--ink-f);padding:1rem 0">Noch keine Anfragen.</p>';
    return;
  }
  list.innerHTML = ordersData.map(o => {
    const when  = new Date(o.created).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
    const items = (o.items || []).map(it => `<div class="order-item">
      <img src="${escHtml(it.image)}" alt="" loading="lazy">
      <div class="order-item-info">
        <div class="work-title">${escHtml(it.title)}</div>
        <div class="work-meta">${escHtml(it.technique || '')}</div>
      </div>
      <span class="order-kind order-kind-${escHtml(it.kind)}">${it.qty} × ${escHtml(it.label)}${it.kind === 'druck' ? (it.frame ? ', mit Rahmen' : ', ohne Rahmen') : ''}</span>
    </div>`).join('');
    const a = o.address;
    const address = a ? `<div class="order-addr"><strong>Lieferadresse</strong><br>${escHtml(o.name)}<br>${escHtml(a.street)}<br>${escHtml(a.zip)} ${escHtml(a.city)}</div>`
                      : '<div class="order-addr order-addr-none">Keine Adresse angegeben</div>';
    const statusOpts = Object.entries(ORDER_STATUS)
      .map(([k, v]) => `<option value="${k}"${o.status === k ? ' selected' : ''}>${v}</option>`).join('');
    return `<div class="order-card is-${escHtml(o.status)}${o.id === focusId ? ' is-linked' : ''}" id="order-${escHtml(o.id)}">
      <div class="order-head">
        <div>
          <div class="work-title">${escHtml(o.name)} · <a href="mailto:${escHtml(o.email)}">${escHtml(o.email)}</a></div>
          <div class="work-meta">${escHtml(when)}${o.mailFailed ? ' · <span style="color:var(--red)">Benachrichtigungs-Mail ging nicht raus</span>' : ''}</div>
        </div>
        <div class="work-actions">
          <select onchange="setOrderStatus('${escHtml(o.id)}', this.value)" aria-label="Status">${statusOpts}</select>
          <button class="btn-danger" onclick="deleteOrder('${escHtml(o.id)}')">Löschen</button>
        </div>
      </div>
      <div class="order-items">${items}</div>
      ${address}
      ${o.message ? `<div class="order-msg">${escHtml(o.message)}</div>` : ''}
    </div>`;
  }).join('');
  if (focusId) document.getElementById('order-' + focusId)?.scrollIntoView({ block: 'center' });
}

async function orderAction(action, id, extra) {
  const res = await fetch(API.orders + '?action=' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ id, ...extra })
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!data?.ok) { showToast(data?.error || 'Das hat nicht geklappt.'); return false; }
  return true;
}

async function setOrderStatus(id, status) {
  if (await orderAction('status', id, { status })) showToast('Status gespeichert');
  await loadOrders();
}

async function deleteOrder(id) {
  const o = ordersData.find(x => x.id === id);
  if (!confirm(`Anfrage von ${o?.name || 'dieser Person'} wirklich löschen? Das lässt sich nicht rückgängig machen.`)) return;
  if (await orderAction('delete', id)) showToast('Anfrage gelöscht');
  await loadOrders();
}
