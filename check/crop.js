/* Crop, rotate and brighten a photo. openCropper(blob, { ratio }) -> Promise<Blob | null>  (null = cancelled).
   Self-contained: brings its own styles and markup, and keeps clear of the iPhone status bar and home bar. */
function openCropper(blob, opts) {
  return new Promise(async (done) => {
    let bmp;
    try { bmp = await createImageBitmap(blob); } catch { return done(null); }
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), MIN = 0.12;
    // `work` is the whole photo at working size, already turned the way you want it.
    let work = document.createElement('canvas');
    const k0 = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    work.width = Math.max(1, Math.round(bmp.width * k0)); work.height = Math.max(1, Math.round(bmp.height * k0));
    work.getContext('2d').drawImage(bmp, 0, 0, work.width, work.height);
    if (bmp.close) bmp.close();
    let crop = { x: 0, y: 0, w: 1, h: 1 }, ratio = 0, bright = 1, drag = null;

    if (!document.getElementById('cropcss')) {
      const st = document.createElement('style'); st.id = 'cropcss';
      st.textContent = `.cropper{position:fixed;inset:0;z-index:90;background:#0d0c0c;color:#F3F1EC;display:flex;flex-direction:column;font:600 14px Manrope,system-ui,sans-serif;-webkit-user-select:none;user-select:none}
.cropper button{font:inherit;color:inherit;background:#1E1D1D;border:1px solid #3a3838;border-radius:0;min-height:44px;padding:0 14px;cursor:pointer}
.cr-top{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:calc(10px + env(safe-area-inset-top,0px)) max(12px,env(safe-area-inset-right,0px)) 10px max(12px,env(safe-area-inset-left,0px))}
.cr-top b{font:400 18px Anton,Impact,sans-serif;letter-spacing:.04em;text-transform:uppercase}
.cropper .cr-go{background:#CEFF00;border-color:#CEFF00;color:#141313;font-weight:800}
.cr-stage{flex:1;min-height:0;display:grid;place-items:center;padding:8px 12px;overflow:hidden}
.cr-fit{position:relative;overflow:hidden;touch-action:none}
.cr-fit canvas{display:block;width:100%;height:100%}
.cr-box{position:absolute;border:2px solid #F3F1EC;box-shadow:0 0 0 4000px rgba(0,0,0,.62);cursor:move}
.cr-box i{position:absolute;width:34px;height:34px}
.cr-box i::after{content:"";position:absolute;inset:0;border:0 solid #CEFF00}
.cr-box i[data-h=nw]{left:0;top:0;cursor:nwse-resize}.cr-box i[data-h=nw]::after{border-width:5px 0 0 5px}
.cr-box i[data-h=ne]{right:0;top:0;cursor:nesw-resize}.cr-box i[data-h=ne]::after{border-width:5px 5px 0 0}
.cr-box i[data-h=sw]{left:0;bottom:0;cursor:nesw-resize}.cr-box i[data-h=sw]::after{border-width:0 0 5px 5px}
.cr-box i[data-h=se]{right:0;bottom:0;cursor:nwse-resize}.cr-box i[data-h=se]::after{border-width:0 5px 5px 0}
.cr-bar{display:flex;flex-direction:column;gap:10px;padding:10px max(12px,env(safe-area-inset-right,0px)) calc(12px + env(safe-area-inset-bottom,0px)) max(12px,env(safe-area-inset-left,0px));background:#141313;border-top:1px solid #2f2d2d}
.cr-chips{display:flex;gap:6px;flex-wrap:wrap}
.cr-chips button{flex:1;font:700 11px "JetBrains Mono",ui-monospace,monospace;letter-spacing:.05em;text-transform:uppercase;padding:0 8px;white-space:nowrap}
.cr-chips button[aria-pressed=true]{background:#F3F1EC;color:#1E1D1D;border-color:#F3F1EC}
.cr-br{display:flex;align-items:center;gap:10px;font:700 11px "JetBrains Mono",ui-monospace,monospace;letter-spacing:.05em;text-transform:uppercase;color:#AEACAE}
.cr-br input{flex:1;accent-color:#CEFF00;height:32px}`;
      document.head.appendChild(st);
    }
    const el = document.createElement('div');
    el.className = 'cropper'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Edit photo');
    el.innerHTML = `<div class="cr-top"><button type="button" data-cr="cancel">Cancel</button><b>Edit photo</b><button type="button" data-cr="save" class="cr-go">Save</button></div>
<div class="cr-stage"><div class="cr-fit"><canvas></canvas><div class="cr-box"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div></div>
<div class="cr-bar"><div class="cr-chips"><button type="button" data-ar="0">Free</button><button type="button" data-ar="1">Square</button><button type="button" data-ar="0.8">4:5</button><button type="button" data-cr="rot">Rotate</button><button type="button" data-cr="reset">Reset</button></div>
<label class="cr-br">Brightness<input type="range" min="60" max="160" value="100" aria-label="Brightness"></label></div>`;
    document.body.appendChild(el);
    const stage = el.querySelector('.cr-stage'), fit = el.querySelector('.cr-fit'), view = fit.querySelector('canvas'), box = fit.querySelector('.cr-box'), slider = el.querySelector('input');

    function place() {
      box.style.left = crop.x * 100 + '%'; box.style.top = crop.y * 100 + '%';
      box.style.width = crop.w * 100 + '%'; box.style.height = crop.h * 100 + '%';
    }
    function layout() {
      const r = stage.getBoundingClientRect(), W = r.width - 24, H = r.height - 16;
      const k = Math.min(W / work.width, H / work.height);
      fit.style.width = Math.max(40, Math.floor(work.width * k)) + 'px'; fit.style.height = Math.max(40, Math.floor(work.height * k)) + 'px';
      const p = Math.min(1, 1400 / Math.max(work.width, work.height));
      view.width = Math.round(work.width * p); view.height = Math.round(work.height * p);
      view.getContext('2d').drawImage(work, 0, 0, view.width, view.height);
      view.style.filter = bright === 1 ? '' : `brightness(${bright})`;
      place();
    }
    // The biggest box of that shape that fits, centred. 0 = any shape (the whole photo).
    function setRatio(r) {
      ratio = r;
      el.querySelectorAll('[data-ar]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.ar) === r)));
      let w = 1, h = 1;
      if (r) { h = work.width / (r * work.height); if (h > 1) { h = 1; w = r * work.height / work.width; } }
      crop = { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
      place();
    }
    function rotate() {
      const c = document.createElement('canvas'); c.width = work.height; c.height = work.width;
      const g = c.getContext('2d'); g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(work, 0, 0);
      work = c; layout(); setRatio(ratio);
    }
    function finish(out) {
      removeEventListener('resize', layout); removeEventListener('keydown', onKey);
      el.remove(); done(out);
    }
    function save() {
      const sx = Math.round(crop.x * work.width), sy = Math.round(crop.y * work.height);
      const sw = Math.max(1, Math.round(crop.w * work.width)), sh = Math.max(1, Math.round(crop.h * work.height));
      const k = Math.min(1, 1600 / Math.max(sw, sh));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(work, sx, sy, sw, sh, 0, 0, c.width, c.height);
      if (bright !== 1) { // same maths as the preview's brightness()
        const d = g.getImageData(0, 0, c.width, c.height), a = d.data;
        for (let i = 0; i < a.length; i += 4) { a[i] *= bright; a[i + 1] *= bright; a[i + 2] *= bright; }
        g.putImageData(d, 0, 0);
      }
      c.toBlob((b) => finish(b), 'image/jpeg', 0.9);
    }
    const onKey = (e) => { if (e.key === 'Escape') finish(null); };

    fit.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.cr-box')) return;
      e.preventDefault();
      try { fit.setPointerCapture(e.pointerId); } catch { /* fine without */ }
      drag = { h: e.target.dataset.h || 'move', px: e.clientX, py: e.clientY, c: { ...crop }, r: fit.getBoundingClientRect() };
    });
    fit.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = (e.clientX - drag.px) / drag.r.width, dy = (e.clientY - drag.py) / drag.r.height, c = drag.c, hd = drag.h;
      if (hd === 'move') { crop = { ...c, x: clamp(c.x + dx, 0, 1 - c.w), y: clamp(c.y + dy, 0, 1 - c.h) }; place(); return; }
      const west = hd.includes('w'), north = hd.includes('n');
      let x0 = c.x, y0 = c.y, x1 = c.x + c.w, y1 = c.y + c.h;
      if (west) x0 = clamp(x0 + dx, 0, x1 - MIN); else x1 = clamp(x1 + dx, x0 + MIN, 1);
      if (north) y0 = clamp(y0 + dy, 0, y1 - MIN); else y1 = clamp(y1 + dy, y0 + MIN, 1);
      if (ratio) { // locked shape: height follows width, pinned at the corner opposite the one you're dragging
        let w = x1 - x0, h = w * work.width / (ratio * work.height);
        const room = north ? y1 : 1 - y0;
        if (h > room) { h = room; w = h * ratio * work.height / work.width; }
        if (west) x0 = x1 - w; else x1 = x0 + w;
        if (north) y0 = y1 - h; else y1 = y0 + h;
      }
      crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; place();
    });
    const drop = () => { drag = null; };
    fit.addEventListener('pointerup', drop); fit.addEventListener('pointercancel', drop);
    slider.addEventListener('input', () => { bright = Number(slider.value) / 100; view.style.filter = bright === 1 ? '' : `brightness(${bright})`; });
    el.addEventListener('click', (e) => {
      const ar = e.target.closest('[data-ar]');
      if (ar) return setRatio(Number(ar.dataset.ar));
      const act = e.target.closest('[data-cr]')?.dataset.cr;
      if (act === 'cancel') finish(null);
      else if (act === 'save') save();
      else if (act === 'rot') rotate();
      else if (act === 'reset') { bright = 1; slider.value = 100; view.style.filter = ''; setRatio(0); }
    });
    addEventListener('resize', layout); addEventListener('keydown', onKey);
    layout(); setRatio(opts && opts.ratio ? opts.ratio : 0);
  });
}

export { openCropper };
