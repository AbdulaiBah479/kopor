# Kopor feature checks · 21 December 2026

## Samsung Galaxy A17, Android 17, build 128

The test used Fatu’s Provisions in Demo. No transaction was submitted on the device. The fixes below are in the source checkout and require a later Android build.

- Checked 30 screen destinations. Cash Book, Stock, Credit, Invoices, Profit and Loss, GST, Reports, Groups, Savings, Team, Staff, Audit, Health, Fraud Watch, Money, Wallet, Pay small-small, Mobile money agent, Bills, Reminders, More, Settings, Help, Account, Plan, Credit Passport, Assistant, Messages, Privacy and Terms all rendered without horizontal overflow. Also verified the Setup tab separately. These are rendering checks.
- Confirmed the Money page selects the right tab for Wallet, Receive & send and Setup. Some requests initially failed DNS resolution. Later the cloud endpoint responded to OPTIONS and the exchange-rate fallback returned success with a Sierra Leone rate on GET. This does not verify payment processing.
- Compared 210 demo sale and product combinations with matching stock movements. No mismatch. Eight products and one Le 50 Maggie cash sale remained. Selecting two soap bars and Orange Money produced Le 24. Cancelled and repeated the stock check with the same counts.
- Rice 50kg bag was priced at Le 850. Two units at that price equal Le 1,700. This is a possible explanation for the prior discrepancy. Revisit voice after the remaining features.

## Disposable browser demos and local tests

- The 90 workflow checks passed. Coverage includes sales, discount and returns, expense capture, purchases, OCR, stock counts and expiry, credit, instalments, staff pay, groups, savings, invoices, quotations, receipt codes, exports, GST, reports, reminders, fraud alerts, privacy, PIN and offline reopening. Some tests use simulated providers or check fallback messages when no cloud account is configured.
- Run `node tests/e2e/stock-camera.mjs` after building to exercise the bundled scanner. A generated QR pattern populated Stock search and the simulated camera track stopped. Physical A17 barcode capture is unconfirmed.
- The crawler tapped 317 buttons across 30 screens. No reported crashes, console errors or layout failures. The accessibility scan reported no violations. The separate strict layout check caught an 18 px weekly Fraud Watch link. Increased its target height and reran light and dark checks successfully.
- The local database suite passed 50 security checks. All 390 unit tests passed after the backup fix.
- The offline build 124 payment practice page kept the total at zero for pending, invalid key, wrong reference and failed events. A successful Le 50 notice added Le 50 once. Repeating it left the total unchanged. No real money, messages or settlement were involved.

## Encrypted backup regression

A download failed before the file was created because a single JavaScript call received every byte as a separate argument. The encoder now processes blocks with lengths divisible by three. This preserves the file format. The download button reports errors.

After building, run `node tests/e2e/backup-restore.mjs` or the regular `npm run test:e2e` suite. Two independent browser profiles use generated demo data. Export one password-protected backup, import it twice in the second profile, and compare transactions, stock movements, products, contacts, ledger and groups after each restore. Both restores passed with no duplication or changes to the second business. Never test restore against a working shop.

## Remaining field checks

Test the corrected Android build separately. Real provider settlement, multi-device sync, staff invitations, notification delivery, physical printing and live shop pilots were outside this run. Keep voice latency and recognition for last.

## A17 scanner follow-up

The tester reported that the old preview stayed open when aimed at a barcode on another phone. A17 build 128 displayed 352 by 160 CSS pixels with a 480 by 640 rear camera feed. Increasing the preview alone did not resolve the issue.

The update requests higher camera resolution, uses a taller preview and tries bundled ZXing on the same stream when the native detector stays silent. Stock distinguishes a recognized code with no shop match from a pending scan. Run node tests/e2e/stock-camera.mjs to replay EAN-13 and QR patterns with a simulated silent native detector. Both reached search and released the camera in Chrome.

For a physical check, display Scanner-Test.html from Kopor-Pilot on a second screen. Scan the striped code from Stock → Scan to find. Expect 4006381333931, then try the QR pattern separately and expect 1234567890128. Do not save a product. Record the physical result separately from the simulated check.
