# Kopor launch review · 2 January 2027

**Recommendation — continue the private pilot.** Use Demo for training and verify every spoken amount. No production release, invitations, withdrawals, transfers or real merchant transactions were made during this review.

## Release inventory

- [Repository](https://github.com/AbdulaiBah479/kopor) main was 0ab4f28 at inspection. The previous scanner branch was merged in PR 45. Main included a year-boundary fix at 7e7cde9. The changes after that revision affected GitHub workflows.
- [Public app](https://abdulaibah479.github.io/kopor/) returned HTTP 200 with its main script, manifest and service worker. The clean 384 px browser showed the demo entry, HTTPS and HSTS. The page includes a content security policy. The worker was still installing at 20 seconds on one attempt. On a fresh run it reached readiness in 28.5 seconds, controlled the next load and reopened offline. One offline resource request failed. There were no uncaught page errors.
- [Cloudflare job](https://github.com/AbdulaiBah479/kopor/actions/runs/53069436280) skipped publication. The optional kopor.pages.dev URL did not resolve. Use the GitHub Pages link. The [hosted CI](https://github.com/AbdulaiBah479/kopor/actions/runs/53069436349), [backup restore](https://github.com/AbdulaiBah479/kopor/actions/runs/53128039102) and [Android](https://github.com/AbdulaiBah479/kopor/actions/runs/53069436313) jobs completed.
- Published Android test build 133 came from 7e7cde9. Verified the GitHub APK digest and expected signing certificate. Installed over 129 on the Galaxy A17, target SDK 36. Confirmed the active index matched the package and there was no controlling web worker.
- [QA build 134](https://github.com/AbdulaiBah479/kopor/actions/runs/53221442985) uses b177ee0 on qa/january-2027. It adds a scan confirmation card, a short best-effort beep, exact-match product details and reminder verification. These changes have not been deployed to main.

Build 134 was installed in place over 133 after verifying the GitHub artifact digest and the existing Android certificate. Android reported 2.0.0.134 and cold launch took 2.44 seconds. The loaded index matched the APK. SHA-256 of the test APK is `7173c427b3d84516a6621f2943ed84ebc2eac09f600e7b18fe1b52f41f7a447b`.

### A17 reminder retest on 134

| Stage | Morning | Evening |
| --- | ---: | ---: |
| Initially off | 0 | 0 |
| Enabled | 7 | 7 |
| Second check | 7 | 7 |
| Turned off | 0 | 0 |

The evening selector showed 19:00. Restored the in-app schedule to off. Android notification permission remains granted. These are plugin queue counts. A full week of delivery was not observed.

## Results

| Area | Evidence and limits |
| --- | --- |
| A17 on 133 | Opened 31 demo destinations, including public terms and privacy. No horizontal overflow or blank headings detected. This was a navigation check. |
| Notifications | User allowed Android notifications. A single local probe arrived, and tapping it opened Reminders. The app showed daily reminders enabled before the native queue contained any daily entries. Android paused during scheduling. The cause of the missing entries was not fully isolated. Disabled the demo schedule and verified no daily or probe entries remained. OS permission stayed granted. |
| QA changes | Daily setup waits for the requested IDs in the pending queue. It uses approximate delivery if exact alarms are unavailable. Tests cover both permission states, a missing queue, 14 expected IDs and cancellation. Actual scheduled time may vary. |
| A17 records on 134 | The eight products and one Le 50 Maggie cash sale remained. All 210 sale and product combinations reconciled with matching stock movements. |
| Payment simulation | The standalone offline practice page from build 124 kept the ledger at zero for pending, wrong-reference, invalid-key and failed events. Success added Le 50 once. A repeated notice left Le 50. This does not exercise real settlement. |
| Unit, data and tooling | Baseline 392 unit tests and 50 database checks passed. QA branch 394 unit tests passed. Client and server type checks, ESLint, dependency usage, production build and size checks passed. npm audit reported zero known vulnerabilities for the locked dependencies on the review date. |
| Performance budget | QA first load 233.1 of 290 KB gzipped. Offline copy 1587 of 1600 KB. Just 13 KB remain in the offline budget. |
| Functional workflows | 90 passed on main and on QA. Sales, returns, stock, OCR, credit, staff, payroll, groups, loans, savings, reports, tax, PDF and spreadsheet downloads, PIN and offline reopening included. Seven cloud-dependent paths used skips or fallbacks. Wallet and payment claims used simulated responses. |
| Browser coverage | Main crawler tapped 317 controls across 30 screens. QA passed automated accessibility and both strict light and dark checks. The new touch script exercised 150 route and size combinations, 90 additional layout checks across English, Krio and French, five cancelled checkouts and six offline reloads. |
| Backup | Password-protected backup restored twice in an isolated second profile. Six tables matched. No duplicates or changes to the existing demo. |
| Scanner | QR and EAN-13 samples decoded in Chrome when the simulated native detector returned no result. Camera tracks stopped and the result card was visible. On 134, the A17 tester confirmed both the highlighted card and audible beep with the striped test code. Difficult real labels still need field checks. |
| Voice last | Offline lab passed 100-prompt inventory, consent, simulated recording, discard, CSV and scoring checks. Simulated repayment, no automatic sale customer, missing quantity, correction and cancellation checks passed. The isolated browser recorded exactly one corrected Le 500 sale at two units of Le 250. Live speech was deferred at the tester’s request. These results do not measure real Krio accuracy. |

## Repeat

Use Node 24 with the committed lockfile, Chrome and Edge. From the repository run the following in a test checkout with no live account credentials.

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
```

## Before broader release

1. A17 setup and cancellation passed on 134. Still check delivery at a scheduled time with the phone locked and persistence after a user-approved device restart. The one-time probe alone does not establish recurring delivery.
2. With consenting test accounts, check staff invitations, real cross-device sync and offline conflict handling. Test the physical printer and camera with shop packaging.
3. Use a configured Monime sandbox for provider authentication, status reconciliation and duplicate events. No provider credentials or real transfers were used here.
4. Finish with real Krio speakers. Record time to words and time to preview separately. Include the Le 500 versus Le 1,700 example and check the customer field before saving. Keep recordings private and optional.
