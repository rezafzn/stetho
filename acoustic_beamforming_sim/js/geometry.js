'use strict';

// =========================================================================
// 1. MICROPHONE ARRAY GEOMETRY & PAIRWISE METRICS
// =========================================================================
function balancedSubset(points, M) {
    if (M >= points.length) return points.slice();
    const chosen = [];
    const used = new Uint8Array(points.length);
    let best = 0, bestR = Infinity;
    for (let i = 0; i < points.length; i++) {
        const r = Math.hypot(points[i].x, points[i].y);
        if (r < bestR) { bestR = r; best = i; }
    }
    chosen.push(points[best]);
    used[best] = 1;
    while (chosen.length < M) {
        let pick = -1, bestScore = -1;
        for (let i = 0; i < points.length; i++) {
            if (used[i]) continue;
            let minD = Infinity;
            for (const c of chosen) {
                minD = Math.min(minD, Math.hypot(points[i].x - c.x, points[i].y - c.y));
            }
            if (minD > bestScore) { bestScore = minD; pick = i; }
        }
        used[pick] = 1;
        chosen.push(points[pick]);
    }
    return chosen;
}

function vogelPoints(M, R, taper) {
    const pts = [];
    const rMin = 0.16 * R;
    for (let i = 0; i < M; i++) {
        const frac = M === 1 ? 0 : i / (M - 1);
        const radial = taper ? Math.pow(frac, 0.72) : Math.sqrt((i + 0.5) / M);
        const r = rMin + (R - rMin) * radial;
        const th = i * GOLDEN_ANGLE;
        pts.push({ x: r * Math.cos(th), y: r * Math.sin(th) });
    }
    return pts;
}

function underbrinkPoints(M, R) {
    const pts = [];
    const nArms = Math.max(5, Math.round(Math.sqrt(M)));
    const rMin = 0.18 * R;
    for (let i = 0; i < M; i++) {
        const arm = i % nArms;
        const ring = Math.floor(i / nArms);
        const nRings = Math.max(1, Math.ceil(M / nArms));
        const frac = nRings === 1 ? 0 : ring / (nRings - 1);
        const r = rMin * Math.pow(R / rMin, frac);
        const theta = (2 * Math.PI * arm) / nArms + 0.85 * Math.log(Math.max(r / rMin, 1e-6));
        pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta), arm, armIdx: ring });
    }
    return pts;
}

function generateArray() {
    const M = state.M;
    const D = state.D;
    const R = D / 2;
    const pts = [];
    let skipRecenter = false;

    if (state.topology === 'soniccam64') {
        const cad = CAD_PORTS_UV_MM.map((p, idx) => ({ x: p[0] * 1e-3, y: p[1] * 1e-3, cadId: idx }));
        pts.push(...balancedSubset(cad, Math.min(M, cad.length)));
        skipRecenter = true;
    } else if (state.topology === 'vogel') {
        pts.push(...vogelPoints(M, R, false));
    } else if (state.topology === 'vogel_tapered') {
        pts.push(...vogelPoints(M, R, true));
    } else if (state.topology === 'underbrink' || state.topology === 'spiral') {
        if (state.topology === 'underbrink') {
            pts.push(...underbrinkPoints(M, R));
        } else {
        const nArms = M >= 35 ? 7 : 5;
        const perArm = Math.ceil(M / nArms);
        let count = 0;
        for (let a = 0; a < nArms && count < M; a++) {
            const baseAngle = (2 * Math.PI * a) / nArms;
            for (let k = 0; k < perArm && count < M; k++) {
                const frac = (k + 0.5) / perArm;
                const r = R * (0.14 + 0.86 * Math.pow(frac, 0.72));
                const theta = baseAngle + 1.85 * Math.log(1 + 3.0 * frac);
                pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta), arm: a, armIdx: k });
                count++;
            }
        }
        }
    } else if (state.topology === 'fermat') {
        for (let i = 0; i < M; i++) {
            const r = R * Math.sqrt((i + 0.5) / M);
            const th = i * GOLDEN_ANGLE;
            pts.push({ x: r * Math.cos(th), y: r * Math.sin(th) });
        }
    } else if (state.topology === 'import') {
        const src = state.importedPts.length ? state.importedPts : CAD_PORTS_UV_MM.map(p => ({ x: p[0] * 1e-3, y: p[1] * 1e-3 }));
        pts.push(...src.slice(0, Math.min(M, src.length, MAX_MICS)));
        skipRecenter = true;
    } else if (state.topology === 'grid') {
        const cols = Math.ceil(Math.sqrt(M));
        const rows = Math.ceil(M / cols);
        let count = 0;
        for (let r = 0; r < rows && count < M; r++) {
            for (let c = 0; c < cols && count < M; c++) {
                const u = cols > 1 ? (c / (cols - 1) - 0.5) * D : 0;
                const v = rows > 1 ? (r / (rows - 1) - 0.5) * D : 0;
                pts.push({ x: u, y: v, row: r, col: c });
                count++;
            }
        }
    } else if (state.topology === 'ring') {
        for (let m = 0; m < M; m++) {
            const th = (2 * Math.PI * m) / M;
            pts.push({ x: R * Math.cos(th), y: R * Math.sin(th) });
        }
    } else if (state.topology === 'linear') {
        for (let m = 0; m < M; m++) {
            const u = M > 1 ? (m / (M - 1) - 0.5) * D : 0;
            pts.push({ x: u, y: 0 });
        }
    } else {
        for (let m = 0; m < M; m++) {
            pts.push({ x: unitRandLayout[m].x * D, y: unitRandLayout[m].y * D });
        }
    }

    // Recenter to phase center except CAD / imported layouts, which keep baffle coordinates.
    if (!skipRecenter) {
        let cx = 0, cy = 0;
        for (const p of pts) { cx += p.x; cy += p.y; }
        cx /= pts.length; cy /= pts.length;
        for (const p of pts) { p.x -= cx; p.y -= cy; }
    } else if (pts.length) {
        // Fixed layouts own their aperture; the D slider is locked to it.
        state.D = 2 * Math.max(...pts.map(p => Math.hypot(p.x, p.y)));
    }
    state.M = pts.length;
    const rShade = state.D / 2;

    const posErrM = state.posErrMm * 1e-3;
    const phaseErrRad = (state.phaseErrDeg * Math.PI) / 180;
    let wSum = 0;

    mics = pts.map((p, idx) => {
        const rNorm = Math.min(1, Math.hypot(p.x, p.y) / (rShade + 1e-9));
        const w = state.hanning ? (0.25 + 0.75 * Math.pow(Math.cos(0.5 * Math.PI * rNorm), 2)) : 1.0;
        wSum += w;
        const err = unitPosErr[idx];
        return {
            id: idx + 1,
            x: p.x,
            y: p.y,
            z: 0,
            arm: p.arm,
            armIdx: p.armIdx,
            row: p.row,
            col: p.col,
            tx: p.x + err.dx * posErrM,
            ty: p.y + err.dy * posErrM,
            tz: err.dz * posErrM,
            dPhi: unitPhaseErr[idx] * phaseErrRad,
            w
        };
    });
    for (const m of mics) m.wNorm = m.w / wSum;

    // Clamp pinned mic indices if M decreased
    if (state.pinnedMicA >= mics.length) state.pinnedMicA = -1;
    if (state.pinnedMicB >= mics.length) state.pinnedMicB = -1;
    if (state.hoverMicIdx >= mics.length) state.hoverMicIdx = -1;

    // Pairwise distances, d_min, d_max, and nearest neighbors
    pairDistances = [];
    let minD = Infinity, maxD = 0;
    let minI = 0, minJ = 1, maxI = 0, maxJ = 1;
    const nMics = mics.length;
    const nnDist = new Float64Array(nMics).fill(Infinity);
    const nnIdx = new Int32Array(nMics).fill(-1);

    for (let i = 0; i < nMics; i++) {
        for (let j = i + 1; j < nMics; j++) {
            const d = Math.hypot(mics[i].x - mics[j].x, mics[i].y - mics[j].y);
            pairDistances.push(d);
            if (d < minD) { minD = d; minI = i; minJ = j; }
            if (d > maxD) { maxD = d; maxI = i; maxJ = j; }
            if (d < nnDist[i]) { nnDist[i] = d; nnIdx[i] = j; }
            if (d < nnDist[j]) { nnDist[j] = d; nnIdx[j] = i; }
        }
    }

    dMinPair = { i: minI, j: minJ, d: isFinite(minD) ? minD : D };
    dMaxPair = { i: maxI, j: maxJ, d: maxD > 0 ? maxD : D };

    let nnSum = 0;
    const edgeSet = new Set();
    nnEdges = [];
    for (let i = 0; i < nMics; i++) {
        nnSum += nnDist[i];
        const j = nnIdx[i];
        if (j >= 0) {
            const a = Math.min(i, j), b = Math.max(i, j);
            const key = `${a}_${b}`;
            if (!edgeSet.has(key)) {
                edgeSet.add(key);
                nnEdges.push({ i: a, j: b, d: nnDist[i] });
            }
        }
    }
    meanNN = nMics > 0 ? nnSum / nMics : 0;
    updateManufacturability();
    nnEdges.sort((a, b) => a.d - b.d);
}

function micKeepoutHalf() {
    return {
        hw: 0.5 * MIC_PKG_W_M + MIC_KEEPOUT_M,
        hh: 0.5 * MIC_PKG_H_M + MIC_KEEPOUT_M
    };
}

function boxesOverlap(a, b) {
    return Math.abs(a.x - b.x) < (a.hw + b.hw) && Math.abs(a.y - b.y) < (a.hh + b.hh);
}

function updateManufacturability() {
    const { hw, hh } = micKeepoutHalf();
    const colliding = new Set();
    let minC2C = Infinity;
    for (let i = 0; i < mics.length; i++) {
        mics[i].collision = false;
        mics[i].cameraHit = Math.hypot(mics[i].x, mics[i].y) < (CAMERA_KEEPOUT_R_M + Math.hypot(hw, hh));
        if (mics[i].cameraHit) colliding.add(i);
        for (let j = i + 1; j < mics.length; j++) {
            const d = Math.hypot(mics[i].x - mics[j].x, mics[i].y - mics[j].y);
            if (d < minC2C) minC2C = d;
            const overlapPkg = boxesOverlap(
                { x: mics[i].x, y: mics[i].y, hw, hh },
                { x: mics[j].x, y: mics[j].y, hw, hh }
            );
            const overlapPort = d < MIC_PORT_D_M;
            if (overlapPkg || overlapPort) {
                colliding.add(i);
                colliding.add(j);
            }
        }
    }
    for (const i of colliding) mics[i].collision = true;
    metrics.minCenterMm = isFinite(minC2C) ? minC2C * 1000 : 0;
    metrics.collisionCount = colliding.size;
    metrics.mfgPass = colliding.size === 0;
}

// Minimum Spanning Tree (Prim's algorithm) for Random sparse Pitch/links mode
function computeMST() {
    const M = mics.length;
    if (M < 2) return [];
    const inTree = new Uint8Array(M);
    const minDist = new Float64Array(M).fill(Infinity);
    const parent = new Int32Array(M).fill(-1);
    minDist[0] = 0;
    const edges = [];

    for (let step = 0; step < M; step++) {
        let u = -1, best = Infinity;
        for (let i = 0; i < M; i++) {
            if (!inTree[i] && minDist[i] < best) { best = minDist[i]; u = i; }
        }
        if (u < 0) break;
        inTree[u] = 1;
        if (parent[u] >= 0) {
            edges.push({ i: parent[u], j: u, d: minDist[u] });
        }
        for (let v = 0; v < M; v++) {
            if (!inTree[v]) {
                const d = Math.hypot(mics[u].x - mics[v].x, mics[u].y - mics[v].y);
                if (d < minDist[v]) { minDist[v] = d; parent[v] = u; }
            }
        }
    }
    return edges.sort((a, b) => a.d - b.d);
}
