'use strict';

// =========================================================================
// 5. UPGRADED ARRAY GEOMETRY & CO-ARRAY RENDERER (with Distance Numbers)
// =========================================================================
function drawLabelPill(ctx, text, x, y, bg, fg, placedBoxes, forceDraw = false) {
    ctx.font = '500 10px Inter, sans-serif';
    const tw = ctx.measureText(text).width;
    const bw = tw + 8;
    const bh = 15;
    const bx = x - bw / 2;
    const by = y - bh / 2;

    if (!forceDraw && placedBoxes) {
        for (const box of placedBoxes) {
            if (bx < box.x + box.w + 2 && bx + bw + 2 > box.x && by < box.y + box.h + 2 && by + bh + 2 > box.y) {
                return false;
            }
        }
    }

    if (placedBoxes) placedBoxes.push({ x: bx, y: by, w: bw, h: bh });
    ctx.fillStyle = bg;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 0.75;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);
    return true;
}

function drawArrowLine(ctx, x1, y1, x2, y2, color, width = 1.2) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

    const ang = Math.atan2(y2 - y1, x2 - x1);
    const head = 5;
    for (const [tx, ty, dir] of [[x1, y1, ang + Math.PI], [x2, y2, ang]]) {
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - head * Math.cos(dir - 0.45), ty - head * Math.sin(dir - 0.45));
        ctx.lineTo(tx - head * Math.cos(dir + 0.45), ty - head * Math.sin(dir + 0.45));
        ctx.closePath();
        ctx.fill();
    }
    ctx.restore();
}

// SPH0641LU4H-1 mechanical spec constants (datasheet §8, in meters)
const SPH_AP_D_M = 0.000325;        // Acoustic port Ø0.325 mm
const SPH_RING_OD_M = 0.001625;     // Port seal ring OD Ø1.625 mm
const SPH_RING_ID_M = 0.001025;     // Port seal ring ID Ø1.025 mm
const SPH_AP_EDGE_M = 0.001040;     // Port center distance from L-end edge
const SPH_PAD_LEN_M = 0.000522;     // Pad extent along L axis
const SPH_PAD_WID_M = 0.000725;     // Pad extent along W axis
const SPH_PAD_INSET_M = 0.000125;   // Pad inset from package edges
const SPH_PAD_ROW_GAP_M = 0.000300; // Gap between pad rows (5/1 vs 4/2)

function drawSph0641Footprint(ctx, mx, my, scale, isCollision, isActive) {
    const pkgW = MIC_PKG_W_M * scale; // L = 3.50 mm along X
    const pkgH = MIC_PKG_H_M * scale; // W = 2.65 mm along Y
    const koW = (MIC_PKG_W_M + 2 * MIC_KEEPOUT_M) * scale;
    const koH = (MIC_PKG_H_M + 2 * MIC_KEEPOUT_M) * scale;
    const portR = 0.5 * MIC_PORT_D_M * scale;

    ctx.save();

    // Baffle Ø3.20 mm acoustic port keepout ring (when large enough to read)
    if (portR >= 4) {
        ctx.strokeStyle = isCollision ? 'rgba(240, 90, 95, 0.55)' : 'rgba(229, 169, 60, 0.28)';
        ctx.lineWidth = 0.9;
        ctx.setLineDash([2.5, 2.5]);
        ctx.beginPath();
        ctx.arc(mx, my, portR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // Package + 0.40 mm keepout envelope (exact box used by boxesOverlap)
    if (koW >= 3) {
        ctx.fillStyle = isCollision ? 'rgba(240, 90, 95, 0.22)' : 'rgba(255, 255, 255, 0.03)';
        ctx.strokeStyle = isCollision ? 'rgba(240, 90, 95, 0.9)' : 'rgba(176, 176, 176, 0.35)';
        ctx.lineWidth = isCollision ? 1.2 : 0.8;
        ctx.setLineDash([2, 2]);
        ctx.fillRect(mx - koW / 2, my - koH / 2, koW, koH);
        ctx.strokeRect(mx - koW / 2, my - koH / 2, koW, koH);
        ctx.setLineDash([]);
    }

    // Actual SPH0641LU4H-1 package body (3.50 × 2.65 mm)
    const drawW = Math.max(pkgW, 2);
    const drawH = Math.max(pkgH, 2);
    ctx.fillStyle = isCollision ? 'rgba(120, 28, 32, 0.88)' : (isActive ? '#343842' : '#1e2128');
    ctx.strokeStyle = isCollision ? '#f05a5f' : (isActive ? '#ffffff' : '#c8cdd5');
    ctx.lineWidth = isActive ? 1.3 : 1;
    ctx.fillRect(mx - drawW / 2, my - drawH / 2, drawW, drawH);
    ctx.strokeRect(mx - drawW / 2, my - drawH / 2, drawW, drawH);

    // Inner datasheet details (pins + sealing ring + AP hole) when zoomed in enough
    if (pkgW >= 12) {
        const left = mx - pkgW / 2;
        const top = my - pkgH / 2;

        // 4× LGA signal/power pads (pins 1, 2, 4, 5) at the -X end (rotated to match horizontal L×W)
        const padW = SPH_PAD_LEN_M * scale;
        const padH = SPH_PAD_WID_M * scale;
        const inset = SPH_PAD_INSET_M * scale;
        const rowGap = SPH_PAD_ROW_GAP_M * scale;
        const xCol1 = left + inset;
        const xCol2 = xCol1 + padW + rowGap;
        const yTopPad = top + inset;
        const yBotPad = top + pkgH - inset - padH;

        ctx.fillStyle = isCollision ? 'rgba(240, 120, 124, 0.55)' : 'rgba(218, 178, 92, 0.65)';
        ctx.fillRect(xCol1, yTopPad, padW, padH); // Pin 5 (VDD)
        ctx.fillRect(xCol1, yBotPad, padW, padH); // Pin 1 (DATA)
        ctx.fillRect(xCol2, yTopPad, padW, padH); // Pin 4 (CLK)
        ctx.fillRect(xCol2, yBotPad, padW, padH); // Pin 2 (SEL)

        // Pin 1 marker dot near corner
        if (pkgW >= 22) {
            ctx.fillStyle = '#f4f4f4';
            ctx.beginPath();
            ctx.arc(xCol1 + padW * 0.25, yBotPad + padH + inset * 0.35, Math.max(1, 0.08e-3 * scale), 0, Math.PI * 2);
            ctx.fill();
        }

        // Acoustic port sealing ring (OD Ø1.625 / ID Ø1.025) at +X end (1.040 mm from edge)
        const apX = mx + (0.5 * MIC_PKG_W_M - SPH_AP_EDGE_M) * scale;
        const apY = my;
        const odR = 0.5 * SPH_RING_OD_M * scale;
        const idR = 0.5 * SPH_RING_ID_M * scale;
        const apR = Math.max(1, 0.5 * SPH_AP_D_M * scale);

        ctx.strokeStyle = isCollision ? 'rgba(240, 120, 124, 0.7)' : 'rgba(218, 178, 92, 0.6)';
        ctx.lineWidth = Math.max(1, odR - idR);
        ctx.beginPath();
        ctx.arc(apX, apY, (odR + idR) / 2, 0, Math.PI * 2);
        ctx.stroke();

        // Acoustic port hole (Ø0.325 mm)
        ctx.fillStyle = '#090a0c';
        ctx.strokeStyle = isCollision ? '#f05a5f' : '#e5a93c';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(apX, apY, apR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }

    ctx.restore();
}

const ARRAY_ZOOM_MIN = 0.5;
const ARRAY_ZOOM_MAX = 10;

function getArrayTransform(w, h, isCoarray) {
    const padL = 46, padR = 16, padT = 18, padB = 28;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    const baseCx = padL + pw / 2;
    const baseCy = padT + ph / 2;
    let rMax = 0;
    for (const m of mics) rMax = Math.max(rMax, Math.hypot(m.x, m.y));
    const extent = isCoarray ? Math.max(dMaxPair.d, state.D) * 1.12 : Math.max(rMax, state.D / 2) * 1.24;
    // Snap to 1-2-5 steps so the array visibly scales with D between zoom jumps.
    const decade = Math.pow(10, Math.floor(Math.log10(Math.max(extent, 1e-3))));
    const maxSpan = decade * ([1, 2, 5, 10].find(s => s * decade >= extent));
    const baseScale = Math.min(pw, ph) / (2 * Math.max(maxSpan, 0.05));
    const scale = baseScale * state.arrayZoom;
    const cx = baseCx - state.arrayPanX * scale;
    const cy = baseCy + state.arrayPanY * scale;
    return { padL, padR, padT, padB, pw, ph, baseCx, baseCy, cx, cy, baseScale, scale, maxSpan };
}

function niceTickStep(target) {
    const safe = Math.max(target, 1e-5);
    const exp = Math.floor(Math.log10(safe));
    const frac = safe / Math.pow(10, exp);
    const nice = frac <= 1.5 ? 1 : (frac <= 3 ? 2 : (frac <= 7 ? 5 : 10));
    return nice * Math.pow(10, exp);
}

function syncArrayZoomUI() {
    const pct = `${Math.round(state.arrayZoom * 100)}%`;
    const el1 = document.getElementById('arrayZoomLevel');
    const el2 = document.getElementById('modalArrayZoomLevel');
    if (el1) el1.textContent = pct;
    if (el2) el2.textContent = pct;
}

function renderArrayViews() {
    syncArrayZoomUI();
    renderArrayInspector('arrayCanvas');
    if (document.getElementById('arrayModal').classList.contains('open')) {
        renderArrayInspector('arrayModalCanvas');
    }
}

function setArrayZoom(nextZoom, anchorPx = null, anchorPy = null, canvasRect = null) {
    const clamped = Math.max(ARRAY_ZOOM_MIN, Math.min(ARRAY_ZOOM_MAX, nextZoom));
    if (Math.abs(clamped - state.arrayZoom) < 1e-4) return;
    if (anchorPx !== null && anchorPy !== null && canvasRect) {
        const isCoarray = state.arrayView === 'coarray';
        const before = getArrayTransform(canvasRect.width, canvasRect.height, isCoarray);
        const wx = (anchorPx - before.cx) / before.scale;
        const wy = (before.cy - anchorPy) / before.scale;
        state.arrayZoom = clamped;
        const newScale = before.baseScale * state.arrayZoom;
        state.arrayPanX = wx - (anchorPx - before.baseCx) / newScale;
        state.arrayPanY = wy - (before.baseCy - anchorPy) / newScale;
    } else {
        state.arrayZoom = clamped;
    }
    renderArrayViews();
}

function resetArrayZoom() {
    state.arrayZoom = 1;
    state.arrayPanX = 0;
    state.arrayPanY = 0;
    renderArrayViews();
}

function renderArrayInspector(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const { ctx, w, h } = prepCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const isCoarray = state.arrayView === 'coarray';
    const tf = getArrayTransform(w, h, isCoarray);
    const { padL, padT, pw, ph, cx, cy, scale } = tf;

    const xToPx = x => cx + x * scale;
    const yToPx = y => cy - y * scale;

    // Axis ticks computed dynamically from the visible span
    const minWorldX = (padL - cx) / scale;
    const maxWorldX = (padL + pw - cx) / scale;
    const minWorldY = (cy - (padT + ph)) / scale;
    const maxWorldY = (cy - padT) / scale;
    const spanX = Math.max(maxWorldX - minWorldX, 1e-4);
    const spanY = Math.max(maxWorldY - minWorldY, 1e-4);
    const tickStep = niceTickStep(Math.max(spanX, spanY) / 4.5);
    const useMm = tickStep < 0.05;
    const fmtTick = val => {
        if (Math.abs(val) < tickStep * 1e-4) return '0';
        if (useMm) {
            const mm = val * 1000;
            return `${Math.abs(mm) < 10 && Math.abs(mm - Math.round(mm)) > 0.05 ? mm.toFixed(1) : mm.toFixed(0)}mm`;
        }
        const cm = val * 100;
        return `${Math.abs(cm - Math.round(cm)) > 0.05 ? cm.toFixed(1) : cm.toFixed(0)}cm`;
    };

    // Calibrated background grid & origin axes (clipped to plot box)
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, pw, ph);
    ctx.clip();

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (cy >= padT && cy <= padT + ph) {
        ctx.moveTo(padL, cy); ctx.lineTo(padL + pw, cy);
    }
    if (cx >= padL && cx <= padL + pw) {
        ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + ph);
    }
    ctx.stroke();

    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeRect(padL, padT, pw, ph);

    ctx.fillStyle = '#9e9e9e';
    ctx.font = '400 10px Inter, sans-serif';
    ctx.textBaseline = 'alphabetic';
    const iMinX = Math.ceil(minWorldX / tickStep);
    const iMaxX = Math.floor(maxWorldX / tickStep);
    for (let k = iMinX; k <= iMaxX; k++) {
        const val = k * tickStep;
        const tx = xToPx(val);
        if (tx >= padL + 10 && tx <= padL + pw - 10) {
            ctx.textAlign = 'center';
            ctx.fillText(fmtTick(val), tx, padT + ph + 15);
        }
    }
    const iMinY = Math.ceil(minWorldY / tickStep);
    const iMaxY = Math.floor(maxWorldY / tickStep);
    for (let k = iMinY; k <= iMaxY; k++) {
        const val = k * tickStep;
        const ty = yToPx(val);
        if (ty >= padT + 8 && ty <= padT + ph - 8) {
            ctx.textAlign = 'right';
            ctx.fillText(fmtTick(val), padL - 5, ty + 3);
        }
    }

    // Clip plot contents to inner box so zoomed views stay crisp
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, pw, ph);
    ctx.clip();

    if (isCoarray) {
        // Concentric distance rings
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.09)';
        ctx.lineWidth = 1;
        for (const frac of [0.25, 0.50, 0.75, 1.0]) {
            const rM = frac * state.D;
            const rPx = rM * scale;
            ctx.beginPath(); ctx.arc(cx, cy, rPx, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = '#9e9e9e';
            ctx.font = '400 9.5px Inter, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(fmtDist(rM), cx + rPx * 0.707 + 3, cy - rPx * 0.707);
        }

        // Spatial aliasing threshold ring (lambda / 2)
        const rHalfPx = metrics.halfLambda * scale;
        if (rHalfPx > 4 && rHalfPx < Math.max(pw, ph) * 2) {
            ctx.strokeStyle = '#e5a93c';
            ctx.lineWidth = 1.25;
            ctx.setLineDash([4, 3]);
            ctx.beginPath(); ctx.arc(cx, cy, rHalfPx, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
            drawLabelPill(ctx, `λ/2 = ${fmtDist(metrics.halfLambda)}`, cx, cy - rHalfPx, '#141414', '#e5a93c', null, true);
        }

        // Co-array points
        const alpha = Math.max(0.16, Math.min(0.6, 14 / mics.length));
        ctx.fillStyle = `rgba(244, 244, 244, ${alpha})`;
        for (let i = 0; i < mics.length; i++) {
            for (let j = 0; j < mics.length; j++) {
                if (i === j) continue;
                const px = xToPx(mics[i].x - mics[j].x);
                const py = yToPx(mics[i].y - mics[j].y);
                ctx.fillRect(px - 1.2, py - 1.2, 2.4, 2.4);
            }
        }
        ctx.restore();
        ctx.restore();
        return;
    }

    // GEOMETRY MODE
    // Aperture reference circle
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, (state.D / 2) * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Ø24 mm camera keep-out at the baffle origin
    ctx.save();
    ctx.strokeStyle = 'rgba(229, 169, 60, 0.7)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, CAMERA_KEEPOUT_R_M * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const placedBoxes = [];
    const isAliased = dMinPair.d > metrics.halfLambda;
    const dMinColor = isAliased ? '#f05a5f' : '#f4f4f4';

    // Aperture D outer dimension arrow
    if (state.showApertureD && mics.length >= 2) {
        const ma = mics[dMaxPair.i], mb = mics[dMaxPair.j];
        const x1 = xToPx(ma.x), y1 = yToPx(ma.y);
        const x2 = xToPx(mb.x), y2 = yToPx(mb.y);
        drawArrowLine(ctx, x1, y1, x2, y2, 'rgba(176, 176, 176, 0.45)', 1);
        drawLabelPill(ctx, `D = ${fmtDist(dMaxPair.d)}`, (x1 + x2) / 2, (y1 + y2) / 2 - 12, '#0a0a0a', '#b0b0b0', placedBoxes, true);
    }

    // Distance overlays
    if (state.distMode === 'nearest') {
        // Draw all nearest-neighbor edges
        for (const e of nnEdges) {
            const isMin = (e.i === dMinPair.i && e.j === dMinPair.j) || (e.i === dMinPair.j && e.j === dMinPair.i);
            const x1 = xToPx(mics[e.i].x), y1 = yToPx(mics[e.i].y);
            const x2 = xToPx(mics[e.j].x), y2 = yToPx(mics[e.j].y);
            ctx.strokeStyle = isMin ? dMinColor : 'rgba(176, 176, 176, 0.35)';
            ctx.lineWidth = isMin ? 1.8 : 1;
            ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        }
        // Always label d_min first
        if (nnEdges.length > 0) {
            const e0 = dMinPair;
            const mx = (xToPx(mics[e0.i].x) + xToPx(mics[e0.j].x)) / 2;
            const my = (yToPx(mics[e0.i].y) + yToPx(mics[e0.j].y)) / 2;
            drawLabelPill(ctx, `d_min ${fmtDist(e0.d)}`, mx, my, '#0a0a0a', dMinColor, placedBoxes, true);
        }
        // Label remaining non-overlapping NN edges
        for (const e of nnEdges) {
            if (e.i === dMinPair.i && e.j === dMinPair.j) continue;
            const mx = (xToPx(mics[e.i].x) + xToPx(mics[e.j].x)) / 2;
            const my = (yToPx(mics[e.i].y) + yToPx(mics[e.j].y)) / 2;
            drawLabelPill(ctx, fmtDist(e.d), mx, my, '#0a0a0a', '#f4f4f4', placedBoxes, false);
        }
    } else if (state.distMode === 'links') {
        const edges = [];
        if (state.topology === 'grid') {
            for (let i = 0; i < mics.length; i++) {
                for (let j = i + 1; j < mics.length; j++) {
                    const dr = Math.abs(mics[i].row - mics[j].row);
                    const dc = Math.abs(mics[i].col - mics[j].col);
                    if ((dr === 1 && dc === 0) || (dr === 0 && dc === 1)) {
                        edges.push({ i, j, d: Math.hypot(mics[i].x - mics[j].x, mics[i].y - mics[j].y), tag: dr === 0 ? 'Δx' : 'Δy' });
                    }
                }
            }
            // Add one diagonal example
            if (mics.length >= 4) {
                const m0 = mics[0];
                const diag = mics.find(m => m.row === m0.row + 1 && m.col === m0.col + 1);
                if (diag) edges.unshift({ i: 0, j: diag.id - 1, d: Math.hypot(m0.x - diag.x, m0.y - diag.y), tag: 'diag' });
            }
        } else if (state.topology === 'ring') {
            for (let i = 0; i < mics.length; i++) {
                const j = (i + 1) % mics.length;
                edges.push({ i, j, d: Math.hypot(mics[i].x - mics[j].x, mics[i].y - mics[j].y), tag: '' });
            }
        } else if (state.topology === 'linear') {
            for (let i = 0; i < mics.length - 1; i++) {
                edges.push({ i, j: i + 1, d: Math.hypot(mics[i].x - mics[i + 1].x, mics[i].y - mics[i + 1].y), tag: '' });
            }
        } else if (state.topology === 'spiral') {
            // Connect along each spiral arm
            for (let i = 0; i < mics.length; i++) {
                for (let j = i + 1; j < mics.length; j++) {
                    if (mics[i].arm === mics[j].arm && Math.abs(mics[i].armIdx - mics[j].armIdx) === 1) {
                        edges.push({ i, j, d: Math.hypot(mics[i].x - mics[j].x, mics[i].y - mics[j].y), tag: '' });
                    }
                }
            }
        } else {
            edges.push(...computeMST());
        }

        for (const e of edges) {
            const x1 = xToPx(mics[e.i].x), y1 = yToPx(mics[e.i].y);
            const x2 = xToPx(mics[e.j].x), y2 = yToPx(mics[e.j].y);
            ctx.strokeStyle = e.tag === 'diag' ? 'rgba(244, 244, 244, 0.6)' : 'rgba(176, 176, 176, 0.42)';
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        }
        for (const e of edges) {
            const mx = (xToPx(mics[e.i].x) + xToPx(mics[e.j].x)) / 2;
            const my = (yToPx(mics[e.i].y) + yToPx(mics[e.j].y)) / 2;
            const lbl = e.tag ? `${e.tag} ${fmtDist(e.d)}` : fmtDist(e.d);
            drawLabelPill(ctx, lbl, mx, my, '#0a0a0a', '#f4f4f4', placedBoxes, false);
        }
    }

    // Hover local distances (3 nearest neighbors)
    if (state.hoverMicIdx >= 0 && state.pinnedMicA < 0) {
        const hMic = mics[state.hoverMicIdx];
        const neighbors = mics
            .map((m, idx) => ({ idx, d: Math.hypot(m.x - hMic.x, m.y - hMic.y) }))
            .filter(o => o.idx !== state.hoverMicIdx)
            .sort((a, b) => a.d - b.d)
            .slice(0, 3);

        const hx = xToPx(hMic.x), hy = yToPx(hMic.y);
        for (const n of neighbors) {
            const nx = xToPx(mics[n.idx].x), ny = yToPx(mics[n.idx].y);
            ctx.strokeStyle = '#f4f4f4';
            ctx.lineWidth = 1.4;
            ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(nx, ny); ctx.stroke();
            drawLabelPill(ctx, fmtDist(n.d), (hx + nx) / 2, (hy + ny) / 2, '#141414', '#f4f4f4', null, true);
        }
    }

    // Pinned Caliper A <-> B
    const targetB = state.pinnedMicB >= 0 ? state.pinnedMicB : (state.hoverMicIdx >= 0 && state.hoverMicIdx !== state.pinnedMicA ? state.hoverMicIdx : -1);
    if (state.pinnedMicA >= 0 && targetB >= 0) {
        const ma = mics[state.pinnedMicA], mb = mics[targetB];
        const x1 = xToPx(ma.x), y1 = yToPx(ma.y);
        const x2 = xToPx(mb.x), y2 = yToPx(mb.y);
        const d = Math.hypot(ma.x - mb.x, ma.y - mb.y);
        drawArrowLine(ctx, x1, y1, x2, y2, '#f4f4f4', 1.8);
        drawLabelPill(ctx, `d = ${fmtDist(d)}`, (x1 + x2) / 2, (y1 + y2) / 2 - 10, '#000000', '#f4f4f4', null, true);
    }

    // Draw microphone dots or true-scale SPH0641LU4H-1 footprints
    for (let i = 0; i < mics.length; i++) {
        const m = mics[i];
        const mx = xToPx(m.x), my = yToPx(m.y);
        const isActive = i === state.hoverMicIdx || i === state.pinnedMicA || i === state.pinnedMicB;
        const rDot = (state.hanning ? 2.6 + 2.4 * m.w : 3.8) + (isActive ? 1.5 : 0);

        // Perturbed position vector if jitter > 0
        if (state.posErrMm > 0) {
            const tx = xToPx(m.tx), ty = yToPx(m.ty);
            ctx.strokeStyle = 'rgba(240, 90, 95, 0.75)';
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(tx, ty); ctx.stroke();
            ctx.fillStyle = '#f05a5f';
            ctx.beginPath(); ctx.arc(tx, ty, 2, 0, Math.PI * 2); ctx.fill();
        }

        if (state.showMicFootprint) {
            drawSph0641Footprint(ctx, mx, my, scale, !!m.collision, isActive);
        } else {
            ctx.fillStyle = m.collision ? '#f05a5f' : (isActive ? '#ffffff' : '#d4d4d4');
            ctx.beginPath(); ctx.arc(mx, my, rDot, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = m.collision ? '#f05a5f' : '#000000';
            ctx.lineWidth = 1.2;
            ctx.stroke();
        }

        if (state.showMicIds && (mics.length <= 36 || state.arrayZoom >= 1.8 || isActive)) {
            const lblOffX = state.showMicFootprint ? Math.max(rDot + 2, 0.5 * MIC_PKG_W_M * scale + 3) : rDot + 2;
            const lblOffY = state.showMicFootprint ? -Math.max(1, 0.5 * MIC_PKG_H_M * scale - 2) : -1;
            ctx.fillStyle = m.collision ? '#f05a5f' : (isActive ? '#ffffff' : '#a3a3a3');
            ctx.font = '400 10px Inter, sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText(String(m.id), mx + lblOffX, my + lblOffY);
        }
    }
    ctx.restore();
}

// =========================================================================
// 6. BASELINE DISTANCE DISTRIBUTION HISTOGRAM
// =========================================================================
function renderHistogram() {
    const canvas = document.getElementById('histCanvas');
    const { ctx, w, h } = prepCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const padL = 12, padR = 12, padT = 12, padB = 22;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    const nBins = 24;
    const bins = new Int32Array(nBins);
    const maxSpan = Math.max(dMaxPair.d, state.D, 0.05);

    for (let i = 0; i < pairDistances.length; i++) {
        const b = Math.min(nBins - 1, Math.floor((pairDistances[i] / maxSpan) * nBins));
        bins[b]++;
    }
    let maxBin = 1;
    for (let i = 0; i < nBins; i++) if (bins[i] > maxBin) maxBin = bins[i];

    const barW = pw / nBins;
    for (let i = 0; i < nBins; i++) {
        const bh = (bins[i] / maxBin) * ph;
        const x = padL + i * barW;
        const binCenter = ((i + 0.5) / nBins) * maxSpan;
        ctx.fillStyle = binCenter <= metrics.halfLambda ? 'rgba(244, 244, 244, 0.72)' : 'rgba(140, 140, 140, 0.35)';
        ctx.fillRect(x + 1, padT + ph - bh, Math.max(1, barW - 2), bh);
    }

    // Vertical dashed marker at lambda / 2
    const lx = padL + (metrics.halfLambda / maxSpan) * pw;
    if (lx >= padL && lx <= padL + pw) {
        ctx.save();
        ctx.strokeStyle = '#e5a93c';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(lx, padT); ctx.lineTo(lx, padT + ph); ctx.stroke();
        ctx.restore();
    }

    // Baseline axis
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.moveTo(padL, padT + ph); ctx.lineTo(padL + pw, padT + ph); ctx.stroke();

    ctx.fillStyle = '#a4a9b3';
    ctx.font = '400 10px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`d_min ${fmtDist(dMinPair.d)}`, padL, padT + ph + 14);
    ctx.textAlign = 'right';
    ctx.fillText(`D ${fmtDist(dMaxPair.d)}`, padL + pw, padT + ph + 14);
}

function renderAll() {
    renderMap();
    renderProfile();
    renderProfileY();
    renderArrayInspector('arrayCanvas');
    if (document.getElementById('arrayModal').classList.contains('open')) {
        renderArrayInspector('arrayModalCanvas');
    }
    renderHistogram();
}
