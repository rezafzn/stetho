'use strict';

// =========================================================================
// 3. COLORMAP & CANVAS UTILITIES
// =========================================================================
function infernoRGB(t) {
    t = Math.max(0, Math.min(1, t));
    const r = Math.round(255 * Math.min(1, Math.max(0, 0.01 + 1.65 * Math.pow(t, 0.78))));
    const g = Math.round(255 * Math.min(1, Math.max(0, Math.pow(Math.max(0, t - 0.18) / 0.82, 1.45))));
    const b = Math.round(255 * Math.min(1, Math.max(0, Math.sin(t * Math.PI * 0.92) * 0.62 + (t > 0.8 ? (t - 0.8) * 4.2 : 0))));
    return [r, g, b];
}

function prepCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(10, Math.round(rect.width * dpr));
    const h = Math.max(10, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
}

// Shared horizontal padding so 2D Map and 1D Profile align pixel-for-pixel
const PLOT_PAD = { left: 50, right: 58, top: 20, bottom: 26 };

const offXY = document.createElement('canvas');
offXY.width = XY_N; offXY.height = XY_N;
const offXYCtx = offXY.getContext('2d');
const offXYImg = offXYCtx.createImageData(XY_N, XY_N);

const offXZ = document.createElement('canvas');
offXZ.width = XZ_NX; offXZ.height = XZ_NZ;
const offXZCtx = offXZ.getContext('2d');
const offXZImg = offXZCtx.createImageData(XZ_NX, XZ_NZ);

// =========================================================================
// 4. RENDER 2D ACOUSTIC MAP & 1D PROFILE
// =========================================================================
function renderMap() {
    const canvas = document.getElementById('mapCanvas');
    const { ctx, w, h } = prepCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const px0 = PLOT_PAD.left;
    const py0 = PLOT_PAD.top;
    const pw = w - PLOT_PAD.left - PLOT_PAD.right;
    const ph = h - PLOT_PAD.top - PLOT_PAD.bottom;
    const range = Math.max(1, mapMaxDb - mapMinDb);

    if (state.viewMode === 'xy') {
        const d = offXYImg.data;
        for (let i = 0; i < XY_N * XY_N; i++) {
            const [r, g, b] = infernoRGB((xyGrid[i] - mapMinDb) / range);
            const o = i * 4;
            d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
        }
        offXYCtx.putImageData(offXYImg, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(offXY, px0, py0, pw, ph);
    } else {
        const d = offXZImg.data;
        for (let i = 0; i < XZ_NX * XZ_NZ; i++) {
            const [r, g, b] = infernoRGB((xzGrid[i] - mapMinDb) / range);
            const o = i * 4;
            d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
        }
        offXZCtx.putImageData(offXZImg, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(offXZ, px0, py0, pw, ph);
    }

    // Grid hairlines
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
        const gx = px0 + (i / 4) * pw;
        const gy = py0 + (i / 4) * ph;
        ctx.beginPath(); ctx.moveTo(gx, py0); ctx.lineTo(gx, py0 + ph); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(px0, gy); ctx.lineTo(px0 + pw, gy); ctx.stroke();
    }

    const halfW = state.scanWidth / 2;
    const xToPx = x => px0 + ((x + halfW) / state.scanWidth) * pw;
    const yToPx = y => py0 + ((halfW - y) / state.scanWidth) * ph;
    const { zMin, zMax } = getZBounds();
    const zToPx = z => py0 + ((zMax - z) / (zMax - zMin)) * ph;

    // Subtle pressurized can outline (66 mm dia x 150 mm tall) in Can Leak preset
    if (state.canOverlay && state.viewMode === 'xy') {
        const canW = state.canDiameter, canH = state.canHeight;
        const xL = xToPx(-canW / 2), xR = xToPx(canW / 2);
        const yT = yToPx(canH / 2), yB = yToPx(-canH / 2);
        ctx.save();
        ctx.strokeStyle = 'rgba(76, 195, 138, 0.72)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(xL, yT, xR - xL, yB - yT);
        ctx.fillStyle = 'rgba(76, 195, 138, 0.9)';
        ctx.font = '500 9.5px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`Can Ø${(canW * 1000).toFixed(0)}×${(canH * 1000).toFixed(0)} mm`, (xL + xR) / 2, yT - 5);
        ctx.restore();
    }

    // Reflective wall line
    if (state.wallEnabled) {
        const wx = xToPx(WALL_X);
        if (wx >= px0 && wx <= px0 + pw) {
            ctx.save();
            ctx.strokeStyle = '#f05a5f';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([5, 4]);
            ctx.beginPath(); ctx.moveTo(wx, py0); ctx.lineTo(wx, py0 + ph); ctx.stroke();
            ctx.fillStyle = '#f05a5f';
            ctx.font = '500 10px Inter, sans-serif';
            ctx.fillText('Wall', wx - 28, py0 + 13);
            ctx.restore();
        }
    }

    // Active profile slice lines (horizontal + vertical crosshair)
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    const cutY = state.viewMode === 'xy' ? yToPx(state.sliceY) : zToPx(state.z);
    const cutX = xToPx(state.sliceX);
    ctx.beginPath(); ctx.moveTo(px0, cutY); ctx.lineTo(px0 + pw, cutY); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cutX, py0); ctx.lineTo(cutX, py0 + ph); ctx.stroke();
    // Synchronized cursor crosshair lines
    const curPx = xToPx(state.cursorX);
    const curPy = state.viewMode === 'xy' ? yToPx(state.cursorY) : zToPx(state.cursorY);
    ctx.strokeStyle = 'rgba(244, 244, 244, 0.32)';
    if (curPx >= px0 && curPx <= px0 + pw) {
        ctx.beginPath(); ctx.moveTo(curPx, py0); ctx.lineTo(curPx, py0 + ph); ctx.stroke();
    }
    if (curPy >= py0 && curPy <= py0 + ph) {
        ctx.beginPath(); ctx.moveTo(px0, curPy); ctx.lineTo(px0 + pw, curPy); ctx.stroke();
    }
    ctx.restore();

    // Source markers
    const zSrc = Math.max(0.15, state.z + state.dz);
    state.sources.forEach((s, idx) => {
        const sx = xToPx(s.x);
        const sy = state.viewMode === 'xy' ? yToPx(s.y) : zToPx(zSrc);
        ctx.save();
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(sx, sy, 6, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = idx === 0 ? '#ffffff' : '#d4d4d4';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(sx, sy, 6, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#000000';
        ctx.font = '500 10px Inter, sans-serif';
        ctx.fillText(`S${idx + 1}`, sx + 9, sy - 5);
        ctx.fillStyle = '#f4f4f4';
        ctx.fillText(`S${idx + 1}`, sx + 8, sy - 6);

        if (state.wallEnabled) {
            const gx = xToPx(2 * WALL_X - s.x);
            if (gx >= px0 && gx <= px0 + pw) {
                ctx.strokeStyle = '#e5484d';
                ctx.setLineDash([2, 2]);
                ctx.beginPath(); ctx.arc(gx, sy, 5.5, 0, Math.PI * 2); ctx.stroke();
                ctx.fillStyle = '#e5484d';
                ctx.fillText(`G${idx + 1}`, gx + 8, sy - 6);
            }
        }
        ctx.restore();
    });

    // Plot border
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px0, py0, pw, ph);

    // Axis ticks
    ctx.fillStyle = '#a4a9b3';
    ctx.font = '400 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i <= 4; i++) {
        const val = -halfW + (i / 4) * state.scanWidth;
        ctx.fillText(fmtAxisTick(val), px0 + (i / 4) * pw, py0 + ph + 15);
    }

    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
        const val = state.viewMode === 'xy'
            ? halfW - (i / 4) * state.scanWidth
            : zMax - (i / 4) * (zMax - zMin);
        ctx.fillText(state.viewMode === 'xy' ? fmtAxisTick(val) : `${val.toFixed(1)}m`, px0 - 6, py0 + (i / 4) * ph + 3);
    }

    // Vertical calibrated colorbar
    const cbX = px0 + pw + 12;
    const cbW = 10;
    for (let y = 0; y < ph; y++) {
        const [r, g, b] = infernoRGB(1 - y / ph);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(cbX, py0 + y, cbW, 1.5);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.strokeRect(cbX, py0, cbW, ph);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#a4a9b3';
    ctx.fillText(`${mapMaxDb.toFixed(0)}`, cbX + cbW + 5, py0 + 8);
    ctx.fillText(`${((mapMaxDb + mapMinDb) / 2).toFixed(0)}`, cbX + cbW + 5, py0 + ph / 2 + 3);
    ctx.fillText(`${mapMinDb.toFixed(0)}`, cbX + cbW + 5, py0 + ph);
    ctx.fillStyle = '#8a8f9a';
    ctx.fillText('dB', cbX, py0 - 6);
}

function renderProfile() {
    const canvas = document.getElementById('profileCanvas');
    const { ctx, w, h } = prepCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const px0 = PLOT_PAD.left;
    const py0 = 22;
    const pw = w - PLOT_PAD.left - PLOT_PAD.right;
    const ph = h - py0 - PLOT_PAD.bottom;

    const { grid, nx, row } = getActiveProfileRow();
    const halfW = state.scanWidth / 2;
    const xToPx = x => px0 + ((x + halfW) / state.scanWidth) * pw;
    const dbToPy = db => {
        const t = (db - mapMinDb) / Math.max(1, mapMaxDb - mapMinDb);
        return py0 + (1 - Math.max(0, Math.min(1, t))) * ph;
    };

    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
        const gx = px0 + (i / 4) * pw;
        ctx.beginPath(); ctx.moveTo(gx, py0); ctx.lineTo(gx, py0 + ph); ctx.stroke();
    }
    for (let i = 1; i < 3; i++) {
        const gy = py0 + (i / 3) * ph;
        ctx.beginPath(); ctx.moveTo(px0, gy); ctx.lineTo(px0 + pw, gy); ctx.stroke();
    }

    // MSR sidelobe threshold dashed line
    const mslLineDb = mapMaxDb + metrics.mslDb;
    if (mslLineDb > mapMinDb && mslLineDb < mapMaxDb - 1) {
        const my = dbToPy(mslLineDb);
        ctx.save();
        ctx.strokeStyle = 'rgba(240, 90, 95, 0.55)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(px0, my); ctx.lineTo(px0 + pw, my); ctx.stroke();
        ctx.fillStyle = '#f05a5f';
        ctx.font = '400 10px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('MSR', px0 + pw + 6, my + 3);
        ctx.restore();
    }

    // -3 dB Rayleigh beamwidth span indicator
    let maxVal = -1e9, maxIdx = 0;
    for (let ix = 0; ix < nx; ix++) {
        const v = grid[row * nx + ix];
        if (v > maxVal) { maxVal = v; maxIdx = ix; }
    }
    const db3 = maxVal - 3.0;
    if (db3 > mapMinDb) {
        let l = maxIdx, r = maxIdx;
        while (l > 0 && grid[row * nx + l] > db3) l--;
        while (r < nx - 1 && grid[row * nx + r] > db3) r++;
        const lx = px0 + (l / (nx - 1)) * pw;
        const rx = px0 + (r / (nx - 1)) * pw;
        const y3 = dbToPy(db3);
        ctx.save();
        ctx.strokeStyle = 'rgba(76, 195, 138, 0.7)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(lx, y3); ctx.lineTo(rx, y3); ctx.stroke();
        ctx.fillStyle = '#4cc38a';
        ctx.font = '400 10px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('-3 dB', px0 + pw + 6, y3 + 3);
        ctx.restore();
    }

    // Profile curve
    ctx.beginPath();
    for (let ix = 0; ix < nx; ix++) {
        const px = px0 + (ix / (nx - 1)) * pw;
        const py = dbToPy(grid[row * nx + ix]);
        if (ix === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#f4f4f4';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Synchronized cursor crosshair
    const curPx = xToPx(state.cursorX);
    if (curPx >= px0 && curPx <= px0 + pw) {
        ctx.save();
        ctx.strokeStyle = 'rgba(244, 244, 244, 0.35)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(curPx, py0); ctx.lineTo(curPx, py0 + ph); ctx.stroke();
        ctx.restore();
    }

    // Border & labels
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.strokeRect(px0, py0, pw, ph);

    ctx.fillStyle = '#a4a9b3';
    ctx.font = '400 10px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${mapMaxDb.toFixed(0)}`, px0 - 6, py0 + 8);
    ctx.fillText(`${mapMinDb.toFixed(0)}`, px0 - 6, py0 + ph);

    ctx.textAlign = 'center';
    for (let i = 0; i <= 4; i++) {
        const val = -halfW + (i / 4) * state.scanWidth;
        ctx.fillText(fmtAxisTick(val), px0 + (i / 4) * pw, py0 + ph + 15);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f2f3f5';
    ctx.font = '500 11px Inter, sans-serif';
    const cutTitle = state.viewMode === 'xy'
        ? `Profile [dB] at y = ${fmtCoord(state.sliceY)} · Peak ${maxVal.toFixed(1)} dB`
        : `Profile [dB] at z = ${state.z.toFixed(2)} m · Peak ${maxVal.toFixed(1)} dB`;
    ctx.fillText(cutTitle, px0, 14);
}

function renderProfileY() {
    const canvas = document.getElementById('profileYCanvas');
    if (!canvas) return;
    const { ctx, w, h } = prepCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const px0 = 12;
    const py0 = PLOT_PAD.top;
    const pw = w - 24;
    const ph = h - PLOT_PAD.top - PLOT_PAD.bottom;

    const { grid, nx, ny, col, isDepth } = getActiveProfileCol();
    const halfW = state.scanWidth / 2;
    const { zMin, zMax } = getZBounds();
    const dbToPx = db => {
        const t = (db - mapMinDb) / Math.max(1, mapMaxDb - mapMinDb);
        return px0 + Math.max(0, Math.min(1, t)) * pw;
    };
    const yToPy = val => isDepth
        ? py0 + ((zMax - val) / (zMax - zMin)) * ph
        : py0 + ((halfW - val) / state.scanWidth) * ph;

    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
        const gy = py0 + (i / 4) * ph;
        ctx.beginPath(); ctx.moveTo(px0, gy); ctx.lineTo(px0 + pw, gy); ctx.stroke();
    }
    for (let i = 1; i < 3; i++) {
        const gx = px0 + (i / 3) * pw;
        ctx.beginPath(); ctx.moveTo(gx, py0); ctx.lineTo(gx, py0 + ph); ctx.stroke();
    }

    // MSR sidelobe threshold dashed line
    const mslLineDb = mapMaxDb + metrics.mslDb;
    if (mslLineDb > mapMinDb && mslLineDb < mapMaxDb - 1) {
        const mx = dbToPx(mslLineDb);
        ctx.save();
        ctx.strokeStyle = 'rgba(240, 90, 95, 0.55)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(mx, py0); ctx.lineTo(mx, py0 + ph); ctx.stroke();
        ctx.restore();
    }

    // -3 dB span indicator along Y/Z
    let maxVal = -1e9, maxIy = 0;
    for (let iy = 0; iy < ny; iy++) {
        const v = grid[iy * nx + col];
        if (v > maxVal) { maxVal = v; maxIy = iy; }
    }
    const db3 = maxVal - 3.0;
    if (db3 > mapMinDb) {
        let t = maxIy, b = maxIy;
        while (t > 0 && grid[t * nx + col] > db3) t--;
        while (b < ny - 1 && grid[b * nx + col] > db3) b++;
        const ty = py0 + (t / (ny - 1)) * ph;
        const by = py0 + (b / (ny - 1)) * ph;
        const x3 = dbToPx(db3);
        ctx.save();
        ctx.strokeStyle = 'rgba(76, 195, 138, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(x3, ty); ctx.lineTo(x3, by); ctx.stroke();
        ctx.restore();
    }

    // Y/Z Profile curve
    ctx.beginPath();
    for (let iy = 0; iy < ny; iy++) {
        const py = py0 + (iy / (ny - 1)) * ph;
        const px = dbToPx(grid[iy * nx + col]);
        if (iy === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#f4f4f4';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Synchronized horizontal cursor line
    const curPy = yToPy(state.cursorY);
    if (curPy >= py0 && curPy <= py0 + ph) {
        ctx.save();
        ctx.strokeStyle = 'rgba(244, 244, 244, 0.35)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(px0, curPy); ctx.lineTo(px0 + pw, curPy); ctx.stroke();
        ctx.restore();
    }

    // Border & axis labels
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.strokeRect(px0, py0, pw, ph);

    ctx.fillStyle = '#a4a9b3';
    ctx.font = '400 10px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${mapMinDb.toFixed(0)}`, px0, py0 + ph + 15);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8a8f9a';
    ctx.fillText('dB', px0 + pw / 2, py0 + ph + 15);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#a4a9b3';
    ctx.fillText(`${mapMaxDb.toFixed(0)}`, px0 + pw, py0 + ph + 15);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f2f3f5';
    ctx.font = '500 10.5px Inter, sans-serif';
    ctx.fillText(`${isDepth ? 'Z' : 'Y'} [dB] · ${maxVal.toFixed(1)}`, px0, 13);
}
