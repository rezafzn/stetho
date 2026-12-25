import { StethoClient } from "./client.js";
import { LeakViewport } from "./viewport.js";
import { DetectionTab } from "./detection_tab.js";
import { initCustomSelects } from "./custom_select.js";

const client = new StethoClient();
const canvas = document.getElementById("viewport");
const view = new LeakViewport(canvas);
const detect = new DetectionTab(document.getElementById("tab2-root"), client);
initCustomSelects(document);

const $ = (id) => document.getElementById(id);

function fmt(n, d = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return Number(n).toFixed(d);
}

function setTab(name) {
  document.querySelectorAll(".tab").forEach((btn) => {
    const on = btn.dataset.tab === name;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  $("tab-sim").classList.toggle("active", name === "sim");
  $("tab-detect").classList.toggle("active", name === "detect");
  if (name === "sim") view.resize();
  if (name === "detect") detect.onShow();
}

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => setTab(btn.dataset.tab));
});

document.querySelectorAll("[data-cam]").forEach((btn) => {
  btn.addEventListener("click", () => view.setCamera(btn.dataset.cam));
});

const toggleMap = {
  "tog-ports": "ports",
  "tog-plane": "plane",
  "tog-rays": "rays",
  "tog-axes": "axes",
  "tog-heat": "heat",
};
for (const [id, key] of Object.entries(toggleMap)) {
  $(id).addEventListener("change", (ev) => view.setToggle(key, ev.target.checked));
}

async function cmd(name, args) {
  try {
    await client.command(name, args);
  } catch (err) {
    console.error(err);
  }
}

$("btn-run").onclick = () => cmd("run");
$("btn-pause").onclick = () => cmd("pause");
$("btn-step").onclick = () => cmd("step");
$("btn-reset").onclick = () => cmd("reset");
$("btn-spawn-normal").onclick = () => cmd("spawn_can", { leak: false });
$("btn-spawn-leak").onclick = () => cmd("spawn_can", { leak: true });
$("auto-spawn").onchange = (ev) => cmd("set_auto_spawn", { enabled: ev.target.checked });

let cfgTimer = 0;
function queueConfig(payload) {
  clearTimeout(cfgTimer);
  cfgTimer = setTimeout(() => {
    client.patchConfig(payload).catch((err) => console.error(err));
  }, 80);
}

function syncSliderVisual(el) {
  if (!el) return;
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const val = Number(el.value);
  const pct = max > min ? Math.min(100, Math.max(0, ((val - min) / (max - min)) * 100)) : 0;
  el.style.setProperty("--pct", `${pct.toFixed(2)}%`);
}

function bindSlider(id, valId, format, toPayload) {
  const el = $(id);
  const sync = () => {
    $(valId).textContent = format(el.value);
    syncSliderVisual(el);
    queueConfig(toPayload(el.value));
  };
  el.addEventListener("input", sync);
  syncSliderVisual(el);
}

bindSlider("sl-speed", "val-speed", (v) => `${fmt(v, 2)} m/s`, (v) => ({ v_belt_m_s: Number(v) }));
bindSlider("sl-pitch", "val-pitch", (v) => `${Math.round(v * 1000)} mm`, (v) => ({ can_pitch_m: Number(v) }));
bindSlider("sl-prob", "val-prob", (v) => `${Math.round(v * 100)}%`, (v) => ({ leak_probability: Number(v) }));
bindSlider("sl-spl", "val-spl", (v) => `${fmt(v, 1)} dB`, (v) => ({ leak_spl_db: Number(v) }));
bindSlider("sl-pz", "val-pz", (v) => `${Math.round(v * 1000)} mm`, (v) => ({ pinhole_z_m: Number(v) }));
bindSlider("sl-pa", "val-pa", (v) => `${Math.round(v)}°`, (v) => ({ pinhole_angle_deg: Number(v) }));
bindSlider("sl-snr", "val-snr", (v) => `${fmt(v, 0)} dB`, (v) => ({ snr_db: Number(v) }));
bindSlider("sl-th", "val-th", (v) => `${fmt(v, 1)} dB`, (v) => ({ threshold_db: Number(v) }));
$("sel-algo").onchange = (ev) => queueConfig({ algorithm: ev.target.value });
$("bg-floor").onchange = (ev) => queueConfig({ background_enabled: ev.target.checked });

let presetCatalog = [];
let presetUiLock = false;

function fillPresetSelects(presets) {
  presetCatalog = presets || [];
  presetUiLock = true;
  try {
    for (const id of ["sel-preset", "sel-preset-header"]) {
      const el = $(id);
      if (!el) continue;
      const current = el.value;
      el.innerHTML = `<option value="">Custom</option>` + presetCatalog
        .map((p) => `<option value="${p.id}">${p.label}</option>`)
        .join("");
      if ([...el.options].some((o) => o.value === current)) el.value = current;
    }
  } finally {
    presetUiLock = false;
  }
}

function setPresetUi(presetId) {
  const id = presetId || "";
  for (const selId of ["sel-preset", "sel-preset-header"]) {
    const el = $(selId);
    if (el && el.value !== id) el.value = id;
  }
  const desc = $("preset-desc");
  const match = presetCatalog.find((p) => p.id === id);
  if (desc) {
    desc.textContent = match
      ? match.description
      : "Manual controls. Choose a stakeholder preset to load a tested scenario.";
  }
}

async function applyPreset(presetId) {
  if (!presetId) {
    setPresetUi("");
    return;
  }
  try {
    const result = await client.applyPreset(presetId);
    applyConfigToUi(result.config);
    setPresetUi(result.active_preset || presetId);
  } catch (err) {
    console.error(err);
  }
}

$("sel-preset").onchange = (ev) => {
  if (!presetUiLock) applyPreset(ev.target.value);
};
$("sel-preset-header").onchange = (ev) => {
  if (!presetUiLock) applyPreset(ev.target.value);
};

function applyConfigToUi(cfg) {
  $("sl-speed").value = cfg.v_belt_m_s;
  $("val-speed").textContent = `${fmt(cfg.v_belt_m_s, 2)} m/s`;
  $("sl-pitch").value = cfg.can_pitch_m;
  $("val-pitch").textContent = `${Math.round(cfg.can_pitch_m * 1000)} mm`;
  $("sl-prob").value = cfg.leak_probability ?? 0;
  $("val-prob").textContent = `${Math.round((cfg.leak_probability ?? 0) * 100)}%`;
  $("sl-spl").value = cfg.leak_spl_db;
  $("val-spl").textContent = `${fmt(cfg.leak_spl_db, 1)} dB`;
  $("sl-pz").value = cfg.pinhole_z_m ?? 0.067;
  $("val-pz").textContent = `${Math.round((cfg.pinhole_z_m ?? 0.067) * 1000)} mm`;
  $("sl-pa").value = cfg.pinhole_angle_deg ?? 0;
  $("val-pa").textContent = `${Math.round(cfg.pinhole_angle_deg ?? 0)}°`;
  $("sl-snr").value = cfg.snr_db;
  $("val-snr").textContent = `${fmt(cfg.snr_db, 0)} dB`;
  $("sl-th").value = cfg.threshold_db;
  $("val-th").textContent = `${fmt(cfg.threshold_db, 1)} dB`;
  $("sel-algo").value = cfg.algorithm;
  $("bg-floor").checked = !!cfg.background_enabled;
  $("auto-spawn").checked = !!cfg.continuous_spawn;
  ["sl-speed", "sl-pitch", "sl-prob", "sl-spl", "sl-pz", "sl-pa", "sl-snr", "sl-th"].forEach((id) => {
    syncSliderVisual($(id));
  });
}

function syncTab1FromState(st) {
  if (!st) return;
  const th = $("sl-th");
  if (document.activeElement !== th && st.acoustic?.threshold_db != null) {
    th.value = st.acoustic.threshold_db;
    $("val-th").textContent = `${fmt(st.acoustic.threshold_db, 1)} dB`;
    syncSliderVisual(th);
  }
  const algo = $("sel-algo");
  if (document.activeElement !== algo && st.acoustic?.algorithm) algo.value = st.acoustic.algorithm;
  const speed = $("sl-speed");
  if (document.activeElement !== speed && st.belt?.v_belt_m_s != null) {
    speed.value = st.belt.v_belt_m_s;
    $("val-speed").textContent = `${fmt(st.belt.v_belt_m_s, 2)} m/s`;
    syncSliderVisual(speed);
  }
  if (st.preset) setPresetUi(st.preset);
  else if (st.preset === null) {
    const header = $("sel-preset-header");
    if (header && document.activeElement !== header && header.value) setPresetUi("");
  }
}

function updateChrome(c) {
  const pill = $("conn-pill");
  pill.textContent = c.connected ? "live" : "offline";
  pill.className = `pill ${c.connected ? "ok" : "bad"}`;
  $("rate-pill").textContent = `${c.streamHz || 0} Hz`;
  const st = c.state;
  $("mode-pill").textContent = st?.mode || "sim";
  const line = st?.line_state || "IDLE";
  const run = $("run-pill");
  run.textContent = line;
  run.className = `pill ${line === "BUDGET_OPEN" ? "warn" : line === "FAULT" ? "bad" : ""}`;
}

function updateTelemetry(st) {
  if (!st) return;
  $("tm-fps").textContent = fmt(view.fps, 0);
  $("tm-t").textContent = `${fmt(st.t_sim_s, 2)} s`;
  $("tm-v").textContent = `${fmt(st.belt?.v_belt_m_s, 2)} m/s`;
  $("tm-cans").textContent = String((st.cans || []).length);
  $("tm-need").textContent = `${fmt(st.budget?.T_need_ms, 1)} ms`;
  $("tm-av").textContent = `${fmt(st.budget?.T_available_ms, 1)} ms`;
  const margin = st.budget?.margin_ms;
  $("tm-margin").textContent = `${fmt(margin, 1)} ms`;
  $("tm-margin").parentElement.classList.toggle("warn", margin != null && margin < 20);
  $("tm-margin").parentElement.classList.toggle("bad", st.budget && st.budget.budget_ok === false);
  $("tm-stroke").textContent = `${fmt(st.actuator?.pnemOn_mm, 1)} mm`;
  $("tm-peak").textContent = st.acoustic?.max_db == null ? "— dB" : `${fmt(st.acoustic.max_db, 1)} dB`;
  const leaking = (st.cans || []).some((c) => c.leak);
  $("tm-det").textContent = leaking ? "LEAK" : st.line_state === "RUNNING" ? "scan" : st.line_state;
  $("tm-alias").textContent = st.acoustic?.f_alias_hz == null ? "—" : `${fmt(st.acoustic.f_alias_hz / 1000, 2)} kHz`;
  $("tm-loc").textContent = st.acoustic?.loc_error_mm == null ? "— mm" : `${fmt(st.acoustic.loc_error_mm, 1)} mm`;
  $("asset-mode").textContent = `assets: ${st.assets?.mode || view.assetMode}`;
}

client.onState((c) => {
  updateChrome(c);
  updateTelemetry(c.state);
  syncTab1FromState(c.state);
  detect.update(c);
});

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if ($("tab-sim").classList.contains("active") && document.visibilityState !== "hidden") {
    view.applyState(client.state, dt);
    view.render(dt);
    $("tm-fps").textContent = fmt(view.fps, 0);
  }
  requestAnimationFrame(loop);
}

async function boot() {
  try {
    const [scene, cfg, presetPayload] = await Promise.all([
      client.get("/api/scene"),
      client.get("/api/config"),
      client.get("/api/presets"),
    ]);
    fillPresetSelects(presetPayload.presets || []);
    applyConfigToUi(cfg);
    setPresetUi(cfg.active_preset || presetPayload.active_preset || "");
    await view.loadScene(scene);
    $("asset-mode").textContent = `assets: ${scene.assets?.mode || "parametric"}`;
  } catch (err) {
    console.error(err);
  }
  client.connect();
  requestAnimationFrame(loop);
}

boot();

window.Stetho = { client, view, detect, tab2Root: document.getElementById("tab2-root"), applyPreset };
