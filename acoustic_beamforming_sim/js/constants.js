'use strict';

const C_SOUND = 343.0;
const XY_N = 57;
const XZ_NX = 57;
const XZ_NZ = 45;
const WALL_X = 1.35;

// Deterministic PRNG
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function gaussianRand(rng) {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

const MAX_MICS = 64;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const MIC_PKG_W_M = 0.00350;
const MIC_PKG_H_M = 0.00265;
const MIC_KEEPOUT_M = 0.00040;
const MIC_PORT_D_M = 0.00320;
const CAMERA_KEEPOUT_R_M = 0.012;
const CAD_CAN_D_M = 0.045;
const CAD_CAN_H_M = 0.166;
// SonicCam-64 CAD baffle ports, millimetres, IDs 00–63 (cad_ports.py).
const CAD_PORTS_UV_MM = [
    [36.911, -59.081], [-35.222, -54.389], [-22.799, -48.311], [23.641, -45.884],
    [37.701, -45.479], [-54.868, -41.363], [-41.232, -40.765], [51.887, -40.455],
    [-27.560, -35.706], [34.171, -31.509], [20.896, -29.928], [47.145, -27.527],
    [-42.596, -26.902], [-56.595, -25.925], [-26.560, -22.237], [-69.311, -21.123],
    [-12.002, -20.788], [58.749, -18.953], [22.691, -15.897], [37.550, -15.643],
    [-38.984, -14.093], [-53.922, -11.671], [48.962, -8.825], [67.921, -6.518],
    [-66.079, -5.258], [-28.853, -3.787], [33.619, -1.500], [-47.153, 0.153],
    [57.388, 2.186], [43.747, 7.592], [-59.054, 8.141], [-36.486, 8.146],
    [73.735, 8.946], [62.224, 16.186], [-48.997, 18.074], [-67.581, 18.758],
    [33.149, 19.067], [48.894, 19.997], [-23.045, 23.083], [19.528, 23.247],
    [-36.783, 23.567], [-5.644, 25.476], [-56.368, 29.860], [62.921, 32.032],
    [35.363, 32.184], [49.485, 34.192], [4.688, 35.278], [-16.788, 36.181],
    [-43.368, 36.792], [19.577, 37.397], [-29.756, 39.074], [-60.046, 42.948],
    [32.207, 45.497], [-3.856, 45.636], [45.507, 48.872], [13.400, 49.210],
    [-45.357, 50.328], [-15.996, 51.586], [-30.258, 53.205], [24.420, 57.821],
    [2.894, 58.458], [37.072, 62.788], [-10.850, 64.390], [12.605, 68.031]
];
let seedVal = 20190422;
let unitPosErr = [];
let unitPhaseErr = [];
let unitRandLayout = [];

function generateSeedVectors() {
    const rng = mulberry32(seedVal);
    unitPosErr = Array.from({ length: MAX_MICS }, () => ({
        dx: gaussianRand(rng),
        dy: gaussianRand(rng),
        dz: gaussianRand(rng)
    }));
    unitPhaseErr = Array.from({ length: MAX_MICS }, () => gaussianRand(rng));
    unitRandLayout = Array.from({ length: MAX_MICS }, () => {
        const r = Math.sqrt(rng()) * 0.5;
        const th = rng() * 2 * Math.PI;
        return { x: r * Math.cos(th), y: r * Math.sin(th) };
    });
}
generateSeedVectors();
