# Kopor 135 on Samsung A17 · 2 January 2027

[GitHub Android build 135](https://github.com/AbdulaiBah479/kopor/actions/runs/53226722350) ran from QA commit 0e5c72da1a4decd0b5db2dbf65b18f1728464abd. No public release was made.

- GitHub artifact SHA-256 `4b894d9b3a2e023e1d9e3e90a2dcd2d3e796ba1f404edbe8ece02425d6dcc282`. The full download timed out. The retry used ranged requests and checked the reassembled archive digest before writing the APK.
- APK SHA-256 `d8529969ab1e8b9baa18fd2d29b4a78ad060e77eaca6ecd86bffcfc86d18c79f`. The certificate matched build 134 and the workflow signing check. Android accepted the in-place update over 134 on SM-A175F and reported version 2.0.0.135. Launch took 3.248 seconds.
- Reproduce the packaged checks with `node tests/e2e/apk-demo.mjs ../Kopor-Pilot/kopor-test-135.apk`. All 30 routes passed in English, Krio and French in isolated Chrome using the APK web assets.
- The running A17 script matched `index-k8ztifP-.js` in the APK. No stale service worker controlled it. Demo opened 30 routes with 27 distinct headings at 384 CSS pixels, with no detected overflow, missing headings or runtime errors.
- Two Soap bars produced a Le 24 checkout preview with Orange Money selected. Cancelled it and opened and dismissed the expense and stock-count forms. Daily reminders were off and Android reported zero pending local notifications.
- After bringing Kopor back to the foreground, simulated network loss inside its WebView and reloaded. Cash Book, Credit, Stock, Groups, Report and Home all displayed headings while offline. Restored the network simulation and verified online status on Demo Home.
- Before and after the checks there were eight products, 242 transactions and one Le 50 Maggie cash sale. All 210 sale and product combinations matched their stock movements. No new sale or payment was saved.

This was a navigation, form, offline and data-integrity check. WebView network simulation does not exercise airplane mode or native radio behavior. Live camera, microphone, provider payments, multi-device accounts, physical printing and scheduled delivery were outside this run. See [full regression results](FULL-REGRESSION-2027-01-02.md).
