// Thin WebSocket wrapper with a promise based connect and callbacks.
export class Net {
  constructor(handlers = {}) {
    this.ws = null;
    this.handlers = handlers;
    this.connected = false;
    this.url = '';
    this.intentional = false;
    this.latency = 0;
    this._pingTimer = null;
  }

  connect(url) {
    return new Promise((resolve, reject) => {
      this.url = url;
      this.intentional = false;
      let settled = false;
      let ws;
      try { ws = new WebSocket(url); } catch (e) { reject(new Error('Bad address')); return; }
      this.ws = ws;
      const to = setTimeout(() => {
        if (!settled) { settled = true; try { ws.close(); } catch (e) { /* ignore */ } reject(new Error('No answer from the host')); }
      }, 4500);
      ws.onopen = () => {
        if (settled) return;
        settled = true; clearTimeout(to);
        this.connected = true;
        this._startPing();
        resolve();
      };
      ws.onerror = () => {
        if (!settled) { settled = true; clearTimeout(to); reject(new Error('Could not connect')); }
      };
      ws.onclose = (ev) => {
        clearTimeout(to);
        const was = this.connected;
        this.connected = false;
        this._stopPing();
        if (!settled) { settled = true; reject(new Error('Could not connect')); return; }
        if (this.ws === ws && this.handlers.onClose) this.handlers.onClose(ev, was && !this.intentional);
      };
      ws.onmessage = (ev) => {
        if (this.ws !== ws) return;
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.type === 'pong' && typeof msg.t === 'number') {
          this.latency = Math.round(performance.now() - msg.t);
          return;
        }
        if (this.handlers.onMessage) this.handlers.onMessage(msg);
      };
    });
  }

  _startPing() {
    this._stopPing();
    this._pingTimer = setInterval(() => {
      if (this.connected) this.send({ type: 'ping', t: performance.now() });
    }, 2000);
  }
  _stopPing() {
    if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
  }

  send(obj) {
    if (this.ws && this.connected && this.ws.readyState === 1) {
      try { this.ws.send(JSON.stringify(obj)); } catch (e) { /* ignore */ }
    }
  }

  close() {
    this.intentional = true;
    this._stopPing();
    if (this.ws) {
      const w = this.ws;
      this.ws = null;
      this.connected = false;
      try { w.close(); } catch (e) { /* ignore */ }
    }
  }
}
