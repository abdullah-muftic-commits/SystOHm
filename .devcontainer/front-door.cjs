/*
 * Holds the public demo ports (3000 and 1234) from the moment the container starts, and passes every
 * connection through to the app on its internal ports (3100 and 1235).
 *
 * Why: GitHub opens its port forwards when the codespace starts. If nothing answers at that moment, the
 * forward can stay dead and shows HTTP 502 even after the app is up. This process always answers, and it
 * keeps running while the app is rebuilt or restarted.
 *
 * Connections are passed through byte for byte, so WebSockets, streaming and headers are untouched.
 */
const net = require('node:net');

// The container starts this as root; it needs no privileges.
if (process.getuid?.() === 0) { try { process.setgid(1000); process.setuid(1000); } catch { /* no such user: keep going */ } }

const ROUTES = [[3000, 3100], [1234, 1235]];
const PING = 'GET /__front-door ';

const reply = (status, type, body) =>
  `HTTP/1.1 ${status}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n${body}`;

const STARTING = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="4">
<title>SystOHm Connect is starting</title>
<body style="margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;font:18px/1.5 system-ui,sans-serif;color:#17191f;background:#fff">
<h1 style="margin:0;font-size:36px;letter-spacing:-.02em">SystOHm Connect is starting</h1>
<p style="max-width:32em">This page opens the app by itself when it is ready. The first start takes several minutes, later ones about a minute.</p>
<p style="max-width:32em;color:#555b66">Still here after ten minutes? Run <code>npm run demo</code> in the codespace terminal and read its last lines.</p>`;

for (const [port, target] of ROUTES) {
  const server = net.createServer((client) => {
    client.on('error', () => client.destroy());
    client.setTimeout(30_000, () => client.destroy()); // only until the first bytes arrive
    client.once('data', (first) => {
      client.setTimeout(0);
      if (first.toString('latin1', 0, PING.length) === PING) { client.end(reply('200 OK', 'text/plain', 'front door\n')); return; }
      client.pause();
      let connected = false;
      const app = net.connect(target, '127.0.0.1');
      app.on('connect', () => { connected = true; app.write(first); client.pipe(app); app.pipe(client); });
      app.on('error', () => {
        if (connected || client.destroyed) client.destroy();
        else client.end(reply('503 Service Unavailable', 'text/html', STARTING));
      });
      app.on('close', () => { if (connected) client.end(); });
      client.on('close', () => app.destroy());
    });
  });
  // An app started by an older version may hold the port for a moment while it stops.
  server.on('error', (e) => { console.error(`front door: port ${port}: ${e.message}`); setTimeout(() => server.listen(port), 1000); });
  server.on('listening', () => console.log(`front door: ${port} -> ${target}`));
  server.listen(port);
}
