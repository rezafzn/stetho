'use strict';

// Application State
const state = {
    topology: 'spiral',
    M: 32,
    D: 0.15,
    hanning: false,

    freq: 40000,
    fsHz: 96000,
    z: 0.50,
    dz: 0.00,
    dynRange: 15,
    scanWidth: 0.40,
    importedPts: [],
    canDiameter: 0.066,
    canHeight: 0.150,

    sourceMode: 'single', // 'single' | 'dual'
    dualSpacing: 0.44,
    src2Level: 0.0,
    snrDb: 20,
    wallEnabled: false,
    wallR: 0.75,

    posErrMm: 0.0,
    phaseErrDeg: 0,

    algo: 'dr', // 'das' | 'dr' | 'clean'
    cleanGain: 0.25,
    cleanIter: 25,
    viewMode: 'xy', // 'xy' | 'xz'

    canOverlay: true,

    arrayView: 'geometry', // 'geometry' | 'coarray'
    distMode: 'nearest',   // 'nearest' | 'links' | 'measure' | 'off'
    showMicIds: true,
    showApertureD: true,
    showMicFootprint: false,
    arrayZoom: 1,
    arrayPanX: 0,
    arrayPanY: 0,

    sources: [{ x: 0.0, y: 0.0, relDb: 0.0 }],
    sliceX: 0.0,
    sliceY: 0.0,
    cursorX: 0.0,
    cursorY: 0.0,
    cursorDb: 80.0,

    // Interactive array inspector state
    hoverMicIdx: -1,
    pinnedMicA: -1,
    pinnedMicB: -1,
    hoverCoarray: null
};

// Computed data
let mics = [];
let pairDistances = [];
let nnEdges = [];
let dMinPair = { i: 0, j: 1, d: 0.07 };
let dMaxPair = { i: 0, j: 1, d: 0.80 };
let meanNN = 0.1;

let xyGrid = new Float32Array(XY_N * XY_N);
let xzGrid = new Float32Array(XZ_NX * XZ_NZ);
let psfGrid = new Float32Array(XY_N * XY_N);
let mapMaxDb = 80;
let mapMinDb = 65;

let metrics = {
    lambda: 0.1715,
    halfLambda: 0.08575,
    rayleigh: 0.523,
    measBw3dB: 0.44,
    mslDb: -12.4,
    msrDb: 12.4,
    fAlias: 2450,
    pairsUnderHalfLambda: 0
};

// Format distance cleanly in mm or cm
function fmtDist(meters) {
    const mm = meters * 1000;
    if (mm < 100) return `${mm.toFixed(1)} mm`;
    return `${(meters * 100).toFixed(1)} cm`;
}

function fmtFreq(hz) {
    if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz`;
    return `${Math.round(hz)} Hz`;
}

function getZBounds() {
    if (state.z < 1.0) {
        return { zMin: 0.15, zMax: Math.max(1.2, state.z * 2.2) };
    }
    return { zMin: 0.4, zMax: Math.max(4.5, state.z * 1.8) };
}

function fmtCoord(meters) {
    if (state.scanWidth < 1.0) return `${(meters * 100).toFixed(1)} cm`;
    return `${meters.toFixed(2)} m`;
}

function fmtAxisTick(meters) {
    if (state.scanWidth < 1.0) return `${(meters * 100).toFixed(0)}cm`;
    return `${meters.toFixed(1)}m`;
}
