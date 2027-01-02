# Kopor field readiness · 2 January 2027

QA branch based on 970a441. A17 last verified on 134. No device update or production deployment in this pass. The new merge argument defaults to the existing local database and allows isolated tests.

| Area | Evidence | Remaining field check |
| --- | --- | --- |
| Staff and sync | Two independent IndexedDB stores edited the same contact offline. After simulated acknowledgement, stale and repeated revisions converged to one latest record. Local database policies checked invite code plus phone, cashier restrictions and separation between shops. | Use two consenting accounts in a disposable shop. Invite staff, sell offline, reconnect, check both totals and stock once, remove staff and verify access ends. |
| Monime | Real webhook with simulated provider and database rejected a bad secret and unrelated shop. A claimed completion while the provider reported pending or processing created no sale. Completion and sequential replay gave one Le 500 sale and one audit record. Offline browser practice also rejected a mismatched reference and a failed payment. | Secure test space and test credentials still needed. Check provider authentication, concurrent delivery, interruptions during database writes and reconciliation. Sequential replay alone cannot establish exactly-once settlement. |
| Receipts | Both 58 and 80 mm ESC/POS outputs contained the shop, two bags, Le 500 total, verification code, QR payload and cut command. No compatible thermal printer confirmed. | On a paired printer check paper margins, readable total, QR scan and single copy. No print job was sent. |
| Shop | Browser demo covered stock, cash sales, expenses, credit, invoices, returns, closing, exports and offline access. Two encrypted restores matched six tables and left the other demo unchanged. | No enrolled merchant. Use the pilot folder's Shop-trial.pdf and Invitations.txt with consent. Record outcomes in Pilot-log.csv. No invitations sent. |
| Voice | Simulated speech required confirmation after correction. One Orange Money sale saved at Le 500 for two bags at Le 250, with no customer. Offline Krio lab checked 100 prompts, scoring, consent, discard and export. | Human Krio accuracy and A17 timing remain open. Record Stop to words and words to preview separately. Cancel previews after checking. |

## Speech service observation

Windows generated English speech for “Sold two bags of rice for five hundred leones. Orange Money.” A PC request through build 134's public AI endpoint returned HTTP 503 after 24.673 seconds. One retry returned HTTP 200 in 9.430 seconds with the correct quantity, amount and method via Gemini. These two timings include the network. They do not isolate provider latency or establish a typical speed. No user audio was sent. Investigate the first failure with service logs before changing deadlines.

## Repeat locally

Use the launch review setup with a local demo build and no live account configuration. Run npm test (397 passed), npm run test:db (50 database checks plus the new simulated webhook), npm run typecheck and npm run lint. Run the following separately against the local build.

```sh
node tests/e2e/run.mjs
node tests/e2e/backup-restore.mjs
node tests/e2e/voice-speed.mjs
node tests/e2e/krio-lab.mjs
```

The existing demo build passed 90 workflows with zero failures. The additional tests ran against source. The local Kopor-Pilot folder contains Payment-practice-2027.html and Payment-practice-result.pdf. The practice page runs offline. Enter 500, create the request, try invalid key, wrong reference and pending, then confirm and repeat. Fail a second request. Expect one sale and Le 500 total.
