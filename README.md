# Galgotias University Admit Card Download (Unofficial)

Free, open-source tool to download your **Galgotias University admit card** as a PDF. Sign in with the OTP your student
portal (iCloudEMS) sends, pick the session, class and exam, and download. It also fixes the common
**"admit card not showing / feedback pending"** problem: optionally complete your open class feedback first. You see the
exact turns and subjects and must confirm, because submission cannot be undone.

> Unofficial. Not affiliated with Galgotias University or iCloudEMS.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fomsingh02%2Fgalgotias-admit-card-download&project-name=galgotias-admit-card-download&repository-name=galgotias-admit-card-download&env=APP_TOKEN&envDescription=Portal%20app%20token%20%28kept%20on%20the%20server%2C%20never%20sent%20to%20browsers%29)

## One-click deploy
1. Click **Deploy with Vercel** above. Vercel asks for **APP_TOKEN** (your portal app token). Paste it and deploy. No build step.
2. Run `npm run set-domain https://your-domain.com` once, commit, and push, so the canonical URL, sitemap and link previews use your real domain.
3. Add the site to [Google Search Console](https://search.google.com/search-console) and submit `/sitemap.xml` so students can find it.

Netlify also works: import the repo and set `APP_TOKEN`. `netlify/functions/relay.mjs` rate-limits `/api/relay` to 120 requests per minute per IP.

## Try it without the real portal
`npm run demo` starts a local mock portal at http://localhost:3000. Use any 10-digit number and the code `123456`.

## How it works
- `public/` is a static site. All portal logic (`core.js`) runs in the browser.
- `lib/relay.js` is the only server code: an allow-listed pass-through to the portal. It stores nothing, follows no redirects,
  accepts only same-origin POSTs, and talks only to `api.icloudems.com` and the student's own `<client>.icloudems.com`.
- `APP_TOKEN` stays in the server environment. The student's session token lives in `sessionStorage` and is gone when the tab closes.

## Test
`npm test` (Node 20+): relay rules, contact helpers, and a full sign-in, feedback and PDF run against the mock portal.

## Know before you share
- Not yet tried against the real portal. The first real OTP login is the first real test.
- Anyone with the URL can use the relay with your app token, so share the link only with students.
- Free tiers pause a site when monthly limits are exceeded. One college's load should sit well inside them.

## Author
Built by [Om Singh](https://omsingh.me) · [GitHub](https://github.com/omsingh02) · [LinkedIn](https://www.linkedin.com/in/omsingh02) · contact@omsingh.me

MIT licensed. Archivo font by Omnibus-Type, SIL OFL (`public/fonts/OFL.txt`).
