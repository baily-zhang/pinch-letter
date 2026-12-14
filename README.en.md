# Pinch Letter · 指尖情书

[中文](README.md)

Turn on your camera, tap a finger with your thumb, and the word on that fingertip pops up and is spoken. Put the eight fingers together and you have a love letter.

- Every finger's word and effect (kiss, hearts, flowers) is editable, a two-hand heart has a surprise, and there are face filters
- Send the letter as a single link; the recipient reveals it finger by finger
- A static web app: no backend, no build step, hand tracking (MediaPipe) runs in the browser

## Deploy with your agent

Send this to a coding agent such as Claude Code or Codex:

```text
Deploy https://github.com/baily-zhang/pinch-letter for me.
Follow the AGENTS.md in the repo, then give me the HTTPS link.
```

## Try it

Needs Node 20.12 or newer and no dependencies:

```bash
git clone https://github.com/baily-zhang/pinch-letter
cd pinch-letter
npm start          # http://localhost:5173
```

- The app is at `/app/`; without a camera, watch the demo at `/app/?demo`
- Force a language with `?lang=en` or `?lang=zh`
- On a phone: `npm run start:phone`, join the same network, open the https address printed in the terminal and accept the self-signed certificate warning (needs `openssl`)

The first camera start loads about 23 MB of model and WASM.

## Gestures and keys

Your thumb is the "pen": tap the index, middle, ring or pinky finger of the same hand, eight words across both hands. Say the whole line in order to get the full sentence and every effect. Touch both index tips and both thumb tips (index on top) to make a heart. If a pinch will not register, clicking the word on the fingertip works too.

Two more easter eggs: seesaw both hands, one up while the other goes down ("6 7": the finger words step aside and each hand says "huss" as it reaches the top; put your own at `assets/sounds/huss-left.wav` and `huss-right.wav`); or fill a phone screen with the default yellow 🦶 and show it to the camera (only that emoji; it matches best when both devices use the same emoji font, such as Apple's). Neither has been tuned on a real camera yet; add `?debug` to the URL to see the readings. To change the foot sound, put a short clip you have the right to use at `assets/sounds/foot.wav` (ignored by git); without it a synthesised squeak plays.

| Key | Action | Key | Action |
|---|---|---|---|
| `E` | words and voice panel | `R` | start / stop recording |
| `K` | hand lines | `S` | snapshot |
| `F` | next filter | `1`–`8` | trigger a finger |
| `C` | switch camera | `Enter` | finish typing the name |
| `M` | mirror the view | `Esc` | close the panel |

## Write a letter

1. Open the app and type their name.
2. Press `E`, pick a ready-made line or edit each finger's word and effect (up to 16 characters per word, 24 per name).
3. Under "Send it", add your name and press "Copy letter link".

The whole letter is encoded in the `#l=…` part of the link. Browsers do not send that part to the server, but it is **not encrypted**: anyone who has the link (including the chat app carrying it) can read it. A `localhost` link only opens on your own computer, so [deploy](#deploy) first. Your voice recordings do not travel with the link.

## Voices

The panel offers three:

- **System voice** (default): built into the browser, nothing to set up. It cannot be captured in recorded videos.
- **My recordings** (zero setup, recommended): press ● next to each word and say it (4 seconds at most). Clips stay in this browser on this device and are captured in videos.
- **AI voice**: only when running locally with `npm start`; a static deployment does not have it.

### Qwen (Alibaba Cloud DashScope)

```bash
cp .env.example .env      # set DASHSCOPE_API_KEY
npm start                 # in the app press E and choose "AI voice"
```

International accounts also set `DASHSCOPE_BASE_URL=https://dashscope-intl.aliyuncs.com`. The default model is `qwen-audio-3.1-tts-flash` and the default voice `longanhuan_v3.1`.

The Qwen path follows the official docs but **has not been tested with a real API key**. If the default host fails, set `DASHSCOPE_BASE_URL` to the workspace domain shown in your console (like `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com`).

**Clone your own voice**: record 10–20 seconds of one person speaking clearly (WAV 16-bit / MP3 / M4A, 60 s at most, no more than 10 MB, at least 16 kHz), then:

```bash
node scripts/clone-voice.mjs me.wav myvoice --yes-this-is-my-voice
```

Add the printed `QWEN_TTS_VOICE=…` line to `.env` and restart `npm start`. A cloned voice only works with the `QWEN_TTS_MODEL` it was created for. Creating a voice is free; synthesis is billed. The recording is uploaded to Alibaba Cloud.

**Only clone your own voice, or one whose owner has explicitly consented.**

### Other OpenAI-compatible servers / fully local

Set `TTS_BASE_URL` in `.env` (it takes priority over Qwen), plus `TTS_API_KEY`, `TTS_MODEL`, `TTS_VOICE` and `TTS_EXTRA` (JSON merged into the request body) as needed.

These two local cloning options are **not tested by this project**; they are pointers only:

- mlx-audio (Apple Silicon):

  ```bash
  pip install "mlx-audio[server]"
  mlx_audio.server --port 8000
  ```

  ```ini
  TTS_BASE_URL=http://127.0.0.1:8000/v1
  TTS_MODEL=mlx-community/VoxCPM2-bf16
  TTS_EXTRA='{"ref_audio":"/abs/path/me.wav","ref_text":"what you say in the clip"}'
  ```

- IndexTTS-2.5 (Bilibili's IndexTeam): mainly for NVIDIA / CUDA; released under the bilibili Model Use License (not Apache or MIT); no OpenAI-style server built in, so it needs a thin wrapper.

The voice proxy spends your credits, so by default it only answers this computer. To use the AI voice from a phone (`start:phone`), set `TTS_ALLOW_REMOTE=1`; anyone on the network who can reach the server can then use it.

## Camera troubleshooting

| Symptom | Fix |
|---|---|
| "Secure connection needed" | Cameras only work on `https://` and `localhost`; for a LAN address use `npm run start:phone` |
| Blank in WeChat or Douyin | In-app browsers usually block the camera. Copy the link into Safari or Chrome |
| Permission denied | Allow Camera from the address bar icon. iPhone: Settings > Safari > Camera. Mac: System Settings > Privacy & Security > Camera |
| Camera in use | Close meeting and camera apps, then retry |
| Model failed to load | Reload; make sure `vendor/` is complete (`npm run check`) |
| Phone cannot open https after changing networks | Delete `.cert/` and run `npm run start:phone` again |

## Deploy

Any static HTTPS host works. There is no build step: publish the repository root. Configs for Vercel, Netlify, Cloudflare Pages and GitHub Pages (manual trigger) are included. Steps are in [AGENTS.md](AGENTS.md).

When uploading from a local folder with a command-line tool, do not upload `.env` (AGENTS.md shows a safe way).

## Privacy

- Camera frames are processed in your browser. This project does not upload them and has no analytics scripts.
- The MediaPipe library, per its own notice (`vendor/mediapipe/NOTICE`), sends performance and usage metrics (not the video) to Google. The app page's Content-Security-Policy only allows connections to its own origin, which is meant to block that request (you may see a CSP error in the console).
- Settings and your recordings are stored in this browser. Snapshots and videos leave the device only if you save or share them.
- With "AI voice", the words to be spoken are sent to the voice service you configured. Some browsers synthesize their system voices online, which sends the text to the browser vendor.
- Letter links are not encrypted (see above). Your web host sees ordinary access logs.

## Credits

Inspired by a "handtracking letter" clip posted on Douyin by 小饼干 lilian.chiuuu. This is an independent implementation with its own code and art.

Hand and face tracking by [MediaPipe](https://github.com/google-ai-edge/mediapipe); the typeface is Poppins.

## License

[MIT](LICENSE). Third-party components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The song clips (`assets/songs`) and lyrics used by songs mode (`app/?songs`) are not covered by MIT: the author states they have bought the rights, and no licence to copy, share or deploy them is passed on. In a fork, replace them with material you are allowed to use.
