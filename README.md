# nobody

A black, quiet Windows browser for developers and security people. Chromium inside, tor by default, nothing remembered.

## What it does

- **Routes** through a bundled tor, your own proxy (Burp, mitmproxy, ssh) or direct with encrypted DNS. If tor is not ready, nothing leaves the machine.
- **Splits you up.** Every new tab is its own identity with its own cookies, storage, cache, fingerprint noise and tor port. Links opened from a tab stay with it.
- **Blocks** ads, trackers, third party cookies, tracking parameters, beacons, service workers and web pages probing your local network. Plain http is upgraded.
- **Lies** about your timezone, language, screen, cores, memory, GPU, battery and canvas, in pages, frames and workers.
- **Forgets.** Sessions live in memory. Ctrl+Shift+X burns everything and asks tor for new circuits.
- **Works.** Traffic log, request repeater, security header audit, cookie editor, encoders, JWT reader, hashes, and the full Chromium devtools.

It makes no request of its own unless you press a button. Only settings, bookmarks and tor's own state are written to disk.

## What it does not do

It is not Tor Browser. If someone powerful is looking for you, use Tor Browser. nobody runs on Chromium, so its fingerprint does not match the Tor Browser crowd, and your installed fonts and window size can still be measured. Signing in to an account tells that site who you are on any route. Chrome extensions and DRM video such as Netflix do not work.

## Build

Windows 10 or later, Node 24.

    npm install
    node node_modules/electron/install.js
    npm run setup
    npm start
    npm run dist

`npm run setup` downloads tor, checks its SHA-256, and compiles the filter lists. `npm run dist` writes `release/nobody-setup.exe` and `release/nobody-portable.exe`.

## Release for free

Push a tag such as `v0.1.0` to a public GitHub repo. The workflow builds both files and attaches them to a release with checksums. Host `site/` on GitHub Pages or Cloudflare Pages.

Chromium gets security fixes constantly, so ship a new release every time Electron does: `npm install -D electron@latest`, raise the version, tag it. Tor is pinned in `scripts/fetch-tor.mjs`.

The files are not code signed, so SmartScreen warns on first run.

## Keys

| Keys | Action |
| --- | --- |
| Ctrl+L, Ctrl+K | Address, commands |
| Ctrl+T, Ctrl+W, Ctrl+Shift+T | New, close, reopen tab |
| Ctrl+Shift+U | New identity for this tab |
| Ctrl+Shift+X | Burn everything |
| Ctrl+J, F12 | Tools, devtools |
| Alt+S | Shields on or off |
| Ctrl+B, Ctrl+D, Ctrl+F | Sidebar, bookmark, find |
