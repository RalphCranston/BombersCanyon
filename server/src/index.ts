import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import selfsigned from 'selfsigned';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const isProd = process.argv.includes('--prod');
const PORT = isProd ? Number(process.env.PORT ?? 8443) : Number(process.env.PORT ?? 8787);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
};

function getOrCreateCert(): { key: string; cert: string } {
  const certsDir = path.join(rootDir, 'certs');
  const keyPath = path.join(certsDir, 'key.pem');
  const certPath = path.join(certsDir, 'cert.pem');
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return {
      key: fs.readFileSync(keyPath, 'utf8'),
      cert: fs.readFileSync(certPath, 'utf8'),
    };
  }
  fs.mkdirSync(certsDir, { recursive: true });
  const generated = selfsigned.generate(
    [{ name: 'commonName', value: 'BombersCanyon LAN' }],
    { days: 365, keySize: 2048, algorithm: 'sha256' },
  );
  fs.writeFileSync(keyPath, generated.private, 'utf8');
  fs.writeFileSync(certPath, generated.cert, 'utf8');
  return { key: generated.private, cert: generated.cert };
}

function serveStatic(distDir: string, req: http.IncomingMessage, res: http.ServerResponse): void {
  const rawUrl = (req.url ?? '/').split('?')[0];
  if (rawUrl === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, mode: isProd ? 'prod' : 'dev' }));
    return;
  }
  if (!isProd) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, message: 'Bombers Canyon WS server (dev)' }));
    return;
  }

  const relPath = rawUrl === '/' ? 'index.html' : rawUrl.replace(/^\/+/, '');
  const resolved = path.resolve(distDir, relPath);
  if (!resolved.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let target = resolved;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(distDir, 'index.html');
  }
  if (!fs.existsSync(target)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
}

const distDir = path.join(rootDir, 'client', 'dist');
const server: http.Server | https.Server = isProd
  ? https.createServer(getOrCreateCert(), (req, res) => serveStatic(distDir, req, res))
  : http.createServer((req, res) => serveStatic(distDir, req, res));

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'hello', serverTime: Date.now() }));
  ws.on('message', (data) => {
    try {
      const parsed = JSON.parse(data.toString());
      ws.send(JSON.stringify({ type: 'echo', payload: parsed, serverTime: Date.now() }));
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON' }));
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const proto = isProd ? 'https' : 'http';
  console.log(`[server] listening on ${proto}://0.0.0.0:${PORT} (ws path /ws)`);
});
