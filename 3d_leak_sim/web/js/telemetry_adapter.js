/**
 * Tab 2 telemetry adapter.
 *
 * Consumes only the documented `/ws/state` JSON contract (UI_AND_APP_SPEC.md §7)
 * plus the Tab 2 fields published alongside it:
 *   acoustic map + axes, 1D profiles, max_db / peak, object, sensor, kpis, system_log.
 *
 * The same adapter can decode a live Orange Pi 5 / SonicCam-64 stream. Simulation-
 * only keys (`cans` poses, `loc_error_mm`, `assets`) are optional and ignored when
 * absent. Display code must not fetch simulation HTTP routes for heatmap, KPIs,
 * profiles, or logs.
 */

const textDecoder = typeof TextDecoder !== "undefined" ? new TextDecoder("ascii") : null;

export function decodeF32(b64, reuse) {
  if (!b64) return reuse && reuse.length ? reuse : new Float32Array(0);
  const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const decoded = new Float32Array(buf);
  if (reuse && reuse.length === decoded.length) {
    reuse.set(decoded);
    return reuse;
  }
  return decoded;
}

export function mockupColormap(t) {
  const x = Math.max(0, Math.min(1, t));
  // Mockup colour bar: dark green → yellow → red, low at the bottom.
  let r;
  let g;
  let b;
  if (x < 0.45) {
    const u = x / 0.45;
    r = Math.round(12 + 40 * u);
    g = Math.round(48 + 150 * u);
    b = Math.round(28 + 10 * u);
  } else if (x < 0.75) {
    const u = (x - 0.45) / 0.30;
    r = Math.round(52 + 200 * u);
    g = Math.round(198 + 40 * u);
    b = Math.round(38 - 20 * u);
  } else {
    const u = (x - 0.75) / 0.25;
    r = Math.round(252);
    g = Math.round(238 - 180 * u);
    b = Math.round(18 + 20 * u);
  }
  return [r, g, b];
}

export function linspaceFallback(n, lo, hi) {
  const out = new Float32Array(n);
  if (n <= 1) {
    out[0] = lo;
    return out;
  }
  for (let i = 0; i < n; i++) out[i] = lo + ((hi - lo) * i) / (n - 1);
  return out;
}

function axisOrFallback(values, n, lo, hi) {
  if (Array.isArray(values) && values.length === n) {
    return Float32Array.from(values);
  }
  return linspaceFallback(n, lo ?? 0, hi ?? 1);
}

/**
 * Normalise a `type: "state"` payload into the Tab 2 view model.
 * Reuses typed-array buffers across frames.
 */
export function adaptTelemetry(state, buffers = {}) {
  const ac = state?.acoustic || {};
  const n = ac.grid_n || 65;
  const map = decodeF32(ac.map_db, buffers.map && buffers.map.length === n * n ? buffers.map : null);
  const profileX = decodeF32(
    ac.profile_x_db || ac.profile_v_db,
    buffers.profileX && buffers.profileX.length === n ? buffers.profileX : null,
  );
  const profileY = decodeF32(
    ac.profile_y_db || ac.profile_u_db,
    buffers.profileY && buffers.profileY.length === n ? buffers.profileY : null,
  );
  const vAxis = axisOrFallback(ac.v_axis_m, n, ac.v_min_m ?? ac.x_min_m, ac.v_max_m ?? ac.x_max_m);
  const uAxis = axisOrFallback(ac.u_axis_m, n, ac.u_min_m ?? ac.y_min_m, ac.u_max_m ?? ac.y_max_m);

  const kpis = state?.kpis || {};
  const canCount = Number(kpis.can_count || 0);
  const leakCount = Number(kpis.leak_count || 0);
  const reject = kpis.reject_rate_pct != null
    ? Number(kpis.reject_rate_pct)
    : (canCount > 0 ? (100 * leakCount) / canCount : 0);

  const object = state?.object || {};
  const sensor = state?.sensor || {};
  const belt = state?.belt || {};
  const cans = Array.isArray(state?.cans) ? state.cans : [];
  const fallbackCan = cans.find((c) => c.state === "IN_WINDOW") || cans[0] || null;

  return {
    mode: state?.mode || "sim",
    seq: state?.seq ?? 0,
    tSimS: state?.t_sim_s ?? 0,
    lineState: state?.line_state || "IDLE",
    gridN: n,
    map,
    profileX,
    profileY,
    vAxis,
    uAxis,
    vMin: vAxis[0],
    vMax: vAxis[vAxis.length - 1],
    uMin: uAxis[0],
    uMax: uAxis[uAxis.length - 1],
    maxDb: ac.max_db,
    thresholdDb: ac.threshold_db ?? 70,
    peakUM: ac.peak_u_m,
    peakVM: ac.peak_v_m,
    peakXM: ac.peak_x_m,
    peakYM: ac.peak_y_m,
    peakZM: ac.peak_z_m,
    crosshair: ac.crosshair || { u_index: n >> 1, v_index: n >> 1 },
    algorithm: sensor.algorithm || ac.algorithm || "dr",
    fHz: sensor.f_hz ?? ac.f_hz ?? 40000,
    fsHz: sensor.fs_hz ?? ac.fs_hz ?? 96000,
    channels: sensor.channels ?? ac.M ?? 64,
    health: sensor.health || "ok",
    fAliasHz: sensor.f_alias_hz ?? ac.f_alias_hz,
    snrDb: sensor.snr_db,
    streamHz: sensor.stream_hz,
    canCount,
    passCount: Number(kpis.pass_count || 0),
    leakCount,
    rejectRatePct: reject,
    objectCanId: object.can_id ?? fallbackCan?.can_id ?? null,
    objectStatus: object.status ?? fallbackCan?.state ?? "—",
    objectDecision: object.decision ?? (fallbackCan?.leak ? "LEAK" : fallbackCan?.state) ?? "—",
    objectPeakDb: object.peak_db ?? fallbackCan?.peak_db ?? null,
    beltSpeed: object.v_belt_m_s ?? belt.v_belt_m_s ?? null,
    systemLog: Array.isArray(state?.system_log) ? state.system_log : [],
    logSeq: state?.log_seq ?? 0,
    logGeneration: state?.log_generation ?? 0,
    buffers: { map, profileX, profileY },
  };
}

export function formatStampLine(entry) {
  const stamp = entry?.t_wall || "";
  const message = entry?.message || "";
  return `${stamp}: ${message}`;
}

export { textDecoder };
