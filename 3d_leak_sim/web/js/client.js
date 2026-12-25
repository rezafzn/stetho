/** Shared HTTP + WebSocket client. Tab 2 Phase 3 reuses this transport. */
export class StethoClient {
  constructor() {
    this.state = null;
    this.logs = [];
    this.connected = false;
    this.streamHz = 0;
    this._listeners = new Set();
    this._ws = null;
    this._seqTimes = [];
    this._retry = 0;
  }

  onState(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  async get(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`${path} ${res.status}`);
    return res.json();
  }

  async command(cmd, args = {}) {
    const res = await fetch("/api/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cmd, args }),
    });
    const body = await res.json();
    if (!res.ok || body.ok === false) throw new Error(body.error || `command ${cmd} failed`);
    return body;
  }

  async patchConfig(payload) {
    const res = await fetch("/api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.detail?.error || "config patch failed");
    return body;
  }

  connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const url = `${proto}://${location.host}/ws/state`;
    const ws = new WebSocket(url);
    this._ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this._retry = 0;
      this._emit();
    };
    ws.onclose = () => {
      this.connected = false;
      this._emit();
      const wait = Math.min(4000, 400 * 2 ** this._retry++);
      setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => {
      try { ws.close(); } catch (_) { /* ignore */ }
    };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg.type === "state") {
        this.state = msg;
        const now = performance.now();
        this._seqTimes.push(now);
        this._seqTimes = this._seqTimes.filter((t) => now - t < 1000);
        this.streamHz = this._seqTimes.length;
        this._emit();
      } else if (msg.type === "log") {
        this.logs.push(msg);
        if (this.logs.length > 500) this.logs.shift();
        this._emit();
      }
    };
  }

  _emit() {
    for (const fn of this._listeners) fn(this);
  }
}
