/**
 * Tab 2 — Stetho Detection UI.
 *
 * Renders the Object/Sensor sidebar, acoustic heatmap, colour bar, aligned
 * 1D profiles, and System Log from the telemetry adapter. Control commands go
 * through the shared HTTP command/config API so Tab 1 and Tab 2 stay in sync.
 * Point `client` at an Orange Pi origin later; this module does not read
 * simulation-only scene routes.
 */

import { adaptTelemetry, mockupColormap } from "./telemetry_adapter.js";

const $ = (id) => document.getElementById(id);

function syncSliderVisual(el) {
  if (!el) return;
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const val = Number(el.value);
  const pct = max > min ? Math.min(100, Math.max(0, ((val - min) / (max - min)) * 100)) : 0;
  el.style.setProperty("--pct", `${pct.toFixed(2)}%`);
}

function fmt(n, d = 1) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  return Number(n).toFixed(d);
}

function algoLabel(value) {
  if (value === "das") return "DAS";
  if (value === "clean") return "CLEAN";
  return "DAS+DR";
}

export class DetectionTab {
  constructor(root, client) {
    this.root = root;
    this.client = client;
    this.buffers = {};
    this.view = null;
    this.lastState = null;
    this.dynamicRangeDb = 24;
    this.cameraOpacity = 1.0;
    this.heatmapOpacity = 0.65;
    this._lastCamOpacity = 1.0;
    this._lastHeatOpacity = 0.65;
    this.autoScroll = true;
    this.logFilter = "ALL";
    this.sidebarTab = "object";
    this.settingsOpen = true;
    this._cfgTimer = 0;
    this._bound = false;
    this.mount();
  }

  mount() {
    this.root.innerHTML = `
      <div class="detect-layout">
        <aside class="detect-side">
          <div class="detect-side-top">
            <div class="detect-side-head">
              <div class="detect-brand">Stetho</div>
              <div class="detect-brand-sub">Detection tool</div>
            </div>
            <div class="detect-subtabs" role="tablist" aria-label="Detection inspector">
              <button type="button" class="detect-subtab active" data-side="object" role="tab" aria-selected="true">
                <svg class="tab-icon" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35">
                  <ellipse cx="8" cy="3.75" rx="4.5" ry="1.75" />
                  <path d="M3.5 3.75v8.5c0 .97 2.01 1.75 4.5 1.75s4.5-.78 4.5-1.75v-8.5" />
                </svg>
                <span class="tab-label">Object</span>
              </button>
              <button type="button" class="detect-subtab" data-side="sensor" role="tab" aria-selected="false">
                <svg class="tab-icon" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="currentColor">
                  <circle cx="8" cy="8" r="1.4" />
                  <circle cx="8" cy="3.5" r="1.05" />
                  <circle cx="8" cy="12.5" r="1.05" />
                  <circle cx="3.5" cy="8" r="1.05" />
                  <circle cx="12.5" cy="8" r="1.05" />
                  <circle cx="4.8" cy="4.8" r="0.95" />
                  <circle cx="11.2" cy="4.8" r="0.95" />
                  <circle cx="4.8" cy="11.2" r="0.95" />
                  <circle cx="11.2" cy="11.2" r="0.95" />
                </svg>
                <span class="tab-label">Sensor</span>
              </button>
            </div>
          </div>
          <div class="detect-side-body">
          <div id="t2-object-card" class="detect-status-card">
            <div class="detect-kv"><span>Can ID</span><b id="t2-can-id" class="mono">—</b></div>
            <div class="detect-kv"><span>Status</span><b id="t2-can-status" class="mono">—</b></div>
            <div class="detect-kv"><span>Belt</span><b id="t2-belt" class="mono">— m/s</b></div>
            <div class="detect-kv"><span>Decision</span><b id="t2-decision" class="mono">—</b></div>
          </div>
          <div id="t2-sensor-card" class="detect-status-card hidden">
            <div class="detect-kv"><span>Array</span><b id="t2-array" class="mono">64 ch</b></div>
            <div class="detect-kv"><span>Health</span><b id="t2-health" class="mono">ok</b></div>
            <div class="detect-kv"><span>Sample rate</span><b id="t2-fs" class="mono">96 kS/s</b></div>
            <div class="detect-kv"><span>Band</span><b id="t2-band" class="mono">40 kHz</b></div>
            <div class="detect-kv"><span>Beamforming</span><b id="t2-bf" class="mono">DAS+DR</b></div>
            <div class="detect-kv"><span>f_alias</span><b id="t2-falias" class="mono">— kHz</b></div>
            <div class="detect-kv"><span>SNR</span><b id="t2-snr" class="mono">— dB</b></div>
          </div>
          <div class="kpi-stack">
            <div class="kpi-card">
              <span>Can Count</span>
              <b id="t2-kpi-cans" class="mono">0</b>
            </div>
            <div class="kpi-card pass">
              <span>Pass</span>
              <b id="t2-kpi-pass" class="mono">0</b>
            </div>
            <div class="kpi-card leak">
              <span>Leak Count</span>
              <b id="t2-kpi-leak" class="mono">0</b>
            </div>
            <div class="kpi-reject mono" id="t2-kpi-reject">reject 0.0%</div>
          </div>
          <div class="detect-transport">
            <button type="button" id="t2-run">Run</button>
            <button type="button" id="t2-pause">Pause</button>
            <button type="button" id="t2-reset">Reset</button>
            <button type="button" id="t2-spawn">Spawn leak</button>
          </div>
          <div class="settings-accordion open" id="t2-settings-card">
            <button type="button" id="t2-settings-toggle" class="settings-toggle" aria-expanded="true" aria-controls="t2-settings">
              <span class="settings-toggle-left">
                <svg class="settings-icon" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
                  <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
                  <circle cx="5.5" cy="4.5" r="1.4" fill="var(--bg-card)" />
                  <circle cx="10.5" cy="8" r="1.4" fill="var(--bg-card)" />
                  <circle cx="6.5" cy="11.5" r="1.4" fill="var(--bg-card)" />
                </svg>
                <span>Settings</span>
              </span>
              <svg class="settings-chevron" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                <path d="m4 6 4 4 4-4" />
              </svg>
            </button>
            <div id="t2-settings" class="detect-settings">
              <div class="settings-body-inner">
                <label class="slider">
                  <span class="slider-head"><span class="slider-label">Threshold</span><span class="slider-val mono" id="t2-val-th">70.0 dB</span></span>
                  <input id="t2-sl-th" type="range" min="40" max="95" step="0.5" value="70" />
                </label>
                <label class="select">Frequency band
                  <select id="t2-sel-band">
                    <option value="20000">20 kHz</option>
                    <option value="25000">25 kHz</option>
                    <option value="31500">31.5 kHz</option>
                    <option value="40000" selected>40 kHz</option>
                    <option value="45000">45 kHz</option>
                  </select>
                </label>
                <label class="select">Algorithm
                  <select id="t2-sel-algo">
                    <option value="das">DAS</option>
                    <option value="dr" selected>DAS+DR</option>
                    <option value="clean">CLEAN</option>
                  </select>
                </label>
                <label class="slider">
                  <span class="slider-head"><span class="slider-label">Dynamic range</span><span class="slider-val mono" id="t2-val-dr">24 dB</span></span>
                  <input id="t2-sl-dr" type="range" min="6" max="48" step="1" value="24" />
                </label>
              </div>
            </div>
          </div>
          </div>
        </aside>

        <section class="detect-main">
          <div class="detect-main-head">
            <div id="t2-maxdb" class="maxdb-badge mono">Max — dB</div>
            <div class="detect-overlay-bar" role="group" aria-label="Overlay opacity controls">
              <div class="overlay-ctrl" id="t2-cam-ctrl">
                <button type="button" id="t2-cam-toggle" class="overlay-eye" title="Toggle camera view" aria-pressed="true">
                  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">
                    <rect x="1.75" y="4" width="9" height="8" rx="1.5" />
                    <path d="M10.75 6.8 14.25 4.8v6.4l-3.5-2" />
                  </svg>
                  <span>Camera</span>
                </button>
                <input id="t2-sl-cam-op" type="range" min="0" max="100" step="1" value="100" aria-label="Camera opacity" />
                <span id="t2-val-cam-op" class="overlay-val mono">100%</span>
              </div>
              <span class="overlay-sep" aria-hidden="true"></span>
              <div class="overlay-ctrl" id="t2-heat-ctrl">
                <button type="button" id="t2-heat-toggle" class="overlay-eye" title="Toggle heatmap" aria-pressed="true">
                  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
                    <circle cx="8" cy="8" r="2" fill="currentColor" stroke="none" />
                    <circle cx="8" cy="8" r="4.6" opacity="0.7" />
                    <circle cx="8" cy="8" r="6.8" opacity="0.4" />
                  </svg>
                  <span>Heatmap</span>
                </button>
                <input id="t2-sl-heat-op" type="range" min="0" max="100" step="1" value="65" aria-label="Heatmap opacity" />
                <span id="t2-val-heat-op" class="overlay-val mono">65%</span>
              </div>
            </div>
            <div class="detect-peak-meta mono" id="t2-peak-xy">U — mm · V — mm</div>
          </div>
          <div class="detect-plots">
            <canvas id="t2-camera" class="detect-cam"></canvas>
            <canvas id="t2-heatmap" class="detect-heat"></canvas>
            <canvas id="t2-colorbar" class="detect-cbar"></canvas>
            <canvas id="t2-profile-x" class="detect-prof-x"></canvas>
            <canvas id="t2-profile-y" class="detect-prof-y"></canvas>
          </div>
        </section>

        <aside class="detect-log">
          <div class="detect-log-head">
            <h2>System Log</h2>
            <div class="detect-log-tools">
              <select id="t2-log-filter" title="Filter">
                <option value="ALL">All</option>
                <option value="PASS">PASS</option>
                <option value="LEAK">LEAK</option>
                <option value="KICK">KICK</option>
                <option value="CONFIG">CONFIG</option>
                <option value="INFO">INFO</option>
              </select>
              <label class="check"><input type="checkbox" id="t2-autoscroll" checked /> Auto</label>
              <button type="button" id="t2-clear-log">Clear</button>
            </div>
          </div>
          <ol id="t2-log-list" class="detect-log-list mono"></ol>
        </aside>
      </div>
    `;
    this.bind();
    this.resize();
  }

  bind() {
    if (this._bound) return;
    this._bound = true;
    this.root.querySelectorAll(".detect-subtab").forEach((btn) => {
      btn.addEventListener("click", () => this.setSidebar(btn.dataset.side));
    });
    $("t2-settings-toggle").onclick = () => {
      this.settingsOpen = !this.settingsOpen;
      $("t2-settings-card").classList.toggle("open", this.settingsOpen);
      $("t2-settings-toggle").setAttribute("aria-expanded", this.settingsOpen ? "true" : "false");
    };
    $("t2-run").onclick = () => this.cmd("run");
    $("t2-pause").onclick = () => this.cmd("pause");
    $("t2-reset").onclick = () => this.cmd("reset");
    $("t2-spawn").onclick = () => this.cmd("spawn_can", { leak: true });
    $("t2-clear-log").onclick = () => this.cmd("clear_log");
    $("t2-autoscroll").onchange = (ev) => {
      this.autoScroll = ev.target.checked;
    };
    $("t2-log-filter").onchange = (ev) => {
      this.logFilter = ev.target.value;
      this.renderLog(this.client.logs);
    };
    $("t2-sl-th").addEventListener("input", () => {
      const el = $("t2-sl-th");
      $("t2-val-th").textContent = `${fmt(el.value, 1)} dB`;
      syncSliderVisual(el);
      this.queueConfig({ threshold_db: Number(el.value) });
    });
    $("t2-sel-band").onchange = (ev) => this.queueConfig({ f_hz: Number(ev.target.value) });
    $("t2-sel-algo").onchange = (ev) => this.queueConfig({ algorithm: ev.target.value });
    $("t2-sl-dr").addEventListener("input", () => {
      const el = $("t2-sl-dr");
      this.dynamicRangeDb = Number(el.value);
      $("t2-val-dr").textContent = `${this.dynamicRangeDb} dB`;
      syncSliderVisual(el);
      this.draw();
    });
    const setLayerOpacity = (layer, pct) => {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      const isCam = layer === "cam";
      const val = clamped / 100;
      if (isCam) {
        this.cameraOpacity = val;
        if (val > 0) this._lastCamOpacity = val;
      } else {
        this.heatmapOpacity = val;
        if (val > 0) this._lastHeatOpacity = val;
      }
      const sl = $(isCam ? "t2-sl-cam-op" : "t2-sl-heat-op");
      const out = $(isCam ? "t2-val-cam-op" : "t2-val-heat-op");
      const btn = $(isCam ? "t2-cam-toggle" : "t2-heat-toggle");
      const ctrl = $(isCam ? "t2-cam-ctrl" : "t2-heat-ctrl");
      if (sl) {
        sl.value = String(clamped);
        syncSliderVisual(sl);
      }
      if (out) out.textContent = `${clamped}%`;
      if (btn) btn.setAttribute("aria-pressed", val > 0 ? "true" : "false");
      if (ctrl) ctrl.classList.toggle("muted", val <= 0);
      this.draw();
    };
    $("t2-sl-cam-op").addEventListener("input", (ev) => setLayerOpacity("cam", ev.target.value));
    $("t2-sl-heat-op").addEventListener("input", (ev) => setLayerOpacity("heat", ev.target.value));
    $("t2-cam-toggle").addEventListener("click", () => {
      const next = this.cameraOpacity > 0 ? 0 : Math.round((this._lastCamOpacity || 1) * 100);
      setLayerOpacity("cam", next);
    });
    $("t2-heat-toggle").addEventListener("click", () => {
      const next = this.heatmapOpacity > 0 ? 0 : Math.round((this._lastHeatOpacity || 0.65) * 100);
      setLayerOpacity("heat", next);
    });
    syncSliderVisual($("t2-sl-th"));
    syncSliderVisual($("t2-sl-dr"));
    syncSliderVisual($("t2-sl-cam-op"));
    syncSliderVisual($("t2-sl-heat-op"));
    $("t2-heatmap").addEventListener("click", (ev) => this.onHeatClick(ev));
    window.addEventListener("resize", () => this.resize());
  }

  setSidebar(name) {
    this.sidebarTab = name;
    this.root.querySelectorAll(".detect-subtab").forEach((btn) => {
      const on = btn.dataset.side === name;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    $("t2-object-card").classList.toggle("hidden", name !== "object");
    $("t2-sensor-card").classList.toggle("hidden", name !== "sensor");
  }

  async cmd(name, args) {
    try {
      await this.client.command(name, args);
    } catch (err) {
      console.error(err);
    }
  }

  queueConfig(payload) {
    clearTimeout(this._cfgTimer);
    this._cfgTimer = setTimeout(() => {
      this.client.patchConfig(payload).catch((err) => console.error(err));
    }, 80);
  }

  onShow() {
    this.resize();
    this.draw();
  }

  resize() {
    this.draw();
  }

  update(client) {
    if (!client?.state) {
      this.renderLog(client?.logs || []);
      return;
    }
    this.lastState = client.state;
    this.view = adaptTelemetry(client.state, this.buffers);
    this.buffers = this.view.buffers;
    this.syncControls(this.view);
    this.renderSidebar(this.view);
    this.renderLog(client.logs);
    this.draw();
  }

  syncControls(view) {
    const th = $("t2-sl-th");
    if (document.activeElement !== th && view.thresholdDb != null) {
      th.value = String(view.thresholdDb);
      $("t2-val-th").textContent = `${fmt(view.thresholdDb, 1)} dB`;
      syncSliderVisual(th);
    }
    const algo = $("t2-sel-algo");
    if (document.activeElement !== algo && view.algorithm) algo.value = view.algorithm;
    const band = $("t2-sel-band");
    if (document.activeElement !== band && view.fHz) {
      const match = [...band.options].find((o) => Number(o.value) === Number(view.fHz));
      if (match) band.value = match.value;
    }
  }

  renderSidebar(view) {
    $("t2-can-id").textContent = view.objectCanId == null ? "—" : String(view.objectCanId);
    $("t2-can-status").textContent = view.objectStatus || "—";
    $("t2-belt").textContent = view.beltSpeed == null ? "— m/s" : `${fmt(view.beltSpeed, 2)} m/s`;
    const decision = $("t2-decision");
    decision.textContent = view.objectDecision || "—";
    decision.classList.toggle("bad", view.objectDecision === "LEAK");
    decision.classList.toggle("ok", view.objectDecision === "PASS");
    $("t2-array").textContent = `${view.channels} ch`;
    $("t2-health").textContent = view.health;
    $("t2-fs").textContent = `${Math.round(view.fsHz / 1000)} kS/s`;
    $("t2-band").textContent = `${fmt(view.fHz / 1000, 1)} kHz`;
    $("t2-bf").textContent = algoLabel(view.algorithm);
    $("t2-falias").textContent = view.fAliasHz == null ? "— kHz" : `${fmt(view.fAliasHz / 1000, 2)} kHz`;
    $("t2-snr").textContent = view.snrDb == null ? "— dB" : `${fmt(view.snrDb, 0)} dB`;
    $("t2-kpi-cans").textContent = String(view.canCount);
    $("t2-kpi-pass").textContent = String(view.passCount);
    $("t2-kpi-leak").textContent = String(view.leakCount);
    $("t2-kpi-reject").textContent = `reject ${fmt(view.rejectRatePct, 1)}%`;
    const badge = $("t2-maxdb");
    const peak = view.maxDb;
    badge.textContent = peak == null ? "Max — dB" : `Max ${fmt(peak, 1)} dB`;
    const alert = peak != null && view.thresholdDb != null && peak >= view.thresholdDb;
    badge.classList.toggle("alert", alert);
    $("t2-peak-xy").textContent =
      `U ${view.peakUM == null ? "—" : fmt(view.peakUM * 1000, 1)} mm · ` +
      `V ${view.peakVM == null ? "—" : fmt(view.peakVM * 1000, 1)} mm`;
  }

  renderLog(logs) {
    const list = $("t2-log-list");
    if (!list) return;
    const rows = (logs || []).filter((ev) => this.logFilter === "ALL" || ev.category === this.logFilter);
    const html = rows.map((ev) => {
      const cat = ev.category || "INFO";
      return `<li><span class="log-badge ${cat.toLowerCase()}">${cat}</span>` +
        `<span class="log-line">${ev.t_wall || ""}: ${escapeHtml(ev.message || "")}</span></li>`;
    }).join("");
    if (list.dataset.sig !== html) {
      list.innerHTML = html;
      list.dataset.sig = html;
    }
    if (this.autoScroll) list.scrollTop = list.scrollHeight;
  }

  plotLayout() {
    const heat = $("t2-heatmap");
    const wrap = heat?.parentElement;
    if (!wrap) return null;
    const rect = wrap.getBoundingClientRect();
    const left = 48;
    const right = 156;
    const top = 12;
    const bottom = 108;
    const cbar = 16;
    const gap = 8;
    const plotW = Math.max(40, rect.width - left - right - cbar - gap);
    const plotH = Math.max(40, rect.height - top - bottom);
    return { rect, left, right, top, bottom, cbar, gap, plotW, plotH };
  }

  prep(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const parent = canvas.parentElement;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(10, Math.round(rect.width * dpr));
    const h = Math.max(10, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
  }

  draw() {
    if (!$("t2-heatmap")) return;
    const layout = this.plotLayout();
    if (!layout) return;
    this.drawCamera(layout);
    this.drawHeatmap(layout);
    this.drawColorbar(layout);
    this.drawProfileX(layout);
    this.drawProfileY(layout);
  }

  plotBounds(view) {
    return {
      vMin: view?.vMin ?? -0.12,
      vMax: view?.vMax ?? 0.12,
      uMin: view?.uMin ?? -0.08,
      uMax: view?.uMax ?? 0.09,
    };
  }

  drawCamera(layout) {
    const canvas = $("t2-camera");
    if (!canvas) return;
    const { ctx, w, h } = this.prep(canvas);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);

    const alpha = Math.max(0, Math.min(1, this.cameraOpacity));
    if (alpha <= 0.001) return;

    const { left, top, plotW, plotH } = layout;
    const bounds = this.plotBounds(this.view);
    const vSpan = Math.max(bounds.vMax - bounds.vMin, 1e-4);
    const uSpan = Math.max(bounds.uMax - bounds.uMin, 1e-4);
    const toX = (yWorld) => left + (((0.100 - yWorld) - bounds.vMin) / vSpan) * plotW;
    const toY = (zWorld) => top + (1 - ((zWorld - 0.090) - bounds.uMin) / uSpan) * plotH;
    const pxPerM_X = plotW / vSpan;
    const pxPerM_Y = plotH / uSpan;

    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, plotW, plotH);
    ctx.clip();
    ctx.globalAlpha = alpha;

    // Industrial optical backdrop facing the belt from SonicCam-64 (X = 0.335 m -> -X)
    const bg = ctx.createLinearGradient(0, top, 0, top + plotH);
    bg.addColorStop(0, "#14171c");
    bg.addColorStop(0.55, "#0f1115");
    bg.addColorStop(1, "#1c2026");
    ctx.fillStyle = bg;
    ctx.fillRect(left, top, plotW, plotH);

    // Subtle overhead inspection light pool centered on the array axis (Y = 100 mm)
    const cx = toX(0.100);
    const cy = toY(0.095);
    const glow = ctx.createRadialGradient(cx, cy, plotW * 0.04, cx, cy, plotW * 0.62);
    glow.addColorStop(0, "rgba(180, 198, 218, 0.14)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(left, top, plotW, plotH);

    // Subtle optical calibration grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const gx = left + (plotW * i) / 6;
      ctx.beginPath();
      ctx.moveTo(gx, top);
      ctx.lineTo(gx, top + plotH);
      ctx.stroke();
    }
    for (let i = 1; i < 4; i++) {
      const gy = top + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(left, gy);
      ctx.lineTo(left + plotW, gy);
      ctx.stroke();
    }

    // Detection window guides (Y_WINDOW_ENTER = 160 mm, Y_WINDOW_EXIT = 70 mm)
    const winL = toX(0.160);
    const winR = toX(0.070);
    ctx.fillStyle = "rgba(76, 195, 138, 0.045)";
    ctx.fillRect(winL, top, Math.max(0, winR - winL), plotH);
    ctx.strokeStyle = "rgba(76, 195, 138, 0.28)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(winL, top);
    ctx.lineTo(winL, top + plotH);
    ctx.moveTo(winR, top);
    ctx.lineTo(winR, top + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Array & kicker station centerline ticks
    const kickX = toX(0.005);
    ctx.strokeStyle = "rgba(229, 169, 60, 0.35)";
    ctx.beginPath();
    ctx.moveTo(kickX, top + plotH - 14);
    ctx.lineTo(kickX, top + plotH);
    ctx.stroke();

    // Conveyor belt surface strip hint along the bottom edge
    const beltH = Math.max(6, Math.min(12, plotH * 0.032));
    ctx.fillStyle = "rgba(38, 128, 68, 0.55)";
    ctx.fillRect(left, top + plotH - beltH, plotW, beltH);
    ctx.fillStyle = "rgba(216, 221, 227, 0.32)";
    const beltPhase = ((this.lastState?.t_sim_s || 0) * (this.lastState?.belt?.v_belt_m_s || 0)) % 0.05;
    for (let yM = -0.05; yM <= 0.25; yM += 0.05) {
      const mx = toX(yM - beltPhase);
      ctx.fillRect(mx - 2, top + plotH - beltH + 1, 4, beltH - 2);
    }

    // Pneumatic kicker rod silhouette at (Y = 0, Z = 40 mm)
    const strokeS = Math.max(0, Math.min(1, this.lastState?.actuator?.stroke_s || 0));
    const rodX = toX(0.0);
    const rodY = toY(0.040);
    const rodScale = 1 + strokeS * 0.28;
    const rodR = Math.max(8, 0.017 * pxPerM_X * rodScale);
    const rodGrad = ctx.createRadialGradient(rodX - rodR * 0.25, rodY - rodR * 0.25, 2, rodX, rodY, rodR);
    rodGrad.addColorStop(0, strokeS > 0.05 ? "#f2c65e" : "#8c929a");
    rodGrad.addColorStop(1, strokeS > 0.05 ? "#7a5812" : "#30343a");
    ctx.fillStyle = rodGrad;
    ctx.beginPath();
    ctx.arc(rodX, rodY, rodR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Aerosol cans projected onto the inspection plane (sorted far -> near along X)
    const cans = Array.isArray(this.lastState?.cans) ? [...this.lastState.cans] : [];
    cans.sort((a, b) => (a.x_m || 0) - (b.x_m || 0));
    for (const can of cans) {
      const canXWorld = can.x_m || 0;
      const canYWorld = can.y_m || 0;
      const dist = Math.max(0.14, 0.335 - canXWorld);
      const persp = Math.max(0.75, Math.min(1.45, 0.335 / dist));
      const radiusM = 0.0225 * persp;
      const halfW = radiusM * pxPerM_X;
      const cxCan = toX(canYWorld);
      if (cxCan + halfW < left - 12 || cxCan - halfW > left + plotW + 12) continue;

      const bottomZ = 0.00058;
      const bodyTopZ = bottomZ + 0.166 * persp;
      const capTopZ = bottomZ + 0.178 * persp;
      const yBottom = toY(bottomZ);
      const yTop = toY(bodyTopZ);
      const yCapTop = toY(capTopZ);
      const bodyH = Math.max(8, yBottom - yTop);
      const xLeft = cxCan - halfW;

      const leaking = !!can.leak_source;
      const rejected = can.state === "REJECTED" || can.state === "REJECTING" || canXWorld > 0.001;

      // Ground contact shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.36)";
      ctx.fillRect(xLeft - 2, top + plotH - beltH - 1, halfW * 2 + 4, 4);

      // Metallic cylindrical body gradient
      const bodyGrad = ctx.createLinearGradient(xLeft, 0, xLeft + halfW * 2, 0);
      if (rejected) {
        bodyGrad.addColorStop(0, "#4f341b");
        bodyGrad.addColorStop(0.28, "#d4914a");
        bodyGrad.addColorStop(0.55, "#b36c2a");
        bodyGrad.addColorStop(1, "#3d2511");
      } else if (leaking) {
        bodyGrad.addColorStop(0, "#4e2226");
        bodyGrad.addColorStop(0.28, "#df6b70");
        bodyGrad.addColorStop(0.55, "#b34449");
        bodyGrad.addColorStop(1, "#3d181c");
      } else {
        bodyGrad.addColorStop(0, "#383d44");
        bodyGrad.addColorStop(0.26, "#cfd5dc");
        bodyGrad.addColorStop(0.45, "#a6adb6");
        bodyGrad.addColorStop(0.82, "#596069");
        bodyGrad.addColorStop(1, "#2a2e34");
      }
      ctx.fillStyle = bodyGrad;
      ctx.fillRect(xLeft, yTop, halfW * 2, bodyH);

      // Subtle vertical edge highlight
      ctx.strokeStyle = leaking
        ? "rgba(240, 90, 95, 0.55)"
        : rejected
          ? "rgba(229, 169, 60, 0.5)"
          : "rgba(255, 255, 255, 0.16)";
      ctx.lineWidth = 1;
      ctx.strokeRect(xLeft + 0.5, yTop + 0.5, halfW * 2 - 1, bodyH - 1);

      // Shoulder crimp band & spray cap dome
      const rimH = Math.max(3, 0.005 * pxPerM_Y * persp);
      ctx.fillStyle = "rgba(230, 234, 240, 0.45)";
      ctx.fillRect(xLeft - 1, yTop - rimH * 0.5, halfW * 2 + 2, rimH);

      const capW = halfW * 1.48;
      const capGrad = ctx.createLinearGradient(cxCan - capW * 0.5, 0, cxCan + capW * 0.5, 0);
      capGrad.addColorStop(0, "#4a4f57");
      capGrad.addColorStop(0.32, "#dfe3e8");
      capGrad.addColorStop(1, "#2c3036");
      ctx.fillStyle = capGrad;
      ctx.fillRect(cxCan - capW * 0.5, yCapTop, capW, Math.max(4, yTop - yCapTop));

      // Can ID label
      if (halfW >= 12) {
        ctx.fillStyle = "rgba(0, 0, 0, 0.52)";
        ctx.fillRect(cxCan - 14, Math.min(top + plotH - beltH - 18, yBottom - 26), 28, 14);
        ctx.fillStyle = "#f2f3f5";
        ctx.font = '500 10px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = "center";
        ctx.fillText(`#${can.can_id}`, cxCan, Math.min(top + plotH - beltH - 8, yBottom - 16));
      }

      // Leak pinhole marker projected onto the camera frame
      if (leaking) {
        const angRad = ((can.pinhole_angle_deg || 0) * Math.PI) / 180;
        const pyM = canYWorld + 0.0225 * Math.sin(angRad);
        const pzM = can.pinhole_z_m ?? 0.067;
        const pxPin = toX(pyM);
        const pyPin = toY(pzM);
        const frontFacing = Math.cos(angRad) >= -0.1;
        ctx.beginPath();
        ctx.arc(pxPin, pyPin, 5, 0, Math.PI * 2);
        if (frontFacing) {
          ctx.fillStyle = "rgba(255, 85, 51, 0.9)";
          ctx.fill();
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1.25;
          ctx.stroke();
        } else {
          ctx.strokeStyle = "rgba(255, 85, 51, 0.75)";
          ctx.setLineDash([2, 2]);
          ctx.lineWidth = 1.25;
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    // Subtle optical camera corner brackets & CAM indicator
    const brk = 10;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(left + 6, top + 6 + brk); ctx.lineTo(left + 6, top + 6); ctx.lineTo(left + 6 + brk, top + 6);
    ctx.moveTo(left + plotW - 6 - brk, top + 6); ctx.lineTo(left + plotW - 6, top + 6); ctx.lineTo(left + plotW - 6, top + 6 + brk);
    ctx.moveTo(left + 6, top + plotH - 6 - brk); ctx.lineTo(left + 6, top + plotH - 6); ctx.lineTo(left + 6 + brk, top + plotH - 6);
    ctx.moveTo(left + plotW - 6 - brk, top + plotH - 6); ctx.lineTo(left + plotW - 6, top + plotH - 6); ctx.lineTo(left + plotW - 6, top + plotH - 6 - brk);
    ctx.stroke();

    ctx.fillStyle = "rgba(10, 10, 12, 0.62)";
    ctx.fillRect(left + 12, top + 10, 44, 16);
    ctx.fillStyle = "#4cc38a";
    ctx.beginPath();
    ctx.arc(left + 20, top + 18, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(242, 243, 245, 0.88)";
    ctx.font = '600 9.5px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = "left";
    ctx.fillText("CAM", left + 26, top + 21.5);

    ctx.restore();
  }

  scaleRange(view) {
    const hi = view?.maxDb != null ? view.maxDb : 80;
    const lo = hi - this.dynamicRangeDb;
    return { lo, hi, span: Math.max(hi - lo, 1e-3) };
  }

  drawHeatmap(layout) {
    const canvas = $("t2-heatmap");
    const { ctx, w, h } = this.prep(canvas);
    ctx.clearRect(0, 0, w, h);
    const view = this.view;
    const { left, top, plotW, plotH } = layout;

    const heatAlpha = Math.max(0, Math.min(1, this.heatmapOpacity));
    if (view && view.map.length && heatAlpha > 0.001) {
      const n = view.gridN;
      const off = this._heatCanvas || document.createElement("canvas");
      off.width = n;
      off.height = n;
      this._heatCanvas = off;
      const octx = off.getContext("2d");
      const img = octx.createImageData(n, n);
      const { lo, span } = this.scaleRange(view);
      for (let vi = 0; vi < n; vi++) {
        for (let ui = 0; ui < n; ui++) {
          const val = view.map[vi * n + ui];
          const t = (val - lo) / span;
          const [r, g, b] = mockupColormap(t);
          const px = vi;
          const py = n - 1 - ui;
          const i = (py * n + px) * 4;
          img.data[i] = r;
          img.data[i + 1] = g;
          img.data[i + 2] = b;
          img.data[i + 3] = 255;
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.save();
      ctx.globalAlpha = heatAlpha;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(off, left, top, plotW, plotH);
      ctx.restore();
    }

    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.strokeRect(left + 0.5, top + 0.5, plotW, plotH);
    if (!view || !view.map.length) return;

    this.drawAxes(ctx, layout, view);
    this.drawCrosshair(ctx, layout, view);
  }

  drawAxes(ctx, layout, view) {
    const { left, top, plotW, plotH } = layout;
    ctx.fillStyle = "#8a8a8a";
    ctx.font = '10px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    const ticks = 5;
    for (let i = 0; i < ticks; i++) {
      const t = i / (ticks - 1);
      const vMm = (view.vMin + (view.vMax - view.vMin) * t) * 1000;
      const x = left + t * plotW;
      ctx.fillText(vMm.toFixed(0), x, top + plotH + 14);
      const uMm = (view.uMin + (view.uMax - view.uMin) * (1 - t)) * 1000;
      const y = top + t * plotH;
      ctx.textAlign = "right";
      ctx.fillText(uMm.toFixed(0), left - 6, y + 3);
      ctx.textAlign = "center";
    }
    ctx.fillStyle = "#b0b0b0";
    ctx.fillText("V (mm)  travel", left + plotW / 2, top + plotH + 28);
    ctx.save();
    ctx.translate(12, top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("U (mm)  height", 0, 0);
    ctx.restore();
  }

  drawCrosshair(ctx, layout, view) {
    const n = view.gridN;
    const cu = view.crosshair?.u_index ?? (n >> 1);
    const cv = view.crosshair?.v_index ?? (n >> 1);
    const x = layout.left + ((cv + 0.5) / n) * layout.plotW;
    const y = layout.top + (1 - (cu + 0.5) / n) * layout.plotH;
    const alert = view.maxDb != null && view.maxDb >= view.thresholdDb;
    ctx.strokeStyle = alert ? "#f05a5f" : "rgba(244,244,244,0.85)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, layout.top);
    ctx.lineTo(x, layout.top + layout.plotH);
    ctx.moveTo(layout.left, y);
    ctx.lineTo(layout.left + layout.plotW, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawColorbar(layout) {
    const canvas = $("t2-colorbar");
    const { ctx, w, h } = this.prep(canvas);
    ctx.clearRect(0, 0, w, h);
    const view = this.view;
    const { lo, hi } = this.scaleRange(view);
    const x = layout.left + layout.plotW + layout.gap;
    const y = layout.top;
    const bw = layout.cbar;
    const bh = layout.plotH;
    for (let i = 0; i < bh; i++) {
      const t = 1 - i / Math.max(bh - 1, 1);
      const [r, g, b] = mockupColormap(t);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x, y + i, bw, 1);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.strokeRect(x + 0.5, y + 0.5, bw, bh);
    ctx.fillStyle = "#b0b0b0";
    ctx.font = '10px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.fillRect(x + bw + 2, y, 22, 12);
    ctx.fillRect(x + bw + 2, y + bh / 2 - 6, 22, 12);
    ctx.fillRect(x + bw + 2, y + bh - 12, 22, 12);
    ctx.fillStyle = "#d0d0d0";
    ctx.fillText(hi.toFixed(0), x + bw + 4, y + 9);
    ctx.fillText(((hi + lo) / 2).toFixed(0), x + bw + 4, y + bh / 2 + 3);
    ctx.fillText(lo.toFixed(0), x + bw + 4, y + bh - 2);
  }

  profileBounds(view) {
    const { lo, hi } = this.scaleRange(view);
    return { lo: lo - 2, hi: hi + 2 };
  }

  drawProfileX(layout) {
    const canvas = $("t2-profile-x");
    const { ctx, w, h } = this.prep(canvas);
    ctx.clearRect(0, 0, w, h);
    const view = this.view;
    const x0 = layout.left;
    const y0 = layout.top + layout.plotH + 36;
    const pw = layout.plotW;
    const ph = Math.max(48, layout.bottom - 48);
    ctx.fillStyle = "#050505";
    ctx.fillRect(x0, y0, pw, ph);
    ctx.strokeStyle = "rgba(255,255,255,0.11)";
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, pw, ph);
    if (!view || !view.profileX.length) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, pw, ph);
    ctx.clip();
    const { lo, hi } = this.profileBounds(view);
    this.strokeProfile(ctx, view.profileX, x0, y0, pw, ph, lo, hi, true);
    this.strokeThreshold(ctx, view.thresholdDb, x0, y0, pw, ph, lo, hi, true);
    ctx.restore();
  }

  drawProfileY(layout) {
    const canvas = $("t2-profile-y");
    const { ctx, w, h } = this.prep(canvas);
    ctx.clearRect(0, 0, w, h);
    const view = this.view;
    const x0 = layout.left + layout.plotW + layout.gap + layout.cbar + 48;
    const y0 = layout.top;
    const pw = Math.max(56, layout.right - layout.cbar - 44);
    const ph = layout.plotH;
    ctx.fillStyle = "#050505";
    ctx.fillRect(x0, y0, pw, ph);
    ctx.strokeStyle = "rgba(255,255,255,0.11)";
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, pw, ph);
    if (!view || !view.profileY.length) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, pw, ph);
    ctx.clip();
    const { lo, hi } = this.profileBounds(view);
    this.strokeProfile(ctx, view.profileY, x0, y0, pw, ph, lo, hi, false);
    this.strokeThreshold(ctx, view.thresholdDb, x0, y0, pw, ph, lo, hi, false);
    ctx.restore();
  }

  strokeProfile(ctx, values, x0, y0, pw, ph, lo, hi, horizontal) {
    ctx.beginPath();
    ctx.strokeStyle = "#f4f4f4";
    ctx.lineWidth = 1.25;
    const n = values.length;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const db = values[i];
      const u = Math.max(0, Math.min(1, (db - lo) / Math.max(hi - lo, 1e-3)));
      if (horizontal) {
        const x = x0 + t * pw;
        const y = y0 + (1 - u) * ph;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      } else {
        const y = y0 + (1 - t) * ph;
        const x = x0 + u * pw;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }

  strokeThreshold(ctx, threshold, x0, y0, pw, ph, lo, hi, horizontal) {
    if (threshold == null) return;
    const u = Math.max(0, Math.min(1, (threshold - lo) / Math.max(hi - lo, 1e-3)));
    ctx.strokeStyle = "rgba(240,90,95,0.85)";
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    if (horizontal) {
      const y = y0 + (1 - u) * ph;
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + pw, y);
    } else {
      const x = x0 + u * pw;
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y0 + ph);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  onHeatClick(ev) {
    const layout = this.plotLayout();
    const view = this.view;
    if (!layout || !view) return;
    const canvas = $("t2-heatmap");
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    if (x < layout.left || x > layout.left + layout.plotW) return;
    if (y < layout.top || y > layout.top + layout.plotH) return;
    const n = view.gridN;
    const vIndex = Math.max(0, Math.min(n - 1, Math.floor(((x - layout.left) / layout.plotW) * n)));
    const uIndex = Math.max(0, Math.min(n - 1, Math.floor((1 - (y - layout.top) / layout.plotH) * n)));
    this.client.send({ type: "crosshair", u_index: uIndex, v_index: vIndex });
  }
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
