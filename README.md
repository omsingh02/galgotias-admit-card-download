# Admit Card

Sign in with the OTP your portal sends, pick the exam, download the admit card PDF. Optionally complete open class
feedback first: you see the exact turns and subjects and must confirm, because submission cannot be undone.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FOWNER%2Fadmit-card&project-name=admit-card&repository-name=admit-card&env=APP_TOKEN&envDescription=Portal%20app%20token%20%28kept%20on%20the%20server%2C%20never%20sent%20to%20browsers%29)

## One-click deploy (2 minutes)
1. Push this folder to GitHub: `gh repo create admit-card --public --source=. --push`
2. Run `npm run deploy-link` and open the link it prints (or replace `OWNER` in the button above with your GitHub username).
3. Vercel asks for **APP_TOKEN**, your portal app token. Paste it and deploy. No build step, nothing else to configure.

Netlify also works: import the repo and set `APP_TOKEN`. `netlify/functions/relay.mjs` serves `/api/relay` with a rate limit of 120 requests per minute per IP.

## Try it without the real portal
`npm run demo` starts a local mock portal at http://localhost:3000. Use any 10-digit number and the code `123456`.

## How it works
- `public/` is a static site. All portal logic (`core.js`) runs in the browser.
- `lib/relay.js` is the only server code: an allow-listed pass-through to the portal. It stores nothing, follows no
  redirects, accepts only same-origin POSTs, and talks only to `api.icloudems.com` and the student's own
  `<client>.icloudems.com`.
- `APP_TOKEN` stays in the server environment. The student's session token lives in `sessionStorage` and is gone when the tab closes.

## Test
`npm test` (Node 20+): relay rules, contact helpers, and a full sign-in, feedback and PDF run against the mock portal.

## Know before you share
- Not yet tried against the real portal. The first real OTP login is the first real test.
- Anyone with the URL can use the relay with your app token, so share the link only with students.
- Free tiers pause a site when monthly limits are exceeded. One college's load should sit well inside them.

Built by AKO Labs. Archivo font by Omnibus-Type, SIL OFL (`public/fonts/OFL.txt`).
