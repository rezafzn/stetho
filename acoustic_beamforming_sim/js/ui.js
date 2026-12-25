'use strict';

// =========================================================================
// 7. TELEMETRY & CALIPER STATUS UPDATES
// =========================================================================
function updateCaliperStrip() {
    const textEl = document.getElementById('caliperStrip');
    const modalEl = document.getElementById('modalCaliperStrip');
    let html = '<span>Click a mic to pin reference A, hover B to measure</span>';

    if (state.arrayView === 'coarray') {
        if (state.hoverCoarray) {
            const fEq = C_SOUND / (2 * Math.max(state.hoverCoarray.d, 1e-4));
            html = `<span>Baseline |Δx| = <strong>${fmtDist(state.hoverCoarray.d)}</strong> · f_alias eq = ${fmtFreq(fEq)}</span>`;
        } else {
            html = '<span>Hover co-array to inspect baseline distance |Δx|</span>';
        }
    } else if (state.pinnedMicA >= 0) {
        const ma = mics[state.pinnedMicA];
        const idxB = state.pinnedMicB >= 0 ? state.pinnedMicB : (state.hoverMicIdx >= 0 && state.hoverMicIdx !== state.pinnedMicA ? state.hoverMicIdx : -1);
        if (idxB >= 0) {
            const mb = mics[idxB];
            const dx = mb.x - ma.x, dy = mb.y - ma.y;
            const d = Math.hypot(dx, dy);
            const ratio = d / metrics.halfLambda;
            html = `<span><strong>M${ma.id} ↔ M${mb.id}:</strong> d = <strong>${fmtDist(d)}</strong> (${fmtDist(Math.abs(dx))}, ${fmtDist(Math.abs(dy))}) · ${ratio.toFixed(2)}× λ/2</span>`;
        } else {
            html = `<span>Pinned <strong>M${ma.id}</strong> (${fmtDist(ma.x)}, ${fmtDist(ma.y)}) · hover or click another mic</span>`;
        }
    } else if (state.hoverMicIdx >= 0) {
        const m = mics[state.hoverMicIdx];
        html = `<span><strong>M${m.id}</strong>: x = ${fmtDist(m.x)}, y = ${fmtDist(m.y)} · showing 3 nearest neighbors</span>`;
    }

    textEl.innerHTML = html;
    modalEl.innerHTML = html;
}

function updateTelemetry() {
    document.getElementById('viewportTitle').textContent = state.viewMode === 'xy'
        ? `XY front acoustic map (z = ${state.z.toFixed(2)} m)`
        : `XZ depth slice (y = ${state.sliceY.toFixed(2)} m)`;

    document.getElementById('teleLambda').textContent = fmtDist(metrics.lambda);
    document.getElementById('teleHalfLambda').textContent = `λ/2 = ${fmtDist(metrics.halfLambda)}`;
    document.getElementById('teleRayleigh').textContent = fmtDist(metrics.rayleigh);
    document.getElementById('teleMeasBw').textContent = `Measured -3 dB: ${fmtDist(metrics.measBw3dB)}`;
    document.getElementById('teleMSR').textContent = Number.isFinite(metrics.mapMsrDb) ? `${metrics.mapMsrDb.toFixed(1)} dB` : '— (main lobe fills map)';

    const fixedLayout = state.topology === 'soniccam64' || state.topology === 'import';
    const rngD = document.getElementById('rngD');
    rngD.disabled = fixedLayout;
    rngD.title = fixedLayout ? 'Fixed by the selected layout; choose a parametric topology to change D' : '';
    rngD.value = state.D;
    syncSliderVisual(rngD);
    document.getElementById('valD').textContent = `${state.D.toFixed(fixedLayout ? 3 : 2)} m${fixedLayout ? ' (layout)' : ''}`;
    document.getElementById('teleMSL').textContent = `${state.algo === 'das' ? 'DAS' : state.algo === 'clean' ? 'CLEAN' : 'DAS+DR'} map MSR · PSF MSL: ${metrics.mslDb.toFixed(1)} dB`;
    document.getElementById('teleFalias').textContent = fmtFreq(metrics.fAlias);

    const lossEl = document.getElementById('canLeakLossNote');
    if (lossEl) {
        const alphaDbPerM = 1.3 * Math.pow(state.freq / 40000, 1.5);
        const lossDb = alphaDbPerM * state.z;
        lossEl.textContent = `At z = ${state.z.toFixed(2)} m: α·z ≈ ${lossDb.toFixed(2)} dB (${fmtFreq(state.freq)})`;
    }

    const dot = document.getElementById('teleAliasDot');
    const stateTxt = document.getElementById('teleAliasState');
    const nyquist = 0.5 * state.fsHz;
    if (metrics.nyquistClamped) {
        dot.className = 'status-dot dot-bad';
        stateTxt.textContent = `Clamped to Nyquist ${fmtFreq(nyquist)} (${fmtFreq(state.fsHz)})`;
    } else if (state.freq > nyquist + 1e-6) {
        dot.className = 'status-dot dot-bad';
        stateTxt.textContent = `Above Nyquist (${fmtFreq(nyquist)} at ${fmtFreq(state.fsHz)})`;
    } else if (state.freq <= metrics.fAlias) {
        dot.className = 'status-dot dot-ok';
        stateTxt.textContent = 'Nominal (f ≤ f_alias)';
    } else if (state.topology === 'grid' || state.topology === 'linear') {
        dot.className = 'status-dot dot-bad';
        stateTxt.textContent = 'Aliased (grating lobes)';
    } else {
        dot.className = 'status-dot dot-warn';
        stateTxt.textContent = 'Above f_alias (sparse)';
    }

    // Geometry readout cards
    document.getElementById('geomDmin').textContent = fmtDist(dMinPair.d);
    document.getElementById('geomDminRatio').textContent = `${(dMinPair.d / metrics.halfLambda).toFixed(2)}× λ/2`;
    const mfgEl = document.getElementById('mfgBadge');
    if (mfgEl) {
        mfgEl.textContent = metrics.mfgPass
            ? `PASS · min c-c ${metrics.minCenterMm.toFixed(2)} mm`
            : `COLLISION · ${metrics.collisionCount} mics · min c-c ${metrics.minCenterMm.toFixed(2)} mm`;
        mfgEl.classList.toggle('bad', !metrics.mfgPass);
    }
    document.getElementById('geomMeanNN').textContent = fmtDist(meanNN);
    document.getElementById('geomMeanNNSub').textContent = `Across ${state.M} mics`;
    document.getElementById('geomDmax').textContent = fmtDist(dMaxPair.d);
    document.getElementById('geomDmaxSub').textContent = `Nominal D = ${state.D.toFixed(2)} m`;
    document.getElementById('geomPairs').textContent = String(pairDistances.length);
    document.getElementById('geomPairsUnder').textContent = `${metrics.pairsUnderHalfLambda} pairs ≤ λ/2`;
    document.getElementById('histLambdaLabel').textContent = `λ/2 = ${fmtDist(metrics.halfLambda)}`;
    document.getElementById('denseHint').textContent = state.M > 20 ? 'Hover mic for all local distances' : 'Click mic to pin caliper';

    // Analogy modal live values
    document.getElementById('anD').textContent = `${state.D.toFixed(2)} m`;
    document.getElementById('anLambda').textContent = fmtDist(metrics.lambda);
    document.getElementById('anZ').textContent = `${state.z.toFixed(2)} m`;
    document.getElementById('anRayleigh').textContent = fmtDist(metrics.rayleigh);

    updateCaliperStrip();
}

// =========================================================================
// 8. SOURCES, PRESETS & EVENT BINDINGS
// =========================================================================
function syncSourcesFromMode() {
    if (state.sourceMode === 'single') {
        state.sources = [{ x: 0.0, y: 0.0, relDb: 0.0 }];
    } else {
        const half = state.dualSpacing / 2;
        state.sources = [
            { x: -half, y: 0.0, relDb: 0.0 },
            { x: half, y: 0.0, relDb: state.src2Level }
        ];
    }
    state.sliceX = 0.0;
    state.sliceY = 0.0;
}

function syncControlsUI() {
    document.getElementById('selTopology').value = state.topology;
    document.getElementById('selFs').value = String(state.fsHz);
    document.getElementById('rngM').value = state.M;
    document.getElementById('valM').textContent = state.M;
    document.getElementById('rngD').value = state.D;
    document.getElementById('valD').textContent = `${state.D.toFixed(2)} m`;
    document.getElementById('chkHanning').checked = state.hanning;

    document.getElementById('rngFreq').value = Math.log10(state.freq).toFixed(3);
    document.getElementById('valFreq').textContent = fmtFreq(state.freq);
    document.getElementById('rngZ').value = state.z;
    document.getElementById('valZ').textContent = `${state.z.toFixed(2)} m`;
    document.getElementById('rngDz').value = state.dz;
    document.getElementById('valDz').textContent = `${state.dz.toFixed(2)} m`;
    document.getElementById('rngDyn').value = state.dynRange;
    document.getElementById('valDyn').textContent = `${state.dynRange} dB`;

    document.querySelectorAll('[data-srcmode]').forEach(b => b.classList.toggle('active', b.dataset.srcmode === state.sourceMode));
    document.getElementById('dualControls').style.display = state.sourceMode === 'dual' ? 'flex' : 'none';
    document.getElementById('rngDualSpacing').value = state.dualSpacing;
    document.getElementById('valDualSpacing').textContent = `${state.dualSpacing.toFixed(2)} m`;
    document.getElementById('rngSrc2Lvl').value = state.src2Level;
    document.getElementById('valSrc2Lvl').textContent = `${state.src2Level.toFixed(1)} dB`;

    document.getElementById('rngSnr').value = state.snrDb;
    document.getElementById('valSnr').textContent = `${state.snrDb} dB`;
    document.getElementById('chkWall').checked = state.wallEnabled;
    document.getElementById('wallReflRow').style.display = state.wallEnabled ? 'flex' : 'none';
    document.getElementById('rngWallR').value = state.wallR;
    document.getElementById('valWallR').textContent = state.wallR.toFixed(2);

    document.getElementById('rngPosErr').value = state.posErrMm;
    document.getElementById('valPosErr').textContent = `${state.posErrMm.toFixed(1)} mm`;
    document.getElementById('rngPhaseErr').value = state.phaseErrDeg;
    document.getElementById('valPhaseErr').textContent = `${state.phaseErrDeg} deg`;

    document.querySelectorAll('[data-algo]').forEach(b => b.classList.toggle('active', b.dataset.algo === state.algo));
    document.getElementById('cleanControls').style.display = state.algo === 'clean' ? 'flex' : 'none';
    document.getElementById('rngCleanGain').value = state.cleanGain;
    document.getElementById('valCleanGain').textContent = state.cleanGain.toFixed(2);
    document.getElementById('rngCleanIter').value = state.cleanIter;
    document.getElementById('valCleanIter').textContent = state.cleanIter;

    document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === state.viewMode));
}

function applyPreset(name) {
    const presetSel = document.getElementById('selPreset');
    if (presetSel) presetSel.value = name;
    Object.assign(state, {
        topology: 'spiral', M: 24, D: 0.80, hanning: false,
        freq: 2000, z: 2.00, dz: 0.00, dynRange: 15, scanWidth: 3.00,
        sourceMode: 'single', dualSpacing: 0.44, src2Level: 0.0,
        snrDb: 25, wallEnabled: false, wallR: 0.75,
        posErrMm: 0.0, phaseErrDeg: 0,
        algo: 'das', cleanGain: 0.25, cleanIter: 25, viewMode: 'xy',
        canOverlay: false,
        canDiameter: CAD_CAN_D_M,
        canHeight: CAD_CAN_H_M,
        fsHz: 96000,
        pinnedMicA: -1, pinnedMicB: -1
    });

    if (name === 'stetho') {
        state.topology = 'soniccam64';
        state.M = 64;
        state.D = 0.1486;
        state.freq = 40000;
        state.z = 0.3125;
        state.scanWidth = 0.24;
        state.snrDb = 20;
        state.algo = 'dr';
        state.canOverlay = true;
        state.canDiameter = CAD_CAN_D_M;
        state.canHeight = CAD_CAN_H_M;
        state.fsHz = 96000;
    } else if (name === 'canleak') {
        state.topology = 'spiral';
        state.M = 32;
        state.D = 0.15;
        state.freq = 40000;
        state.z = 0.50;
        state.scanWidth = 0.40;
        state.snrDb = 20;
        state.algo = 'dr';
        state.canOverlay = true;
        state.canDiameter = 0.066;
        state.canHeight = 0.150;
    } else if (name === 'rayleigh') {
        state.freq = 1500;
        state.sourceMode = 'dual';
        state.dualSpacing = 0.70;
    } else if (name === 'aliasing') {
        state.topology = 'grid';
        state.M = 25;
        state.D = 0.80;
        state.freq = 3500;
    } else if (name === 'calibration') {
        state.posErrMm = 8.0;
        state.phaseErrDeg = 25;
    } else if (name === 'ghost') {
        state.wallEnabled = true;
        state.wallR = 0.75;
        state.sources = [{ x: 0.45, y: 0.0, relDb: 0.0 }];
    } else if (name === 'clean') {
        state.sourceMode = 'dual';
        state.dualSpacing = 0.80;
        state.src2Level = -6.0;
        state.algo = 'clean';
        state.dynRange = 20;
    }

    if (name !== 'ghost') syncSourcesFromMode();
    syncControlsUI();
    runSimulation();
}

function attachArrayCanvasEvents(canvasId) {
    const canvas = document.getElementById(canvasId);
    let drag = null;

    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        setArrayZoom(state.arrayZoom * factor, px, py, rect);
    }, { passive: false });

    canvas.addEventListener('dblclick', () => {
        resetArrayZoom();
    });

    canvas.addEventListener('pointermove', e => {
        const rect = canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const isCoarray = state.arrayView === 'coarray';

        if (drag && drag.pointerId === e.pointerId) {
            const dxPx = px - drag.startX;
            const dyPx = py - drag.startY;
            if (!drag.panning && Math.hypot(dxPx, dyPx) > 4) {
                drag.panning = true;
                canvas.style.cursor = 'grabbing';
            }
            if (drag.panning) {
                const tf = getArrayTransform(rect.width, rect.height, isCoarray);
                state.arrayPanX = drag.startPanX - dxPx / tf.scale;
                state.arrayPanY = drag.startPanY + dyPx / tf.scale;
                renderArrayViews();
                return;
            }
        }

        const tf = getArrayTransform(rect.width, rect.height, isCoarray);

        if (isCoarray) {
            const dx = (px - tf.cx) / tf.scale;
            const dy = (tf.cy - py) / tf.scale;
            state.hoverCoarray = { dx, dy, d: Math.hypot(dx, dy) };
            canvas.style.cursor = state.arrayZoom > 1 ? 'grab' : 'default';
            updateCaliperStrip();
            return;
        }

        let bestIdx = -1, bestPx = 14;
        for (let i = 0; i < mics.length; i++) {
            const mx = tf.cx + mics[i].x * tf.scale;
            const my = tf.cy - mics[i].y * tf.scale;
            const distPx = Math.hypot(px - mx, py - my);
            if (distPx < bestPx) { bestPx = distPx; bestIdx = i; }
        }
        canvas.style.cursor = bestIdx >= 0 ? 'pointer' : (state.arrayZoom > 1 ? 'grab' : 'default');
        if (bestIdx !== state.hoverMicIdx) {
            state.hoverMicIdx = bestIdx;
            updateCaliperStrip();
            renderArrayViews();
        }
    });

    canvas.addEventListener('pointerleave', () => {
        if (!drag || !drag.panning) {
            state.hoverMicIdx = -1;
            state.hoverCoarray = null;
            updateCaliperStrip();
            renderArrayViews();
        }
    });

    canvas.addEventListener('pointerdown', e => {
        if (e.button !== 0 && e.button !== 1) return;
        const rect = canvas.getBoundingClientRect();
        drag = {
            pointerId: e.pointerId,
            button: e.button,
            startX: e.clientX - rect.left,
            startY: e.clientY - rect.top,
            startPanX: state.arrayPanX,
            startPanY: state.arrayPanY,
            panning: e.button === 1 || e.shiftKey
        };
        if (drag.panning) canvas.style.cursor = 'grabbing';
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });

    canvas.addEventListener('pointerup', e => {
        if (!drag || drag.pointerId !== e.pointerId) return;
        const wasPanning = drag.panning;
        const btn = drag.button;
        drag = null;
        try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
        canvas.style.cursor = state.arrayZoom > 1 ? 'grab' : 'default';
        if (wasPanning || btn !== 0 || state.arrayView === 'coarray') return;

        const rect = canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const tf = getArrayTransform(rect.width, rect.height, false);

        let hitIdx = -1, bestPx = 14;
        for (let i = 0; i < mics.length; i++) {
            const mx = tf.cx + mics[i].x * tf.scale;
            const my = tf.cy - mics[i].y * tf.scale;
            const distPx = Math.hypot(px - mx, py - my);
            if (distPx < bestPx) { bestPx = distPx; hitIdx = i; }
        }

        if (hitIdx < 0) {
            state.pinnedMicA = -1;
            state.pinnedMicB = -1;
        } else if (state.pinnedMicA < 0) {
            state.pinnedMicA = hitIdx;
            state.pinnedMicB = -1;
        } else if (hitIdx === state.pinnedMicA) {
            state.pinnedMicA = -1;
            state.pinnedMicB = -1;
        } else {
            state.pinnedMicB = hitIdx;
        }
        updateCaliperStrip();
        renderArrayViews();
    });

    canvas.addEventListener('pointercancel', () => {
        drag = null;
        canvas.style.cursor = 'default';
    });
}

function switchWorkspaceTab(tabName) {
    const shell = document.querySelector('.app-shell');
    const isArray = tabName === 'array';
    shell.classList.toggle('tab-array', isArray);
    document.querySelectorAll('.topbar .tab[data-tab]').forEach(btn => {
        const active = btn.dataset.tab === tabName;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    requestAnimationFrame(() => renderAll());
}

function bindEvents() {
    // Chrome-style workspace tabs
    document.querySelectorAll('.topbar .tab[data-tab]').forEach(btn => {
        btn.addEventListener('click', () => switchWorkspaceTab(btn.dataset.tab));
    });
    const openArrayTabBtn = document.getElementById('btnOpenArrayTab');
    if (openArrayTabBtn) {
        openArrayTabBtn.addEventListener('click', () => switchWorkspaceTab('array'));
    }

    // Presets dropdown
    const selPreset = document.getElementById('selPreset');
    if (selPreset) {
        selPreset.addEventListener('change', e => applyPreset(e.target.value));
    }

    // Sidebar controls
    document.getElementById('selTopology').addEventListener('change', e => { state.topology = e.target.value; runSimulation(); });
    document.getElementById('selFs').addEventListener('change', e => { state.fsHz = +e.target.value; runSimulation(); syncControlsUI(); });
    document.getElementById('fileImport').addEventListener('change', async e => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const text = await file.text();
        state.importedPts = parseImportedLayout(text, file.name);
        state.topology = 'import';
        state.M = Math.min(MAX_MICS, Math.max(1, state.importedPts.length));
        syncControlsUI();
        runSimulation();
    });
    document.getElementById('btnExportCsv').addEventListener('click', () => downloadText('stetho_array.csv', exportCsv(), 'text/csv'));
    document.getElementById('btnExportJson').addEventListener('click', () => downloadText('stetho_array.json', exportJson(), 'application/json'));
    document.getElementById('btnExportXml').addEventListener('click', () => downloadText('soniccam64_acoular_micgeom.xml', exportMicgeomXml(), 'application/xml'));
    document.getElementById('btnExportKicad').addEventListener('click', () => downloadText('stetho_kicad_placement.csv', exportKicadCsv(), 'text/csv'));
    document.getElementById('rngM').addEventListener('input', e => { state.M = +e.target.value; document.getElementById('valM').textContent = state.M; runSimulation(); });
    document.getElementById('rngD').addEventListener('input', e => { state.D = +e.target.value; document.getElementById('valD').textContent = `${state.D.toFixed(2)} m`; runSimulation(); });
    document.getElementById('chkHanning').addEventListener('change', e => { state.hanning = e.target.checked; runSimulation(); });

    document.getElementById('rngFreq').addEventListener('input', e => {
        state.freq = Math.round(Math.pow(10, +e.target.value));
        document.getElementById('valFreq').textContent = fmtFreq(state.freq);
        runSimulation();
    });
    document.getElementById('rngZ').addEventListener('input', e => { state.z = +e.target.value; document.getElementById('valZ').textContent = `${state.z.toFixed(2)} m`; runSimulation(); });
    document.getElementById('rngDz').addEventListener('input', e => { state.dz = +e.target.value; document.getElementById('valDz').textContent = `${state.dz.toFixed(2)} m`; runSimulation(); });
    document.getElementById('rngDyn').addEventListener('input', e => { state.dynRange = +e.target.value; document.getElementById('valDyn').textContent = `${state.dynRange} dB`; runSimulation(); });

    document.querySelectorAll('[data-srcmode]').forEach(b => b.addEventListener('click', () => {
        state.sourceMode = b.dataset.srcmode;
        syncSourcesFromMode();
        syncControlsUI();
        runSimulation();
    }));
    document.getElementById('rngDualSpacing').addEventListener('input', e => {
        state.dualSpacing = +e.target.value;
        document.getElementById('valDualSpacing').textContent = `${state.dualSpacing.toFixed(2)} m`;
        syncSourcesFromMode();
        runSimulation();
    });
    document.getElementById('rngSrc2Lvl').addEventListener('input', e => {
        state.src2Level = +e.target.value;
        document.getElementById('valSrc2Lvl').textContent = `${state.src2Level.toFixed(1)} dB`;
        if (state.sources[1]) state.sources[1].relDb = state.src2Level;
        runSimulation();
    });

    document.getElementById('rngSnr').addEventListener('input', e => { state.snrDb = +e.target.value; document.getElementById('valSnr').textContent = `${state.snrDb} dB`; runSimulation(); });
    document.getElementById('chkWall').addEventListener('change', e => {
        state.wallEnabled = e.target.checked;
        document.getElementById('wallReflRow').style.display = state.wallEnabled ? 'flex' : 'none';
        runSimulation();
    });
    document.getElementById('rngWallR').addEventListener('input', e => { state.wallR = +e.target.value; document.getElementById('valWallR').textContent = state.wallR.toFixed(2); runSimulation(); });

    document.getElementById('rngPosErr').addEventListener('input', e => { state.posErrMm = +e.target.value; document.getElementById('valPosErr').textContent = `${state.posErrMm.toFixed(1)} mm`; runSimulation(); });
    document.getElementById('rngPhaseErr').addEventListener('input', e => { state.phaseErrDeg = +e.target.value; document.getElementById('valPhaseErr').textContent = `${state.phaseErrDeg} deg`; runSimulation(); });
    document.getElementById('btnReroll').addEventListener('click', () => { seedVal = (seedVal + 7919) >>> 0; generateSeedVectors(); runSimulation(); });

    document.querySelectorAll('[data-algo]').forEach(b => b.addEventListener('click', () => {
        state.algo = b.dataset.algo;
        syncControlsUI();
        runSimulation();
    }));
    document.getElementById('rngCleanGain').addEventListener('input', e => { state.cleanGain = +e.target.value; document.getElementById('valCleanGain').textContent = state.cleanGain.toFixed(2); runSimulation(); });
    document.getElementById('rngCleanIter').addEventListener('input', e => { state.cleanIter = +e.target.value; document.getElementById('valCleanIter').textContent = state.cleanIter; runSimulation(); });

    document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
        state.viewMode = b.dataset.view;
        syncControlsUI();
        runSimulation();
    }));

    document.getElementById('btnResetSources').addEventListener('click', () => { syncSourcesFromMode(); runSimulation(); });
    document.getElementById('btnCenterCuts').addEventListener('click', () => {
        state.sliceX = 0.0;
        state.sliceY = 0.0;
        measureProfileBW();
        renderMap();
        renderProfile();
        renderProfileY();
    });

    // Right inspector controls
    document.querySelectorAll('[data-arrview]').forEach(b => b.addEventListener('click', () => {
        state.arrayView = b.dataset.arrview;
        document.querySelectorAll('[data-arrview]').forEach(x => x.classList.toggle('active', x === b));
        document.getElementById('geomOverlayToolbar').style.display = state.arrayView === 'geometry' ? 'flex' : 'none';
        updateCaliperStrip();
        renderArrayInspector('arrayCanvas');
    }));

    document.querySelectorAll('[data-distmode]').forEach(b => b.addEventListener('click', () => {
        state.distMode = b.dataset.distmode;
        document.querySelectorAll('[data-distmode]').forEach(x => x.classList.toggle('active', x === b));
        renderArrayInspector('arrayCanvas');
    }));

    document.getElementById('chkMicIds').addEventListener('change', e => { state.showMicIds = e.target.checked; renderArrayViews(); });
    document.getElementById('chkApertureD').addEventListener('change', e => { state.showApertureD = e.target.checked; renderArrayViews(); });
    document.getElementById('chkMicFootprint').addEventListener('change', e => { state.showMicFootprint = e.target.checked; renderArrayViews(); });

    document.querySelectorAll('[data-array-zoom]').forEach(btn => {
        btn.addEventListener('pointerdown', e => e.stopPropagation());
        btn.addEventListener('click', e => {
            e.stopPropagation();
            const action = btn.dataset.arrayZoom;
            if (action === 'in') setArrayZoom(state.arrayZoom * 1.25);
            else if (action === 'out') setArrayZoom(state.arrayZoom / 1.25);
            else resetArrayZoom();
        });
    });

    // Modals
    const arrayModal = document.getElementById('arrayModal');
    document.getElementById('btnExpandArray').addEventListener('click', () => {
        arrayModal.classList.add('open');
        requestAnimationFrame(() => renderArrayInspector('arrayModalCanvas'));
    });
    document.getElementById('btnCloseArrayModal').addEventListener('click', () => arrayModal.classList.remove('open'));
    arrayModal.addEventListener('click', e => { if (e.target === arrayModal) arrayModal.classList.remove('open'); });

    const analogyModal = document.getElementById('analogyModal');
    document.getElementById('btnAnalogy').addEventListener('click', () => analogyModal.classList.add('open'));
    document.getElementById('btnCloseAnalogy').addEventListener('click', () => analogyModal.classList.remove('open'));
    analogyModal.addEventListener('click', e => { if (e.target === analogyModal) analogyModal.classList.remove('open'); });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            arrayModal.classList.remove('open');
            analogyModal.classList.remove('open');
        }
    });

    // Map canvas pointer interactions
    const mapCanvas = document.getElementById('mapCanvas');
    let dragSrc = -1;
    let draggingSlice = false;

    function getMapPoint(clientX, clientY) {
        const rect = mapCanvas.getBoundingClientRect();
        const pw = rect.width - PLOT_PAD.left - PLOT_PAD.right;
        const ph = rect.height - PLOT_PAD.top - PLOT_PAD.bottom;
        const u = (clientX - rect.left - PLOT_PAD.left) / pw;
        const v = (clientY - rect.top - PLOT_PAD.top) / ph;
        const halfW = state.scanWidth / 2;
        const { zMin, zMax } = getZBounds();
        return {
            inPlot: u >= 0 && u <= 1 && v >= 0 && v <= 1,
            x: Math.max(-halfW, Math.min(halfW, -halfW + u * state.scanWidth)),
            y: state.viewMode === 'xy'
                ? Math.max(-halfW, Math.min(halfW, halfW - v * state.scanWidth))
                : Math.max(zMin, Math.min(zMax, zMax - v * (zMax - zMin))),
            u, v
        };
    }

    mapCanvas.addEventListener('pointerdown', e => {
        const pt = getMapPoint(e.clientX, e.clientY);
        if (!pt.inPlot) return;
        mapCanvas.setPointerCapture(e.pointerId);
        dragSrc = -1;
        if (state.viewMode === 'xy') {
            const thresh = state.scanWidth * 0.06;
            state.sources.forEach((s, i) => {
                if (Math.hypot(s.x - pt.x, s.y - pt.y) < thresh) dragSrc = i;
            });
            if (dragSrc < 0) {
                draggingSlice = true;
                state.sliceX = pt.x;
                state.sliceY = pt.y;
                measureProfileBW();
                updateTelemetry();
                renderMap();
                renderProfile();
                renderProfileY();
            }
        } else {
            draggingSlice = true;
            state.sliceX = pt.x;
            measureProfileBW();
            renderMap();
            renderProfile();
            renderProfileY();
        }
    });

    mapCanvas.addEventListener('pointermove', e => {
        const pt = getMapPoint(e.clientX, e.clientY);
        if (pt.inPlot) {
            state.cursorX = pt.x;
            state.cursorY = pt.y;
            const ix = Math.max(0, Math.min(XY_N - 1, Math.round(pt.u * (XY_N - 1))));
            const iy = state.viewMode === 'xy'
                ? Math.max(0, Math.min(XY_N - 1, Math.round(pt.v * (XY_N - 1))))
                : Math.max(0, Math.min(XZ_NZ - 1, Math.round(pt.v * (XZ_NZ - 1))));
            state.cursorDb = state.viewMode === 'xy' ? xyGrid[iy * XY_N + ix] : xzGrid[iy * XZ_NX + ix];
            const axisY = state.viewMode === 'xy' ? 'y' : 'z';
            document.getElementById('cursorReadout').textContent = `x = ${fmtCoord(pt.x)}, ${axisY} = ${state.viewMode === 'xy' ? fmtCoord(pt.y) : pt.y.toFixed(2) + ' m'} · ${state.cursorDb.toFixed(1)} dB`;
        }

        if (dragSrc >= 0) {
            state.sources[dragSrc].x = Number(pt.x.toFixed(2));
            state.sources[dragSrc].y = Number(pt.y.toFixed(2));
            runSimulation();
        } else if (draggingSlice) {
            state.sliceX = pt.x;
            if (state.viewMode === 'xy') state.sliceY = pt.y;
            measureProfileBW();
            updateTelemetry();
            renderMap();
            renderProfile();
            renderProfileY();
        } else if (pt.inPlot) {
            renderMap();
            renderProfile();
            renderProfileY();
        }
    });

    mapCanvas.addEventListener('pointerup', () => { dragSrc = -1; draggingSlice = false; });

    attachArrayCanvasEvents('arrayCanvas');
    attachArrayCanvasEvents('arrayModalCanvas');
    window.addEventListener('resize', renderAll);
}
