#!/usr/bin/env node
// Clone your own voice with Qwen and print the line to add to .env.
//   node scripts/clone-voice.mjs <audio.wav|mp3|m4a> [prefix] --yes-this-is-my-voice
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CONSENT = '--yes-this-is-my-voice';
const USAGE = `Usage: node scripts/clone-voice.mjs <audio.wav|mp3|m4a> [prefix] ${CONSENT}
  audio   one clear speaker, 10-20 s recommended (max 60 s), at most 10 MB, 16 kHz or higher
  prefix  letters and digits, at most 10 (default: pinch)`;
const TYPES = { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4' };
const MAX_BYTES = 10 * 1024 * 1024;

class Friendly extends Error {}

function readArguments(argv) {
  const flags = argv.filter((a) => a.startsWith('-'));
  const [file, prefix = 'pinch', ...extra] = argv.filter((a) => !a.startsWith('-'));
  if (flags.includes('--help') || flags.includes('-h')) return null;
  const unknown = flags.filter((f) => f !== CONSENT);
  if (unknown.length) throw new Friendly(`Unknown option: ${unknown.join(' ')}\n\n${USAGE}`);
  if (!file || extra.length) throw new Friendly(USAGE);
  if (!flags.includes(CONSENT)) {
    throw new Friendly(`Missing ${CONSENT}

Only clone your own voice, or one whose owner has explicitly agreed to it.
The recording is uploaded to Alibaba Cloud (DashScope) to create the voice.
If that is fine, run the same command again with ${CONSENT}.`);
  }
  if (!/^[A-Za-z0-9]{1,10}$/.test(prefix)) {
    throw new Friendly(`The prefix must be 1-10 letters or digits, got "${prefix}".`);
  }
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) throw new Friendly(`Unsupported file type: ${file}\nUse a .wav (16-bit), .mp3 or .m4a file.`);
  if (!existsSync(file) || !statSync(file).isFile()) throw new Friendly(`No such file: ${file}`);
  const { size } = statSync(file);
  if (size === 0) throw new Friendly(`The file is empty: ${file}`);
  if (size > MAX_BYTES) {
    throw new Friendly(`The file is ${(size / 1048576).toFixed(1)} MB; the limit is 10 MB. 10-20 s is enough.`);
  }
  return { file, prefix, type };
}

function readConfig() {
  const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
  if (existsSync(envFile)) process.loadEnvFile?.(envFile);
  const env = process.env;
  if (!env.DASHSCOPE_API_KEY) {
    throw new Friendly('DASHSCOPE_API_KEY is not set. Copy .env.example to .env and add your DashScope key.');
  }
  return {
    key: env.DASHSCOPE_API_KEY,
    // Same defaults as scripts/serve.mjs, so the voice matches the model that speaks it.
    base: (env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com').replace(/\/$/, ''),
    model: env.QWEN_TTS_MODEL || 'qwen-audio-3.1-tts-flash',
    local: env.TTS_BASE_URL,
    pollMs: Number(env.CLONE_POLL_MS) || 3000,
    timeoutMs: Number(env.CLONE_TIMEOUT_MS) || 180_000,
  };
}

async function customize(config, input) {
  const url = `${config.base}/api/v1/services/audio/tts/customization`;
  let response;
  let text;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.key}` },
      body: JSON.stringify({ model: 'voice-enrollment', input }),
      signal: AbortSignal.timeout(60_000),
    });
    text = await response.text();
  } catch (error) {
    const reason = error.cause?.code ?? error.cause?.message ?? error.message;
    throw new Friendly(`Could not reach ${config.base} (${reason}). Check your network and DASHSCOPE_BASE_URL.`);
  }
  if (!response.ok) {
    let message = `DashScope answered ${response.status}: ${text.replaceAll(config.key, '***').slice(0, 300)}`;
    if (response.status === 401 || response.status === 403) {
      message += `
Check DASHSCOPE_API_KEY. It must match the region of DASHSCOPE_BASE_URL:
international accounts use https://dashscope-intl.aliyuncs.com`;
    }
    const error = new Friendly(message);
    error.status = response.status;
    throw error;
  }
  try {
    return JSON.parse(text).output ?? {};
  } catch {
    throw new Friendly(`DashScope sent something that is not JSON: ${text.slice(0, 200)}`);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntilReady(config, voiceId) {
  const deadline = Date.now() + config.timeoutMs;
  let last = 'unknown';
  while (Date.now() < deadline) {
    try {
      const { status } = await customize(config, { action: 'query_voice', voice_id: voiceId });
      if (status === 'OK') return;
      if (status === 'UNDEPLOYED') {
        throw Object.assign(
          new Friendly(`The voice ${voiceId} was rejected (UNDEPLOYED). Record a cleaner 10-20 s clip and try again.`),
          { fatal: true },
        );
      }
      last = status ?? 'no status';
    } catch (error) {
      if (error.fatal || [400, 401, 403, 404].includes(error.status)) throw error;
      last = error.message;
    }
    await sleep(config.pollMs);
  }
  throw new Friendly(`Timed out after ${Math.round(config.timeoutMs / 1000)} s; last answer: ${last}
The voice was created with id ${voiceId}. Try it later by adding to .env:
QWEN_TTS_VOICE=${voiceId}`);
}

async function main() {
  const args = readArguments(process.argv.slice(2));
  if (!args) return console.log(USAGE);
  const config = readConfig();
  const audio = `data:${args.type};base64,${readFileSync(args.file).toString('base64')}`;

  console.log(`Uploading ${args.file} to ${config.base} (model ${config.model})…`);
  const output = await customize(config, {
    action: 'create_voice',
    target_model: config.model,
    prefix: args.prefix,
    audio,
    language_hints: ['zh'],
  });
  const voiceId = output.voice_id;
  if (!voiceId) throw new Friendly('DashScope did not return a voice_id.');

  console.log(`Created ${voiceId}. Waiting for it to be ready…`);
  await waitUntilReady(config, voiceId);
  console.log(`\nReady. Add this line to .env, then restart npm start:\n\nQWEN_TTS_VOICE=${voiceId}\n`);
  console.log(`Keep QWEN_TTS_MODEL=${config.model}: the voice only works with that model.`);
  if (config.local) console.log('Note: TTS_BASE_URL is set and takes priority. Remove it to use this voice.');
}

main().catch((error) => {
  console.error(error instanceof Friendly ? error.message : error);
  process.exitCode = 1;
});
