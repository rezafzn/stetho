'use strict';

// =========================================================================
// 2. PHYSICS ENGINE: 3D SPHERICAL-WAVE CSM, DAS, DR, CLEAN
// =========================================================================
function buildCSM(k) {
    const M = mics.length;
    const zSrc = Math.max(0.15, state.z + state.dz);
    const baseLevel = 80.0;
    const cRe = new Float64Array(M * M);
    const cIm = new Float64Array(M * M);

    const pRe = new Float64Array(M);
    const pIm = new Float64Array(M);
    let maxSignalPow = 0;

    for (const s of state.sources) {
        const amp = Math.pow(10, (baseLevel + s.relDb) / 20);
        pRe.fill(0);
        pIm.fill(0);

        for (let m = 0; m < M; m++) {
            const mic = mics[m];
            const r = Math.hypot(s.x - mic.tx, s.y - mic.ty, zSrc - mic.tz);
            const mag = (amp * state.z) / Math.max(r, 1e-4);
            const ph = -k * r + mic.dPhi;
            pRe[m] += mag * Math.cos(ph);
            pIm[m] += mag * Math.sin(ph);

            if (state.wallEnabled) {
                const gx = 2 * WALL_X - s.x;
                const rg = Math.hypot(gx - mic.tx, s.y - mic.ty, zSrc - mic.tz);
                const magG = (amp * state.wallR * state.z) / Math.max(rg, 1e-4);
                const phG = -k * rg + mic.dPhi;
                pRe[m] += magG * Math.cos(phG);
                pIm[m] += magG * Math.sin(phG);
            }
        }

        let avgP = 0;
        for (let m = 0; m < M; m++) avgP += pRe[m] * pRe[m] + pIm[m] * pIm[m];
        avgP /= M;
        if (avgP > maxSignalPow) maxSignalPow = avgP;

        // C += p * p^H
        for (let i = 0; i < M; i++) {
            const ri = pRe[i], ii = pIm[i];
            const rowOff = i * M;
            for (let j = 0; j < M; j++) {
                cRe[rowOff + j] += ri * pRe[j] + ii * pIm[j];
                cIm[rowOff + j] += ii * pRe[j] - ri * pIm[j];
            }
        }
    }

    // Add uncorrelated white sensor noise to CSM diagonal
    const noiseVar = maxSignalPow * Math.pow(10, -state.snrDb / 10);
    for (let i = 0; i < M; i++) {
        cRe[i * M + i] += noiseVar;
    }

    // Diagonal Removal (DR)
    const useDR = state.algo === 'dr' || state.algo === 'clean';
    if (useDR) {
        const scale = 1.0 / Math.max(0.1, 1.0 - 1.0 / M);
        for (let i = 0; i < M; i++) {
            for (let j = 0; j < M; j++) {
                const idx = i * M + j;
                if (i === j) {
                    cRe[idx] = 0;
                    cIm[idx] = 0;
                } else {
                    cRe[idx] *= scale;
                    cIm[idx] *= scale;
                }
            }
        }
    }

    return { cRe, cIm };
}

// Evaluate g^H * C * g at focus point (px, py, pz)
const steerRe = new Float64Array(MAX_MICS);
const steerIm = new Float64Array(MAX_MICS);

// Unit-norm near-field steering: a_m = w_m exp(-j k r) / r, g = a / ||a||.
// The previous r / z magnitude grew monotonically with depth and pinned XZ peaks to the far edge.
function fillUnitNormSteering(px, py, pz, k) {
    const M = mics.length;
    let n2 = 0;
    for (let m = 0; m < M; m++) {
        const mic = mics[m];
        const r = Math.max(Math.hypot(px - mic.x, py - mic.y, pz - mic.z), 1e-4);
        const mag = mic.wNorm / r;
        const ph = -k * r;
        steerRe[m] = mag * Math.cos(ph);
        steerIm[m] = mag * Math.sin(ph);
        n2 += mag * mag;
    }
    const inv = 1.0 / Math.sqrt(Math.max(n2, 1e-20));
    for (let m = 0; m < M; m++) {
        steerRe[m] *= inv;
        steerIm[m] *= inv;
    }
}

function evalCSMPower(px, py, pz, k, cRe, cIm) {
    const M = mics.length;
    fillUnitNormSteering(px, py, pz, k);

    let sum = 0;
    for (let i = 0; i < M; i++) {
        const giRe = steerRe[i], giIm = steerIm[i];
        const rowOff = i * M;
        // Diagonal term
        sum += (giRe * giRe + giIm * giIm) * cRe[rowOff + i];
        // Upper triangle (Hermitian symmetry)
        for (let j = i + 1; j < M; j++) {
            const gjRe = steerRe[j], gjIm = steerIm[j];
            const cr = cRe[rowOff + j], ci = cIm[rowOff + j];
            // 2 * Re( g_i^* * C_ij * g_j )
            const tRe = cr * gjRe - ci * gjIm;
            const tIm = cr * gjIm + ci * gjRe;
            sum += 2.0 * (giRe * tRe + giIm * tIm);
        }
    }
    return Math.max(sum, 1e-10);
}

// Fast rank-1 PSF evaluation for a unit source at (sx, sy, z)
function evalUnitPSF(px, py, pz, k, pRe, pIm, useDR) {
    const M = mics.length;
    fillUnitNormSteering(px, py, pz, k);
    let sumRe = 0, sumIm = 0, diagSum = 0;
    for (let m = 0; m < M; m++) {
        const gRe = steerRe[m], gIm = steerIm[m];
        // g^H p = (gRe - j gIm) (pRe + j pIm)
        sumRe += gRe * pRe[m] + gIm * pIm[m];
        sumIm += gRe * pIm[m] - gIm * pRe[m];
        if (useDR) diagSum += (gRe * gRe + gIm * gIm) * (pRe[m] * pRe[m] + pIm[m] * pIm[m]);
    }
    const full = sumRe * sumRe + sumIm * sumIm;
    if (useDR) {
        const scale = 1.0 / Math.max(0.1, 1.0 - 1.0 / M);
        return Math.max(0, (full - diagSum) * scale);
    }
    return full;
}

function fillUnitSourcePressure(sx, sy, sz, k, pRe, pIm) {
    const M = mics.length;
    for (let m = 0; m < M; m++) {
        const r = Math.max(Math.hypot(sx - mics[m].x, sy - mics[m].y, sz - mics[m].z), 1e-4);
        const mag = 1.0 / r;
        pRe[m] = mag * Math.cos(-k * r);
        pIm[m] = mag * Math.sin(-k * r);
    }
}

function computePSFMetrics(k) {
    const M = mics.length;
    const z = state.z;
    const halfW = state.scanWidth / 2;
    const pRe = new Float64Array(M);
    const pIm = new Float64Array(M);
    fillUnitSourcePressure(0, 0, z, k, pRe, pIm);

    const raw = new Float32Array(XY_N * XY_N);
    let maxP = 0;
    for (let iy = 0; iy < XY_N; iy++) {
        const py = halfW - (iy / (XY_N - 1)) * state.scanWidth;
        for (let ix = 0; ix < XY_N; ix++) {
            const px = -halfW + (ix / (XY_N - 1)) * state.scanWidth;
            const p = evalUnitPSF(px, py, z, k, pRe, pIm, false);
            raw[iy * XY_N + ix] = p;
            if (p > maxP) maxP = p;
        }
    }

    const excl = Math.max(0.75 * metrics.rayleigh, (state.scanWidth / XY_N) * 2.5);
    let maxSideDb = -50;
    for (let iy = 0; iy < XY_N; iy++) {
        const py = halfW - (iy / (XY_N - 1)) * state.scanWidth;
        for (let ix = 0; ix < XY_N; ix++) {
            const px = -halfW + (ix / (XY_N - 1)) * state.scanWidth;
            const idx = iy * XY_N + ix;
            const db = 10 * Math.log10(Math.max(raw[idx] / maxP, 1e-8));
            psfGrid[idx] = db;
            const dist = state.topology === 'linear' ? Math.abs(px) : Math.hypot(px, py);
            if (dist > excl && db > maxSideDb) maxSideDb = db;
        }
    }
    metrics.mslDb = maxSideDb;
    metrics.msrDb = -maxSideDb;
}

function runCLEAN(dirtyPower, k, opts) {
    const nx = opts.nx;
    const ny = opts.ny;
    const M = mics.length;
    const res = new Float32Array(dirtyPower);
    const clean = new Float32Array(nx * ny);

    let gMax = 0;
    for (let i = 0; i < res.length; i++) if (res[i] > gMax) gMax = res[i];
    const stopThresh = gMax * Math.pow(10, -state.dynRange / 10);

    const sigma = Math.max(state.scanWidth / 44, 0.20 * metrics.rayleigh);
    const inv2Sig2 = 1.0 / (2 * sigma * sigma);
    const pRe = new Float64Array(M);
    const pIm = new Float64Array(M);

    for (let iter = 0; iter < state.cleanIter; iter++) {
        let maxIdx = 0, maxVal = -1;
        for (let i = 0; i < res.length; i++) {
            if (res[i] > maxVal) { maxVal = res[i]; maxIdx = i; }
        }
        if (maxVal <= stopThresh) break;

        const peakIy = Math.floor(maxIdx / nx);
        const peakIx = maxIdx % nx;
        const src = opts.coord(peakIx, peakIy);
        fillUnitSourcePressure(src.x, src.y, src.z, k, pRe, pIm);

        const gainPow = state.cleanGain * maxVal;
        for (let iy = 0; iy < ny; iy++) {
            for (let ix = 0; ix < nx; ix++) {
                const q = opts.coord(ix, iy);
                const idx = iy * nx + ix;
                const psfVal = evalUnitPSF(q.x, q.y, q.z, k, pRe, pIm, true);
                res[idx] -= gainPow * psfVal;
                const d2 = opts.dist2(q, src);
                if (d2 < 12 * sigma * sigma) {
                    clean[idx] += gainPow * Math.exp(-d2 * inv2Sig2);
                }
            }
        }
    }

    const out = new Float32Array(nx * ny);
    for (let i = 0; i < out.length; i++) {
        out[i] = Math.max(clean[i] + Math.max(0, res[i]), 1e-10);
    }
    return out;
}

function xyCleanOpts() {
    const halfW = state.scanWidth / 2;
    return {
        nx: XY_N,
        ny: XY_N,
        coord: (ix, iy) => ({
            x: -halfW + (ix / (XY_N - 1)) * state.scanWidth,
            y: halfW - (iy / (XY_N - 1)) * state.scanWidth,
            z: state.z
        }),
        dist2: (q, src) => {
            const dx = q.x - src.x, dy = q.y - src.y;
            return dx * dx + dy * dy;
        }
    };
}

function xzCleanOpts() {
    const halfW = state.scanWidth / 2;
    const { zMin, zMax } = getZBounds();
    return {
        nx: XZ_NX,
        ny: XZ_NZ,
        coord: (ix, iz) => ({
            x: -halfW + (ix / (XZ_NX - 1)) * state.scanWidth,
            y: state.sliceY,
            z: zMax - (iz / (XZ_NZ - 1)) * (zMax - zMin)
        }),
        dist2: (q, src) => {
            const dx = q.x - src.x, dz = q.z - src.z;
            return dx * dx + dz * dz;
        }
    };
}

function applyNyquistGuard() {
    const nyquist = 0.5 * state.fsHz;
    metrics.nyquistHz = nyquist;
    metrics.nyquistClamped = false;
    if (state.freq > nyquist) {
        state.freq = nyquist;
        metrics.nyquistClamped = true;
        const valFreq = document.getElementById('valFreq');
        const rngFreq = document.getElementById('rngFreq');
        if (valFreq) valFreq.textContent = fmtFreq(state.freq);
        if (rngFreq) rngFreq.value = Math.log10(state.freq).toFixed(3);
    }
}

function syncSliderVisual(el) {
    const min = parseFloat(el.min);
    const max = parseFloat(el.max);
    const val = parseFloat(el.value);
    const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    el.style.setProperty('--pct', `${pct}%`);
}

function syncAllSliders() {
    document.querySelectorAll('input[type="range"]').forEach(syncSliderVisual);
}

function runSimulation() {
    syncAllSliders();
    generateArray();
    applyNyquistGuard();

    const lambda = C_SOUND / state.freq;
    const k = (2 * Math.PI) / lambda;
    metrics.lambda = lambda;
    metrics.halfLambda = lambda / 2;
    metrics.rayleigh = (1.22 * lambda * state.z) / state.D;
    metrics.fAlias = C_SOUND / (2 * Math.max(dMinPair.d, 1e-4));

    let underCount = 0;
    for (let i = 0; i < pairDistances.length; i++) {
        if (pairDistances[i] <= metrics.halfLambda) underCount++;
    }
    metrics.pairsUnderHalfLambda = underCount;

    computePSFMetrics(k);
    const { cRe, cIm } = buildCSM(k);
    const halfW = state.scanWidth / 2;

    if (state.viewMode === 'xy') {
        const rawPow = new Float32Array(XY_N * XY_N);
        for (let iy = 0; iy < XY_N; iy++) {
            const py = halfW - (iy / (XY_N - 1)) * state.scanWidth;
            for (let ix = 0; ix < XY_N; ix++) {
                const px = -halfW + (ix / (XY_N - 1)) * state.scanWidth;
                rawPow[iy * XY_N + ix] = evalCSMPower(px, py, state.z, k, cRe, cIm);
            }
        }
        const finalPow = state.algo === 'clean' ? runCLEAN(rawPow, k, xyCleanOpts()) : rawPow;
        let maxDb = -1e9;
        for (let i = 0; i < finalPow.length; i++) {
            const db = 10 * Math.log10(finalPow[i]);
            xyGrid[i] = db;
            if (db > maxDb) maxDb = db;
        }
        mapMaxDb = maxDb;
        mapMinDb = maxDb - state.dynRange;
        metrics.mapMsrDb = computeMapMSR(xyGrid, XY_N, XY_N);
    } else {
        const { zMin, zMax } = getZBounds();
        const rawPow = new Float32Array(XZ_NX * XZ_NZ);
        for (let iz = 0; iz < XZ_NZ; iz++) {
            const pz = zMax - (iz / (XZ_NZ - 1)) * (zMax - zMin);
            for (let ix = 0; ix < XZ_NX; ix++) {
                const px = -halfW + (ix / (XZ_NX - 1)) * state.scanWidth;
                rawPow[iz * XZ_NX + ix] = evalCSMPower(px, state.sliceY, pz, k, cRe, cIm);
            }
        }
        const finalPow = state.algo === 'clean' ? runCLEAN(rawPow, k, xzCleanOpts()) : rawPow;
        let maxDb = -1e9;
        for (let i = 0; i < finalPow.length; i++) {
            const db = 10 * Math.log10(finalPow[i]);
            xzGrid[i] = db;
            if (db > maxDb) maxDb = db;
        }
        mapMaxDb = maxDb;
        mapMinDb = maxDb - state.dynRange;
        metrics.mapMsrDb = computeMapMSR(xzGrid, XZ_NX, XZ_NZ);
    }

    measureProfileBW();
    updateTelemetry();
    renderAll();
}

function getActiveProfileRow() {
    const halfW = state.scanWidth / 2;
    if (state.viewMode === 'xz') {
        const { zMin, zMax } = getZBounds();
        const frac = (zMax - state.z) / (zMax - zMin);
        const iz = Math.max(0, Math.min(XZ_NZ - 1, Math.round(frac * (XZ_NZ - 1))));
        return { grid: xzGrid, nx: XZ_NX, row: iz };
    }
    const frac = (halfW - state.sliceY) / state.scanWidth;
    const iy = Math.max(0, Math.min(XY_N - 1, Math.round(frac * (XY_N - 1))));
    return { grid: xyGrid, nx: XY_N, row: iy };
}

function getActiveProfileCol() {
    const halfW = state.scanWidth / 2;
    const frac = (state.sliceX + halfW) / state.scanWidth;
    if (state.viewMode === 'xz') {
        const ix = Math.max(0, Math.min(XZ_NX - 1, Math.round(frac * (XZ_NX - 1))));
        return { grid: xzGrid, nx: XZ_NX, ny: XZ_NZ, col: ix, isDepth: true };
    }
    const ix = Math.max(0, Math.min(XY_N - 1, Math.round(frac * (XY_N - 1))));
    return { grid: xyGrid, nx: XY_N, ny: XY_N, col: ix, isDepth: false };
}

function interpMinus3dBWidth(values, spacing) {
    let maxIdx = 0, maxVal = -1e9;
    for (let i = 0; i < values.length; i++) {
        if (values[i] > maxVal) { maxVal = values[i]; maxIdx = i; }
    }
    const thresh = maxVal - 3.0;
    let left = maxIdx;
    while (left > 0 && values[left] > thresh) left--;
    let right = maxIdx;
    while (right < values.length - 1 && values[right] > thresh) right++;
    let leftPos = left;
    if (left < maxIdx && values[left] <= thresh && values[left + 1] !== values[left]) {
        leftPos = left + (thresh - values[left]) / (values[left + 1] - values[left]);
    }
    let rightPos = right;
    if (right > maxIdx && values[right] <= thresh && values[right - 1] !== values[right]) {
        rightPos = (right - 1) + (thresh - values[right - 1]) / (values[right] - values[right - 1]);
    }
    return Math.max(spacing, (rightPos - leftPos) * spacing);
}

function computeMapMSR(grid, nx, ny) {
    let peak = -1e9, peakIdx = 0;
    for (let i = 0; i < grid.length; i++) {
        if (grid[i] > peak) { peak = grid[i]; peakIdx = i; }
    }
    const pi = peakIdx % nx;
    const pj = Math.floor(peakIdx / nx);
    const excl = Math.max(2, Math.round(0.75 * metrics.rayleigh / (state.scanWidth / Math.max(nx - 1, 1))));
    let side = -1e9;
    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            if (Math.abs(i - pi) <= excl && Math.abs(j - pj) <= excl) continue;
            const v = grid[j * nx + i];
            if (v > side) side = v;
        }
    }
    return side > -1e9 ? peak - side : NaN;
}

function measureProfileBW() {
    const { grid, nx, row } = getActiveProfileRow();
    const rowVals = new Float32Array(nx);
    for (let ix = 0; ix < nx; ix++) rowVals[ix] = grid[row * nx + ix];
    const dx = state.scanWidth / (nx - 1);
    metrics.measBw3dB = interpMinus3dBWidth(rowVals, dx);

    const colData = getActiveProfileCol();
    const colVals = new Float32Array(colData.ny);
    for (let iy = 0; iy < colData.ny; iy++) colVals[iy] = colData.grid[iy * colData.nx + colData.col];
    const { zMin, zMax } = getZBounds();
    const dy = (colData.isDepth ? (zMax - zMin) : state.scanWidth) / (colData.ny - 1);
    metrics.measBwY3dB = interpMinus3dBWidth(colVals, dy);

    const cxEl = document.getElementById('cornerSliceX');
    const cyEl = document.getElementById('cornerSliceY');
    const bwEl = document.getElementById('cornerBwY');
    if (cxEl) cxEl.textContent = `x = ${fmtCoord(state.sliceX)}`;
    if (cyEl) cyEl.textContent = state.viewMode === 'xz' ? `z = ${state.z.toFixed(2)} m` : `y = ${fmtCoord(state.sliceY)}`;
    if (bwEl) bwEl.textContent = `${state.viewMode === 'xz' ? 'Δz' : 'Δy'} -3dB: ${fmtDist(metrics.measBwY3dB)}`;
}
