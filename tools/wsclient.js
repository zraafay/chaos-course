// Small raw WebSocket client (RFC 6455) used by the automated tests.
// Checks Sec-WebSocket-Accept strictly, sends masked frames, reads text frames.
import net from 'node:net';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(opcode, payload) {
  const len = payload.length;
  let head;
  if (len < 126) { head = Buffer.allocUnsafe(2); head[1] = 0x80 | len; }
  else if (len < 65536) { head = Buffer.allocUnsafe(4); head[1] = 0x80 | 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.allocUnsafe(10); head[1] = 0x80 | 127; head.writeBigUInt64BE(BigInt(len), 2); }
  head[0] = 0x80 | opcode;
  const mask = crypto.randomBytes(4);
  const body = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) body[i] = payload[i] ^ mask[i & 3];
  return Buffer.concat([head, mask, body]);
}

export function connect(port, host = '127.0.0.1', path = '/ws', timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const expect = crypto.createHash('sha1').update(key + GUID).digest('base64');
    const socket = net.connect(port, host);
    let buf = Buffer.alloc(0);
    let ready = false;
    let closed = false;
    let frag = null;
    const em = new EventEmitter();
    const pending = new Map();
    const waiters = [];
    const last = {};
    const client = {
      last,
      close() {
        if (closed) return;
        closed = true;
        try { socket.write(frame(8, Buffer.alloc(0))); } catch (e) { /* ignore */ }
        try { socket.end(); } catch (e) { /* ignore */ }
        setTimeout(() => { try { socket.destroy(); } catch (e) { /* ignore */ } }, 100);
      },
      send(obj) {
        if (closed || !ready) return;
        try { socket.write(frame(1, Buffer.from(JSON.stringify(obj), 'utf8'))); } catch (e) { /* ignore */ }
      },
      sendRaw(text) {
        if (closed || !ready) return;
        try { socket.write(frame(1, Buffer.from(String(text), 'utf8'))); } catch (e) { /* ignore */ }
      },
      on(type, fn) { em.on(type, fn); return client; },
      waitFor(type, ms = 6000, pred = null) {
        const list = pending.get(type) || [];
        for (let i = 0; i < list.length; i++) {
          if (!pred || pred(list[i])) { const [m] = list.splice(i, 1); return Promise.resolve(m); }
        }
        return new Promise((res, rej) => {
          const w = { type, pred, res, rej };
          w.to = setTimeout(() => {
            const idx = waiters.indexOf(w);
            if (idx >= 0) waiters.splice(idx, 1);
            rej(new Error('timeout waiting for ' + type));
          }, ms);
          waiters.push(w);
        });
      },
      drain(type) { const arr = pending.get(type) || []; pending.set(type, []); return arr; },
      get closed() { return closed; },
      get open() { return ready && !closed; },
    };

    function dispatch(m) {
      last[m.type] = m;
      for (let i = 0; i < waiters.length; i++) {
        const w = waiters[i];
        if (w.type === m.type && (!w.pred || w.pred(m))) {
          waiters.splice(i, 1);
          clearTimeout(w.to);
          w.res(m);
          return;
        }
      }
      const arr = pending.get(m.type) || [];
      arr.push(m);
      if (arr.length > 400) arr.shift();
      pending.set(m.type, arr);
      em.emit('msg', m);
    }

    function parse() {
      while (true) {
        if (buf.length < 2) return;
        const b0 = buf[0], b1 = buf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        let mask = null;
        if (masked) { if (buf.length < off + 4) return; mask = buf.subarray(off, off + 4); off += 4; }
        if (buf.length < off + len) return;
        const payload = Buffer.from(buf.subarray(off, off + len));
        if (mask) for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
        buf = buf.subarray(off + len);
        if (opcode === 0x8) { client.close(); return; }
        if (opcode === 0x9) { try { socket.write(frame(0xA, payload)); } catch (e) { /* ignore */ } continue; }
        if (opcode === 0xA) continue;
        if (opcode === 0x1 || opcode === 0x0) {
          frag = frag ? Buffer.concat([frag, payload]) : payload;
          if (fin) {
            const text = frag.toString('utf8');
            frag = null;
            let m = null;
            try { m = JSON.parse(text); } catch (e) { /* ignore */ }
            if (m && typeof m === 'object') dispatch(m);
          }
        }
      }
    }

    socket.on('connect', () => {
      socket.write(
        'GET ' + path + ' HTTP/1.1\r\n' +
        'Host: ' + host + ':' + port + '\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        'Sec-WebSocket-Key: ' + key + '\r\n' +
        'Sec-WebSocket-Version: 13\r\n\r\n'
      );
    });
    socket.on('data', (chunk) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      if (!ready) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx < 0) return;
        const head = buf.subarray(0, idx).toString('utf8');
        buf = buf.subarray(idx + 4);
        const lines = head.split('\r\n');
        if (!/^HTTP\/1\.1 101/.test(lines[0])) { reject(new Error('bad handshake: ' + lines[0])); socket.destroy(); return; }
        const headers = {};
        for (let i = 1; i < lines.length; i++) {
          const p = lines[i].indexOf(':');
          if (p > 0) headers[lines[i].slice(0, p).trim().toLowerCase()] = lines[i].slice(p + 1).trim();
        }
        if (headers['sec-websocket-accept'] !== expect) {
          reject(new Error("bad Sec-WebSocket-Accept"));
          socket.destroy();
          return;
        }
        ready = true;
        resolve(client);
      }
      parse();
    });
    socket.on('error', (err) => { if (!ready) reject(err); });
    socket.on('close', () => {
      closed = true;
      em.emit('close');
      for (const w of waiters.splice(0)) { clearTimeout(w.to); w.rej(new Error('socket closed while waiting for ' + w.type)); }
      if (!ready) reject(new Error('connection closed before handshake'));
    });
    socket.setTimeout(timeoutMs, () => { if (!ready) { socket.destroy(); reject(new Error('connect timeout')); } });
    setTimeout(() => { if (!ready) { socket.destroy(); reject(new Error('connect timeout')); } }, timeoutMs).unref();
  });
}
