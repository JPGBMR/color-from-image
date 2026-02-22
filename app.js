'use strict';

/* ─── State ──────────────────────────────────────────────── */
const state = {
  colours:  [],   // [{ rgb: [r,g,b], hex: '#RRGGBB', lum: n }]
  imageURL: null,
};

/* ─── DOM refs ───────────────────────────────────────────── */
const dropZone    = document.getElementById('drop-zone');
const fileInput   = document.getElementById('file-input');
const result      = document.getElementById('result');
const imgPreview  = document.getElementById('image-preview');
const palette     = document.getElementById('palette');
const errorBanner = document.getElementById('error-banner');

/* ─── Algorithm ──────────────────────────────────────────── */

// Median Cut colour quantisation — verbatim from Elena's spec (E-009)
function medianCut(pixels, depth) {
  if (depth === 0 || pixels.length === 0) {
    const n   = pixels.length || 1;
    const avg = pixels.reduce(
      (a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]],
      [0, 0, 0]
    );
    return [avg.map(v => Math.round(v / n))];
  }

  const ranges = [0, 1, 2].map(ch => {
    const vals = pixels.map(p => p[ch]);
    return Math.max(...vals) - Math.min(...vals);
  });
  const ch = ranges.indexOf(Math.max(...ranges));

  pixels.sort((a, b) => a[ch] - b[ch]);
  const mid = pixels.length >> 1;

  return [
    ...medianCut(pixels.slice(0, mid), depth - 1),
    ...medianCut(pixels.slice(mid),    depth - 1),
  ];
}
// Call: medianCut(pixels, 3) → 8 dominant colours

function getPixels(data) {
  const pixels = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue; // skip transparent
    pixels.push([data[i], data[i + 1], data[i + 2]]);
  }
  return pixels;
}

function toHex([r, g, b]) {
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function luminance([r, g, b]) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function extractPalette(imageData) {
  const pixels  = getPixels(imageData);
  const colours = medianCut(pixels, 3);
  return colours
    .map(c => ({ rgb: c, hex: toHex(c), lum: luminance(c) }))
    .sort((a, b) => b.lum - a.lum); // light to dark
}

/* ─── Export functions ───────────────────────────────────── */

// Colombo fix: exportCSS must wrap in :root {} — Elena's version was missing wrapper
function exportCSS(colours) {
  const vars = colours.map((c, i) => `  --color-${i + 1}: ${c.hex};`).join('\n');
  return `:root {\n${vars}\n}`;
}

function exportJSON(colours) {
  return JSON.stringify(colours.map(c => c.hex), null, 2);
}

function exportPNG(colours) {
  const W = 80, H = 120, LABEL = 20;
  const canvas  = document.createElement('canvas');
  canvas.width  = W * colours.length;
  canvas.height = H + LABEL;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  colours.forEach((c, i) => {
    ctx.fillStyle = c.hex;
    ctx.fillRect(i * W, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.font      = '11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(c.hex, i * W + W / 2, H + 14);
  });

  canvas.toBlob(blob => {
    const a    = document.createElement('a');
    a.href     = URL.createObjectURL(blob);
    a.download = 'palette.png';
    a.click();
    URL.revokeObjectURL(a.href);
  });
}

/* ─── Copy utility ───────────────────────────────────────── */
function flashCopy(btn, originalText = 'Copy') {
  btn.textContent = '✓ Copied';
  btn.disabled    = true;
  setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 1500);
}

/* ─── Render ─────────────────────────────────────────────── */
function renderPalette() {
  palette.innerHTML = state.colours.map((c, i) => `
    <div class="swatch" style="--c: ${c.hex}" role="listitem">
      <div class="swatch-color"></div>
      <div class="swatch-info">
        <span class="swatch-hex">${c.hex}</span>
        <span class="swatch-rgb">rgb(${c.rgb[0]},${c.rgb[1]},${c.rgb[2]})</span>
      </div>
      <button class="swatch-copy" data-hex="${c.hex}" aria-label="Copy ${c.hex}" type="button">Copy</button>
    </div>`).join('');

  // Attach per-swatch copy
  palette.querySelectorAll('.swatch-copy').forEach(btn => {
    btn.addEventListener('click', () => {
      navigator.clipboard.writeText(btn.dataset.hex).catch(() => {});
      flashCopy(btn);
    });
  });
}

/* ─── File handler ───────────────────────────────────────── */
function handleFile(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) return;
  if (file.size > 20 * 1024 * 1024) {
    showError('File too large. Max 20 MB.');
    return;
  }

  // Revoke previous object URL
  if (state.imageURL) {
    URL.revokeObjectURL(state.imageURL);
    state.imageURL = null;
  }

  errorBanner.hidden = true;

  const url = URL.createObjectURL(file);
  const img = new Image();

  img.onload = () => {
    // Sample at 100×100 for performance
    const SIZE   = 100;
    const canvas = document.createElement('canvas');
    canvas.width  = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, SIZE, SIZE);

    const imageData  = ctx.getImageData(0, 0, SIZE, SIZE).data;
    state.colours    = extractPalette(imageData);
    state.imageURL   = url;

    imgPreview.src   = url;
    dropZone.hidden  = true;
    result.hidden    = false;
    renderPalette();
  };

  img.onerror = () => {
    URL.revokeObjectURL(url);
    showError('Could not read image. Try another file.');
  };

  img.src = url;
}

function showError(msg) {
  dropZone.hidden  = false;
  result.hidden    = true;
  errorBanner.textContent = msg;
  errorBanner.hidden      = false;
}

/* ─── Reset ──────────────────────────────────────────────── */
function reset() {
  if (state.imageURL) {
    URL.revokeObjectURL(state.imageURL);
    state.imageURL = null;
  }
  state.colours   = [];
  imgPreview.src  = '';
  result.hidden   = true;
  dropZone.hidden = false;
  errorBanner.hidden = true;
  fileInput.value = '';
}

/* ─── Init ───────────────────────────────────────────────── */
function init() {
  // Drop zone click → file picker
  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') fileInput.click();
  });

  // File input
  fileInput.addEventListener('change', () => {
    if (fileInput.files[0]) handleFile(fileInput.files[0]);
  });

  // Drag and drop
  dropZone.addEventListener('dragover', e => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', e => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    handleFile(e.dataTransfer.files[0]);
  });

  // Export buttons
  document.getElementById('copy-css').addEventListener('click', function () {
    navigator.clipboard.writeText(exportCSS(state.colours)).catch(() => {});
    flashCopy(this, 'Copy CSS Variables');
  });

  document.getElementById('copy-json').addEventListener('click', function () {
    navigator.clipboard.writeText(exportJSON(state.colours)).catch(() => {});
    flashCopy(this, 'Copy JSON');
  });

  document.getElementById('export-png').addEventListener('click', () => {
    exportPNG(state.colours);
  });

  document.getElementById('reset-btn').addEventListener('click', reset);
}

init();
