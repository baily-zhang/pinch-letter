# Instructions for coding agents

Pinch Letter is a static web app: plain HTML, CSS and ES modules, no framework, no build step, no npm dependencies. The repository root is the website (`/` landing page, `/app/` the app).

```
index.html, app/index.html   pages
apps/index.html              "our apps" page (the list is in assets/js/apps.js; forks can delete it)
assets/js/                   app code (config.js holds the settings; letter.js and gestures.js are pure and tested)
vendor/                      MediaPipe runtime and models, fonts (served as they are)
scripts/serve.mjs            local server and optional voice proxy
scripts/check.mjs            sanity check
scripts/clone-voice.mjs      create a cloned Qwen voice
test/                        node:test unit tests
```

## Rules

- Never commit `.env`, and never upload it with a deployment. Never put API keys in client code (`index.html`, `app/`, `assets/`).
- Do not add CDNs, remote fonts or scripts, analytics or tracking. Everything is served from this repository.
- Keep the Content-Security-Policy in `app/index.html` limited to `'self'` (plus `blob:` and `data:`). It also blocks the usage metrics MediaPipe would otherwise send to Google.
- Keep URLs in pages and modules relative, so the site also works under a sub-path such as `/pinch-letter/`.
- Publishing makes the site public. Confirm the host and project name with the user before deploying, and let the user sign in themselves.
- Do not run `scripts/clone-voice.mjs` for someone without their say-so: it uploads a voice recording, and only the owner of the voice (or someone with their explicit consent) may clone it.

## Run

Needs Node 20.12 or newer. There is nothing to install.

```bash
npm start              # http://localhost:5173
npm run start:phone    # https on the LAN with a self-signed certificate (needs openssl)
PORT=8080 npm start    # another port
```

Cameras work only on `https://` or `localhost`, and in-app browsers (WeChat, Douyin) block them.

## Verify

```bash
npm test               # unit tests
npm run check          # required files, imports, .env safety, CSP
```

With `npm start` running in another terminal:

```bash
curl -sI http://localhost:5173/app/ | head -n 1                                         # 200
curl -sI http://localhost:5173/vendor/mediapipe/wasm/vision_wasm_internal.wasm | grep -i content-type   # application/wasm
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5173/.env                     # 404
```

Checklist in a browser:

- [ ] `/` loads with no console errors and links to the app
- [ ] `/app/?demo` shows two synthetic hands and the words pop one after another
- [ ] `/app/` asks for the camera and, after allowing it, tracks both hands
- [ ] Tapping a finger with the thumb pops and speaks the word; keys `1`–`8` do the same
- [ ] `E` opens the panel; "Copy letter link" gives a `#l=` link that opens as a letter in a new tab
- [ ] The network tab shows no request to another origin (a CSP error for `odml.pa.googleapis.com` is the policy doing its job)

An agent without a camera can check everything except the two camera items; say so rather than marking them done.

## Deploy

Run `npm test && npm run check` first. No build command; the publish directory is the repository root.

Deploying from Git is safest, because `.env` is not in the repository. Command-line uploads from a working folder can include it, so upload a staged copy without dotfiles:

```bash
SITE="$(mktemp -d)"
rsync -a --exclude='.*' --exclude=node_modules --exclude=local ./ "$SITE"/
```

### Vercel

Import the Git repository (framework preset "Other"), or from the project folder:

```bash
npx vercel          # preview
npx vercel --prod   # production
```

`vercel.json` sets no build, the headers and trailing slashes; `.vercelignore` keeps `.env` out of the upload.

### Netlify

Import the Git repository (settings come from `netlify.toml`), or:

```bash
npx netlify-cli deploy --dir="$SITE"          # draft
npx netlify-cli deploy --dir="$SITE" --prod
```

### Cloudflare Pages

Connect the Git repository (framework "None", build command empty, output directory `/`), or:

```bash
npx wrangler pages project create pinch-letter
npx wrangler pages deploy "$SITE" --project-name pinch-letter
```

Headers come from `_headers`.

### GitHub Pages

1. Push the repository to GitHub.
2. Settings > Pages > Source: **GitHub Actions**.
3. Run the workflow by hand (it never runs on push): Actions > "Deploy to GitHub Pages" > Run workflow, or `gh workflow run pages.yml`.

GitHub Pages cannot set custom headers; the app works without them.

### Any static host or nginx

Copy the files to the web root (`rsync -a --exclude='.*' --exclude=node_modules --exclude=local ./ user@host:/var/www/pinch-letter/`) and serve them over HTTPS. `.mjs` must be served as JavaScript and `.wasm` as `application/wasm`; older nginx `mime.types` files lack `.mjs`.

```nginx
server {
    listen 443 ssl;
    server_name example.com;
    ssl_certificate     /etc/ssl/example.com/fullchain.pem;
    ssl_certificate_key /etc/ssl/example.com/privkey.pem;

    root /var/www/pinch-letter;
    index index.html;
    include /etc/nginx/mime.types;
    add_header Permissions-Policy "camera=(self), microphone=(self)";

    # never serve .env, .git, .cert
    location ~ /\.(?!well-known/) { return 404; }

    location ^~ /vendor/ {
        types {
            text/javascript  js mjs;
            application/wasm wasm;
            font/woff2       woff2;
            text/plain       txt;
        }
        default_type application/octet-stream;
        # add_header here replaces the server-level ones, so repeat them
        add_header Permissions-Policy "camera=(self), microphone=(self)";
        add_header Cache-Control "public, max-age=2592000";
    }
}
```

### After deploying

```bash
URL=https://your-site.example     # include the sub-path, if any
curl -sI "$URL/app/" | grep -iE '^HTTP|permissions-policy'
curl -sI "$URL/vendor/mediapipe/wasm/vision_wasm_internal.wasm" | grep -iE '^HTTP|content-type|cache-control'
curl -s -o /dev/null -w '%{http_code}\n' "$URL/.env"    # must be 404
```

Then run the browser checklist on the deployed URL, on a phone too. The AI voice is not available on static hosting (`/api/tts` exists only in `scripts/serve.mjs`); do not try to recreate it by putting a key in the client.

## Customize

Edit `assets/js/config.js`:

| Export | What it changes |
|---|---|
| `PRESETS` | ready-made lines: 8 `words` and 8 `effects` each, left index to pinky then right |
| `DEFAULTS` | first-visit words, effects, filter, toggles, voice mode |
| `SLOTS` | fingertip label colors (`ink` is `dark` or `light` text) |
| `LIMITS` | longest name and word; an encoded letter must stay under 2000 characters |
| `EFFECTS`, `FILTERS` | a new entry also needs drawing code in `assets/js/render/` and a label in `i18n.js` |

UI text is in `assets/js/i18n.js` (`zh` and `en`). Settings are saved in the browser (`localStorage` key `pl-settings`), so clear it, or use a private window, to see new defaults.

After a change, run `npm test && npm run check` and open `/app/?demo`. Browsers may cache `/vendor/*` for 30 days, so rename or version vendor files when you upgrade them.
