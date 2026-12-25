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
    this.dynamicRangeDb = 24;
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
          <div class="detect-side-head">
            <span class="detect-menu" aria-hidden="true">☰</span>
            <div>
              <div class="detect-brand">Stetho</div>
              <div class="detect-brand-sub">Detection tool</div>
            </div>
          </div>
          <div class="detect-subtabs" role="tablist">
            <button type="button" class="detect-subtab active" data-side="object">Object</button>
            <button type="button" class="detect-subtab" data-side="sensor">Sensor</button>
          </div>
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
          <button type="button" id="t2-settings-toggle" class="settings-toggle">Settings</button>
          <div id="t2-settings" class="detect-settings">
            <label class="slider">Threshold <span class="mono" id="t2-val-th">70.0 dB</span>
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
            <label class="slider">Dynamic range <span class="mono" id="t2-val-dr">24 dB</span>
              <input id="t2-sl-dr" type="range" min="6" max="48" step="1" value="24" />
            </label>
          </div>
        </aside>

        <section class="detect-main">
          <div class="detect-main-head">
            <div id="t2-maxdb" class="maxdb-badge mono">Max — dB</div>
            <div class="detect-peak-meta mono" id="t2-peak-xy">U — mm · V — mm</div>
          </div>
          <div class="detect-plots">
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
      $("t2-settings").classList.toggle("hidden", !this.settingsOpen);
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
      $("t2-val-th").textContent = `${fmt($("t2-sl-th").value, 1)} dB`;
      this.queueConfig({ threshold_db: Number($("t2-sl-th").value) });
    });
    $("t2-sel-band").onchange = (ev) => this.queueConfig({ f_hz: Number(ev.target.value) });
    $("t2-sel-algo").onchange = (ev) => this.queueConfig({ algorithm: ev.target.value });
    $("t2-sl-dr").addEventListener("input", () => {
      this.dynamicRangeDb = Number($("t2-sl-dr").value);
      $("t2-val-dr").textContent = `${this.dynamicRangeDb} dB`;
      this.draw();
    });
    $("t2-heatmap").addEventListener("click", (ev) => this.onHeatClick(ev));
    window.addEventListener("resize", () => this.resize());
  }

  setSidebar(name) {
    this.sidebarTab = name;
    this.root.querySelectorAll(".detect-subtab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.side === name);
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
    const top = 10;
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
    this.drawHeatmap(layout);
    this.drawColorbar(layout);
    this.drawProfileX(layout);
    this.drawProfileY(layout);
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
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    const view = this.view;
    const { left, top, plotW, plotH } = layout;
    ctx.strokeStyle = "rgba(255,255,255,0.11)";
    ctx.strokeRect(left + 0.5, top + 0.5, plotW, plotH);
    if (!view || !view.map.length) return;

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
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, left, top, plotW, plotH);

    this.drawAxes(ctx, layout, view);
    this.drawCrosshair(ctx, layout, view);
  }

  drawAxes(ctx, layout, view) {
    const { left, top, plotW, plotH } = layout;
    ctx.fillStyle = "#8a8a8a";
    ctx.font = "10px JetBrains Mono, monospace";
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
    ctx.font = "10px JetBrains Mono, monospace";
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
