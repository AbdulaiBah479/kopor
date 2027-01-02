# Kopor full regression review · 2 January 2027

Starting point was 119f121 on qa/january-2027. The A17 reported version code 134, locked and dozing. Its WebView timed out. No changes were made to the phone, installed app, accounts, printer queues or production site.

## Results by test environment

| Environment | Coverage | Result |
| --- | --- | --- |
| Source and local database | 397 unit tests in 53 files, 50 database checks and simulated Monime webhook | Passed. Includes offline merges, staff access rules, tax, stock, receipts, amounts and payment replay. |
| Build | TypeScript, Edge Functions, lint, Knip, package audit and size | Passed. Audit reported zero known vulnerabilities. Initial download 233.1 KB gzipped and core offline files 1587 KB of the 1600 KB budget. |
| Desktop browser with isolated businesses | 90 workflow checks, encrypted backup and restore, simulated speech | Passed. Two restores matched six tables with no duplicates or changes to the other demo. |
| Input and display | 371 button taps on 30 screens, accessibility checks, light and dark layouts | Passed. The crawler excludes destructive actions, external messages and hardware prompts. Automated checks do not establish full accessibility. |
| Camera simulation | QR and EAN-13 with the native detector deliberately unresponsive | Passed. The fallback read both codes and released both camera tracks. |
| Mobile browser | 150 views at five sizes, 90 localized layouts, five touch checkout previews and six offline reloads | Passed. Touch checkout previews were cancelled. |
| Android package | 30 routes in each of English, Krio and French using web assets from the build 134 APK | Passed. Verified 27 distinct headings and three redirects per language, language persistence on reload and page width. No native bridge was involved. |
| Upgrade simulation | Old worker retirement, updated page and preserved local marker | Passed in Chrome. |
| Voice | Simulated recognition, confirmation, correction and persistence, offline Krio practice lab | Passed. One corrected Orange Money sale of Le 500, two bags at Le 250 with no customer. The lab covered 100 prompts, scoring, CSV, consent and discard. Live latency and speaker accuracy remain open. |

## Offline failures and QA changes

A clean Chrome profile loaded the GitHub Pages release over HTTP 200. When taken offline after the worker was ready, Demo could open but the browser reported errors importing the optional cloud bundle. A second run also missed the guided tour script and style sheet. The published screen checks were inconclusive because of onboarding and a heading lookup timeout. No lost sale was established.

1. The existing local demo lacked cloud settings. After adding a disposable cloud configuration to an isolated browser, Cash Book reproduced two failed module imports on the original build. Background sync now checks connectivity before loading the cloud library, and setup failures use the existing sync error handling.
2. The first-use tour can now fail to download without interrupting Home. It stays eligible for a later visit.
3. The new offline regression enters Demo offline after caching only the application, checks for page errors, writes fixture settings, reopens Cash Book offline, waits through automatic sync and verifies the cloud script downloads after reconnecting. It checks script availability only. No provider session is created.

The QA build passed that regression. The public site and APK still require a separate release and retest.

## Coverage boundaries

Financial, wallet, location, staff and other remote workflows in the local suite use isolated demo data, simulated responses or setup screens. They cannot confirm provider or merchant acceptance. No real payment, SMS, invitation, withdrawal or customer record was used.

Remaining field work includes authenticated sync between independent devices, provider-issued Monime sandbox credentials, actual Bluetooth printing, consenting shops, microphone tests with Krio speakers, and locked-phone recurring reminder delivery across reboot. Earlier A17 evidence is in [the launch review](LAUNCH-REVIEW-2027-01-02.md). See [the field checklist](FIELD-CHECKS-2027-01-02.md) for provider and hardware steps.

## Reproduce

Use Node 24, Chrome and Edge with the lockfile and no live credentials. Supply a trusted local test APK for the final command. The browser production build is created by npm run check. The offline cloud regression is now included in test:e2e.

```sh
npm ci
npm audit
npm run typecheck:server
npm run check
npm run test:crawl
npm run test:a11y
npm run test:ux
node tests/e2e/mobile-review.mjs
node tests/e2e/stock-camera.mjs
node tests/e2e/android-upgrade.mjs
node tests/e2e/krio-lab.mjs
node tests/e2e/apk-demo.mjs ../Kopor-Pilot/kopor-test-134.apk
```
