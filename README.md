<div align="center">
  <img src="public/icon-192.png" alt="Admit Card logo" width="76" height="76" />
  <h1>Galgotias University Admit Card Download</h1>
  <p>Unofficial, zero-storage web tool to sign in via OTP, clear pending class feedback in the background with live progress, and download your admit card PDF.</p>
  <p>
    <a href="https://galgotias-admit-card-download.vercel.app"><strong>Live App</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="#local-demo"><strong>Local Demo</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="#deploy"><strong>Deploy</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="LICENSE"><strong>MIT License</strong></a>
  </p>
  <p>
    <a href="https://galgotias-admit-card-download.vercel.app">
      <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fgalgotias-admit-card-download.vercel.app%2Fapi%2Fstats%3Fbadge%3Dusers&style=flat" alt="Students served" />
    </a>
    &nbsp;
    <a href="https://galgotias-admit-card-download.vercel.app">
      <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fgalgotias-admit-card-download.vercel.app%2Fapi%2Fstats%3Fbadge%3Ddownloads&style=flat" alt="Admit cards downloaded" />
    </a>
  </p>
  <p>
    <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fomsingh02%2Fgalgotias-admit-card-download&project-name=galgotias-admit-card-download&repository-name=galgotias-admit-card-download&env=APP_TOKEN&envDescription=Portal%20app%20token%20%28kept%20on%20the%20server%2C%20never%20sent%20to%20browsers%29">
      <img src="https://vercel.com/button" alt="Deploy with Vercel" />
    </a>
  </p>
</div>

> Unofficial student utility. Not affiliated with Galgotias University or iCloudEMS.

---

## What it does

1. **OTP sign-in** — Enter the mobile number or college email registered on your student portal and verify the 6-digit code.
2. **Background feedback check & completion** — Automatically checks for open class feedback turns while loading exam options. If feedback is pending, it submits turns sequentially with live progress (with a **Pause** option to pick a different rating or comment).
3. **Direct admit card PDF** — As soon as feedback is already complete or finishes submitting, it downloads the admit card PDF directly to your device.

## Architecture & privacy

| Layer | File(s) | Responsibility |
| --- | --- | --- |
| Static client | [`public/`](public) | Single-page UI (`index.html`, `app.js`, `core.js`, `style.css`). Holds your session token only in `sessionStorage` until the tab closes. |
| Serverless proxy | [`lib/relay.js`](lib/relay.js), [`api/relay.js`](api/relay.js) | Strict same-origin `POST` pass-through to `api.icloudems.com` and `<client>.icloudems.com`. Refuses redirects, enforces 64 KiB body caps, and stores zero data. |
| Telemetry &amp; rate limiting | [`api/stats.ts`](api/stats.ts), [`lib/stats.ts`](lib/stats.ts), [`lib/redis.ts`](lib/redis.ts) | Upstash Redis HyperLogLog student counter, PDF download counter, Shields badge JSON, and sliding-window rate limits (zero PII stored). |
| Vercel routing | [`vercel.json`](vercel.json) | Pins functions to `bom1` (Mumbai) for `gustudentapp.icloudems.com` compatibility and sets `Content-Security-Policy` + `no-referrer` headers. |
| Netlify support | [`netlify/functions/relay.mjs`](netlify/functions/relay.mjs) | Drop-in wrapper with 120 req/min per-IP rate limiting. |
| Mock portal & tests | [`dev/`](dev), [`test/app.test.js`](test/app.test.js) | Offline mock student portal and Node test suite (`node:test`). |

`APP_TOKEN` lives strictly in the server environment and is never sent to browsers.

## Local demo

Run without touching the real university portal (Node 20+):

```bash
npm run demo
```

Opens a mock portal at `http://localhost:3000`. Use any 10-digit number and OTP code `123456`.

## Tests

```bash
npm test
```

Runs relay security rules, contact validation, feedback submission step callbacks, PDF extraction, and full mock-portal integration.

## Deploy

1. Click **Deploy with Vercel** above (or import in Netlify).
2. Set **`APP_TOKEN`** in Environment Variables (`.env.example`).
3. Keep **`regions: ["bom1"]`** in [`vercel.json`](vercel.json) when deploying to Vercel—`gustudentapp.icloudems.com` blocks non-Indian data center IPs with `403`.
4. Optionally update canonical/sitemap URLs for a custom domain:

```bash
npm run set-domain https://your-domain.com
```

## Notes

- Anyone with the deployed URL can initiate OTP flows through your server `APP_TOKEN`, so share thoughtfully.
- Free serverless plans pause if monthly invocation quotas are exhausted.

## Author

Built by [Om Singh](https://omsingh.me) &middot; [GitHub](https://github.com/omsingh02) &middot; [LinkedIn](https://www.linkedin.com/in/omsingh02) &middot; `contact@omsingh.me`

[MIT](LICENSE) &middot; Archivo font by Omnibus-Type ([SIL OFL](public/fonts/OFL.txt))
