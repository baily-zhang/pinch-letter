#!/usr/bin/env node
// Zero-dependency local server.
//   node scripts/serve.mjs            http://localhost:5173 (camera works on localhost)
//   node scripts/serve.mjs --https    https on your LAN, to test on a phone
// Optional voice server at /api/tts: see .env.example. On a Mac, /api/say reads
// with the system voice and hands back the sound, so recordings can include it.
import { execFile, execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const useHttps = process.argv.includes('--https');
const lan = useHttps || process.argv.includes('--lan');
const port = Number(process.env.PORT) || 5173;
const env = process.env;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

const lanAddresses = () =>
  Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);

// ---- voice server ---------------------------------------------------------

function provider() {
  if (env.TTS_BASE_URL) {
    return { name: 'openai', label: env.TTS_MODEL || 'local', voice: env.TTS_VOICE || 'default' };
  }
  if (env.DASHSCOPE_API_KEY) {
    return { name: 'qwen', label: 'Qwen', voice: env.QWEN_TTS_VOICE || 'longanhuan_v3.1' };
  }
  return null;
}

async function upstream(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${response.status} ${(await response.text()).slice(0, 300)}`);
  return response;
}

async function synthesize(text) {
  const { name, voice } = provider();
  if (name === 'openai') {
    const response = await upstream(`${env.TTS_BASE_URL.replace(/\/$/, '')}/audio/speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(env.TTS_API_KEY && { Authorization: `Bearer ${env.TTS_API_KEY}` }),
      },
      body: JSON.stringify({
        model: env.TTS_MODEL || 'tts-1',
        input: text,
        voice: env.TTS_VOICE || undefined,
        response_format: 'wav',
        ...(env.TTS_EXTRA && JSON.parse(env.TTS_EXTRA)),
      }),
    });
    return Buffer.from(await response.arrayBuffer());
  }
  const base = (env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com').replace(/\/$/, '');
  const response = await upstream(`${base}/api/v1/services/audio/tts/SpeechSynthesizer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.DASHSCOPE_API_KEY}` },
    body: JSON.stringify({
      model: env.QWEN_TTS_MODEL || 'qwen-audio-3.1-tts-flash',
      input: { text, voice, format: 'wav', sample_rate: 24000 },
    }),
  });
  const audioUrl = (await response.json())?.output?.audio?.url;
  if (!audioUrl) throw new Error('voice service returned no audio url');
  return Buffer.from(await (await upstream(audioUrl)).arrayBuffer());
}

const cache = new Map();
let recent = [];

/** The voice server spends your credits, so it only answers this computer. */
function allowed(req) {
  const address = req.socket.remoteAddress ?? '';
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  const local = /^(::1|127\.|::ffff:127\.)/.test(address) && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host);
  if (!local && env.TTS_ALLOW_REMOTE !== '1') return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function tts(req, res) {
  const config = provider();
  if (req.method === 'GET') {
    return json(res, 200, config && allowed(req)
      ? { available: true, provider: config.label, voice: config.voice }
      : { available: false });
  }
  if (req.method !== 'POST' || !config) return json(res, 404, { error: 'no voice server configured' });
  // Requiring JSON forces a CORS preflight, which other websites cannot pass.
  if (!allowed(req) || !req.headers['content-type']?.startsWith('application/json')) {
    return json(res, 403, { error: 'forbidden' });
  }
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 2000) return json(res, 413, { error: 'too long' });
  }
  let text;
  try {
    text = String(JSON.parse(body).text ?? '').trim();
  } catch {
    return json(res, 400, { error: 'bad json' });
  }
  if (!text || text.length > 120) return json(res, 400, { error: 'text must be 1-120 characters' });

  let audio = cache.get(text);
  if (!audio) {
    recent = recent.filter((time) => Date.now() - time < 60_000);
    if (recent.length >= 30) return json(res, 429, { error: 'slow down' });
    recent.push(Date.now());
    try {
      audio = await synthesize(text);
    } catch (error) {
      console.error('voice server:', error.message);
      return json(res, 502, { error: 'voice service failed, see the server log' });
    }
    cache.set(text, audio);
    if (cache.size > 200) cache.delete(cache.keys().next().value);
  }
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': audio.length });
  res.end(audio);
}

// ---- the Mac's own voice --------------------------------------------------

const spoken = new Map();

/** `text` as a WAV file. The text goes in on stdin, never as an argument. */
function speak(text) {
  const dir = mkdtempSync(path.join(tmpdir(), 'pl-say-'));
  const file = path.join(dir, 'say.wav');
  const voice = /[\u3400-\u9fff]/.test(text) ? ['-v', env.SAY_VOICE || 'Tingting'] : [];
  return new Promise((resolve, reject) => {
    const child = execFile('say', [...voice, '-f', '-', '-o', file, '--data-format=LEI16@22050'], { timeout: 15_000 }, (error) => {
      try {
        if (error) reject(error);
        else resolve(readFileSync(file));
      } catch (readError) {
        reject(readError);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
    child.stdin.end(text);
  });
}

async function say(req, res) {
  const here = process.platform === 'darwin' && allowed(req);
  if (req.method === 'GET') return json(res, 200, { available: here });
  if (!here || req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) {
    return json(res, 403, { error: 'forbidden' });
  }
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 2000) return json(res, 413, { error: 'too long' });
  }
  let text;
  try {
    text = String(JSON.parse(body).text ?? '').trim();
  } catch {
    return json(res, 400, { error: 'bad json' });
  }
  if (!text || text.length > 80) return json(res, 400, { error: 'text must be 1-80 characters' });
  let audio = spoken.get(text);
  if (!audio) {
    try {
      audio = await speak(text);
    } catch (error) {
      console.error('say:', error.message);
      return json(res, 500, { error: 'say failed' });
    }
    spoken.set(text, audio);
    if (spoken.size > 200) spoken.delete(spoken.keys().next().value);
  }
  res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': audio.length });
  res.end(audio);
}

// ---- static files ---------------------------------------------------------

function handle(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname);
  } catch {
    return json(res, 400, { error: 'bad path' });
  }
  if (pathname === '/api/tts') return void tts(req, res).catch(() => res.destroy());
  if (pathname === '/api/say') return void say(req, res).catch(() => res.destroy());

  // Never serve dotfiles (.env, .git, .cert).
  if (pathname.split(/[\\/]/).some((part) => part.startsWith('.'))) return json(res, 404, {});
  let file = path.join(root, path.normalize(pathname));
  if (file !== root && !file.startsWith(root + path.sep)) return json(res, 404, {});
  try {
    if (statSync(file).isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.writeHead(301, { Location: `${encodeURI(pathname)}/` });
        return res.end();
      }
      file = path.join(file, 'index.html');
    }
    const { size } = statSync(file);
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'Content-Length': size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Permissions-Policy': 'camera=(self), microphone=(self)',
    });
    createReadStream(file).pipe(res);
  } catch {
    json(res, 404, { error: 'not found' });
  }
}

function certificate() {
  const dir = path.join(root, '.cert');
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  if (!existsSync(cert)) {
    mkdirSync(dir, { recursive: true });
    const names = ['DNS:localhost', 'IP:127.0.0.1', ...lanAddresses().map((a) => `IP:${a}`)];
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365',
      '-subj', '/CN=pinch-letter', '-addext', `subjectAltName=${names.join(',')}`,
      '-keyout', key, '-out', cert,
    ], { stdio: 'ignore' });
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

const server = useHttps ? https.createServer(certificate(), handle) : http.createServer(handle);
server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  const scheme = useHttps ? 'https' : 'http';
  console.log(`pinch-letter  ${scheme}://localhost:${port}/`);
  if (lan) for (const a of lanAddresses()) console.log(`on your LAN   ${scheme}://${a}:${port}/`);
  if (useHttps) console.log('The certificate is self-signed: accept the warning on your phone.');
  console.log(provider() ? `AI voice: ${provider().label}` : 'AI voice: off (see .env.example)');
});
