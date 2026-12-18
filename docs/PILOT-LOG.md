# Kopor pilot and release log

Use this log for handoffs. Append a dated entry after each release or device session. Keep participant feedback in a separate private tracker using shop codes. Exclude phone numbers, account IDs, USB serials, screenshots of private data, keys, PINs and recovery codes from Git.

## 2026-12-18 | Build 124

### Release and rollback references

- [Production merge 64b6114](https://github.com/AbdulaiBah479/kopor/pull/43) from 930b2da. Previous main was 6fddcff. Build 123 was the branch candidate. Build 124 is the public pilot APK.
- [Web app](https://abdulaibah479.github.io/kopor/) · [deployment](https://github.com/AbdulaiBah479/kopor/actions/runs/50321158483) · [CI](https://github.com/AbdulaiBah479/kopor/actions/runs/50321158478) · [Android build](https://github.com/AbdulaiBah479/kopor/actions/runs/50321158582) · [versioned APK](https://github.com/AbdulaiBah479/kopor/releases/download/test-latest/kopor-test-124.apk)
- Package `app.kopor.mobile`, version `2.0.0.124`. APK SHA-256 `68df6e8b60315f407aface183e022194948345fbe239dd01ff477dd881ca3ffc`. Signing certificate SHA-256 `7c3196e30c34659d6eaeddeaa2b4f89ae4d9b584a6319ffd7cdc4f4a0c900144`. Verify both before installing an archived build.
- For a regression, pause recruitment, reproduce on a demo account, and prepare a reviewed fix or revert on a branch. Rebuild with a higher Android version code and the same signing key. Preserve local records. Never clear app data to force a downgrade.

### What changed and what passed

| Area | Evidence and limits |
| --- | --- |
| Dependencies | Updated seven semver installations. npm audit returned zero findings at review time. Gitleaks excluded one historical SMS test fixture by exact fingerprint. Security and CodeQL passed. |
| Automated checks | 264 unit tests after voice changes. Earlier local baseline included 50 database checks, 90 browser scenarios, 370 taps on 30 screens, light and dark layouts and accessibility. Production CI passed. |
| Voice | Improved punctuation and compound number handling. AI correction checks product quantities against listener input. Live sample transcription and guest chat worked. Native-speaker testing on the A17 is pending. |
| Web offline | Disconnecting immediately after initial setup failed. After the first online reload with a controlling service worker, offline reload and a new offline tab passed. Test this separately from the Android APK. |
| Live sync | Two isolated browser profiles shared a disposable demo shop. One Le 777 sale appeared once in both databases and in the receiving Cash Book. Test accounts were removed. Physical two-phone sync remains pending. |
| Payments | Test shop was disconnected and Easy mode unavailable. Offline simulator passed pending, failed, confirmation, duplicate, wrong reference and invalid key cases. Monime test-mode checkout, webhook delivery and settlement remain unverified. No money moved. |

The [sync test follow-up ffaee60](https://github.com/AbdulaiBah479/kopor/commit/ffaee60) is separate from build 124. The original four-second wait was shorter than an observed upload. A second test incorrectly treated a Playwright handle as a true boolean. The corrected test polls actual database values, checks for one confirmed record per device and verifies the receiving screen. The live run used temporary credentials and a cleanup wrapper. Review account cleanup and credential logging before reusing the checked-in live script.

### Physical device session

- Samsung Galaxy A17 (SM-A175F), Android 17. Windows initially detected charging only. USB data mode and debugging authorization enabled installation. ADB verified the version and a cold launch in 3.414 seconds.
- The tester reported opening the demo. ADB then reported offline. Windows still saw the USB interface. Restarting ADB alone did not immediately restore access. An earlier screenshot is insufficient to confirm the current screen.
- Blocked after the install check. ADB reconnect returned no device. The physical sale, persistence and voice checks are pending. No trial sale was entered by the assistant on the phone.

#### 2026-12-18 | A17 reconnect and sale verification

ADB reconnected. The tester reported saving the sale. The Cash Book showed one Le 50 cash sale under Today with a quantity of one. The receipt confirmed the payment method, date and amount. The item label appeared instead of the suggested trial note. We did not capture a pre-sale total, so the exact increase remains unverified.

Post-save baseline for the same seven-day filter on the same day: sales Le 5,933, expenses Le 4,305, profit Le 1,628. After restarting offline, check for one matching entry and unchanged totals. Do not enter the sale again.

#### 2026-12-18 | Offline reopen passed on A17 (tester confirmed)

The tester confirmed airplane mode on and Wi-Fi off. After closing Kopor from Recent apps, reopening it and selecting Cash Book → 7 days, the tester confirmed one matching Le 50 cash sale and Le 5,933 in sales. This matches the observed pre-restart baseline. ADB was unavailable during the offline step, so the result is based on the tester's confirmation. This covers persistence of an existing sale through offline reopening. Creation while offline and post-reconnection behavior are separate checks.

Next: restore connectivity, reopen the same seven-day view and check for exactly one matching entry and unchanged sales before making further edits. A local demo does not establish cloud sync.

#### 2026-12-18 | A17 voice delay and category feedback

The tester reported about three minutes for “Mohamed dɔn pe tri tawzin” and saw a choice of categories. No stage timings or screenshot were available. Transcription appeared, but the exact amount, suggested action and save status on the phone were not independently verified. The expected action is Payment received for Le 3,000 if Mohamed paid a debt. Tapping a category can save a record. Leave practice entries unsaved.

Build 124 waited for all listeners, then correction and interpretation. This is a possible contributor, not a measured root cause. The new local candidate 1547a87 on fix/voice-preview-latency limits listener collection to 15 seconds and the client speech request to 22 seconds. These are stage limits, not an end-to-end guarantee. Clear matching repayments with a unique contact use the local parser. Other phrases retain correction and interpretation with 3 and 5 second request budgets respectively. The suggested category is visibly labeled. Late alternative transcripts can be missed. Review amounts before saving.

Local checks passed: 269 unit tests, app and server type checks, lint, knip, build and size. After building, run node tests/e2e/voice-speed.mjs. With mocked speech the browser displayed Mohamed Bangura, Le 3,000 and Payment received using one speech request and zero follow-up AI calls. No live phone speedup is established. The installed APK and deployed backend remain unchanged.

Retest the candidate on a demo account with the matching backend. Time from tapping stop to visible words and separately to the payment preview. Repeat three times, record connection type, check names, amounts and action, then cancel. Include an ambiguous name and a slow connection.

## 2026-12-18 | Build 125 voice release

[PR 44](https://github.com/AbdulaiBah479/kopor/pull/44) merged 45c4d70 into main as c982d58. [Server](https://github.com/AbdulaiBah479/kopor/actions/runs/50403020133), [web](https://github.com/AbdulaiBah479/kopor/actions/runs/50403020144), [Android](https://github.com/AbdulaiBah479/kopor/actions/runs/50403020125) and [production CI](https://github.com/AbdulaiBah479/kopor/actions/runs/50403020134) passed. Checked the actual server deploy step. The live web demo and Speak form opened after retrying on a slow connection.

- [APK 125](https://github.com/AbdulaiBah479/kopor/releases/download/test-latest/kopor-test-125.apk) SHA-256 `508ec9c0e115d86c29a0fb46ea74d4e466febe2ee94598e2ea832aa225817efd`. Verified the same certificate as build 124. Installed in place over 124 on the A17 and verified 2.0.0.125. Android reported 2.616 seconds for cold launch. This is separate from voice latency.
- Final changes since the candidate: phone speech request timeout increased from 22 to 32 seconds for uploads. Server collection still stops at 15 seconds or earlier when listeners finish, with a 1.5-second cross-check window for a qualifying Gemini result. Outstanding speech fetches are cancelled. These budgets do not guarantee end-to-end response time. The browser voice regression now runs with the CI end-to-end suite. Local unit suite passed 270 tests.
- Same English fixture from the PC, measured from speech request to response. Before deployment one request took 11.838 s. After deployment one non-success response took 21.805 s, followed by four successful responses in 7.170, 7.445, 7.050 and 5.925 s. At least one transcript omitted Orange Money. Always review the payment method. Network conditions varied. This small sample cannot establish device or Krio performance.
- Retest in the demo with the same phrase. Record time from Stop to text, time from Stop to preview, amount, name, suggested action and whether a record was saved. Check data persistence against the prior demo record separately.

### A17 retest | Passed by tester report

After installation of 2.0.0.125, the tester repeated the Krio repayment exercise and reported a correct preview in “a few seconds,” compared with an estimated three minutes on 124. The expected preview was Mohamed Bangura, Le 3,000, Payment received. Individual fields and timing stages were not independently captured. This is one qualitative device result. It does not establish typical latency or confirm saving a payment. Next measure repeated trials and verify the payment method on a mobile-money sale.

### A17 rice sale | Orange Money confirmed, quantity differs from test script

The test script requested two bags of rice for Le 500 via Orange Money. The tester reported a slower response than the repayment test and confirmed the payment method was correct. No measured duration is available. The device preview showed Le 500, Orange Money and one Rice 50kg bag. The displayed transcript included “su bag” and “a rayn moni”. The audio was not retained, so the spoken quantity cannot be independently verified. The assistant did not save the entry.

On build 125 source, parseLocal with demo products returned quantity 2, Le 500 and Orange Money for “A sɛl tu bag rɛs fɔ 500 leones, Orange Money.” and the equivalent English sentence using the digit 2. Replaying the displayed wording locally returned quantity 1 and cash. The online preview recovered the payment method. Keep offline fallback and live results separate. Retest with an explicit digit 2 and verify the preview before saving. Avoid interpreting every “su” as two.

### Repeatable device check

1. Use a test phone, unlock it and connect a data cable. On Samsung, open Settings → About phone → Software information, tap Build number seven times, then enable USB debugging under Developer options. Approve only the trusted PC. Confirm `adb devices` reports `device`. For `offline`, reconnect and authorize again. Do not confuse USB debugging status with app internet access.
2. Check `adb shell dumpsys package app.kopor.mobile` for versionName. Confirm the demo shop before editing. Stop if personal or business data appears. Dismiss the tour, open the Cash Book and record the sales total and date range.
3. With the tester controlling connectivity, disconnect Wi-Fi and mobile data. Record one cash sale for Le 50 with a unique trial note. Save once. Expected sales increase by exactly Le 50. Check the entry count even if the displayed total is rounded.
4. Close and reopen the demo offline. Confirm one matching entry. Reconnect and check again for duplicates. If anything is missing, pause and record the build, steps and error. Never re-enter an uncertain transaction.
5. Preview “Mohamed dɔn pe tri tawzin, ɛn tu ɔndrɛd.” Expect a payment of Le 3,200. Cancel without saving. Check microphone denial and retry, barcode scanning, PIN lock on a test account, and update persistence on a spare phone. Disable USB debugging after testing.
6. For payments, practice with the local simulator first. Only use a dedicated test space and test-mode token for [Monime testing](https://docs.monime.io/docs/get-started/glossary). Check pending, cancellation, completion and duplicate delivery against the Cash Book. Never put tokens in this log.

### Pilot handoff

No enrolled shops or invitations sent. Proposed first round is two opt-in shops for seven days using sample data. Check in on days 2 and 7. Pause for any duplicate, missing record, incorrect amount or crash. Review the [customer outreach notes](FIRST-CUSTOMERS.md) and [operations guide](OPERATIONS.md) before expanding.

The local Documents/Kopor-Pilot folder contains Payment-sandbox.html, Shop-trial.pdf, Invitations.txt, Device-check.txt, Pilot-log.csv and the versioned APK. The simulator runs the build 124 webhook handler with an in-memory database and provider stub. Reset clears the exercise. Keep the tracker private. The local kit is separate from the Git repository.

## Template for the next session

- Date, build, commit, test environment and device model
- Change made, reason, and link to the tested revision
- Starting state, exact steps, expected result and observed result
- Passed, failed, blocked or pending, with redacted evidence
- Cleanup performed, known limitations and the next check
