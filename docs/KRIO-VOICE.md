# Krio shop entry and speaker checks

## Samsung A17 pilot notes · 19 December 2026

An earlier repayment took about three minutes and asked for a category. After an update the tester reported a correct preview in a few seconds for “Mohamed dɔn pe tri tawzin” (Le 3,000 received). The Orange Money retest was reported correct. On build 125 the rice example also demonstrated a separate risk. “su bag” appeared with one bag despite the speaker intending two. The new review flow needs a fresh device check. These are observations from one tester.

## Repeat the check in Demo

1. Open Speak and use a fictional example. Start timing at Stop. Note time to words and time to preview separately. Speech recognition still needs the speech service. Type the same words to isolate local interpretation.
2. Try “A sɛl tu bag rɛs fɔ 500 leones, Orange Money.” Expect two bags of rice, Le 500 total and Orange Money with a unique matching product.
3. Type “A sɛl su bag rɛs fɔ 500 lewɔn, a rayn moni.” Check that confirmation waits for a quantity. Enter 2, review the product and method, then cancel. Verify that stock and Cash Book did not change. Also test “2 milk tin 50” and check for two tins.
4. Repeat the Mohamed example. Check the customer, repayment and amount. Select the payment method if prompted. Use the detailed editor for amount corrections. Cancel all practice entries. A category selection alone must never post a transaction.
5. Try a product spelling correction with a made-up word such as “raisi”. Associate it with rice, retry the phrase, then forget the word. Corrections store a short phrase and product ID locally per business and member. Keep personal details out of this list. Removing the business from the device removes its entries.
6. Check that Osusu prompts lead to Groups. Verify contributions in the correct group separately.

## Offline speaker lab

From the repository run `node tools/build-krio-lab.mjs ../Kopor-Pilot/Kopor-Krio-Lab.html`. Open the generated HTML in Chrome beside the phone. The template alone has no examples. No paid service is needed for the lab.

Use one anonymous group slot per speaker per round. Read the same prompts in each round. Compare the phone preview with the expected fields, score it and enter seconds from Stop to preview. Export CSV before closing or reusing a slot. Keep the app build and network conditions with each export. Report correct, incorrect and review outcomes separately, with sample counts and median measured time. A request to clarify an ambiguous count is the intended outcome.

Recording is optional. Explain purpose, access, withdrawal and deletion date to each adult first. Confirm consent for each clip. The lab uses the computer microphone for up to 15 seconds. Download only with permission. Changing prompts discards pending audio. Delete downloaded copies separately. Keep clips and scores private and outside Git. Consent for testing does not grant permission for training.

## Maintenance

Run `npm run test`, `npm run build`, `npm run size`, `npm run test:e2e` and `node tests/e2e/krio-lab.mjs`. The 100 authored cases in tests/fixtures/krio-shop.json check interpretation of text. The browser tests use simulated input. Neither measures accent accuracy or live network latency. Add a redacted regression case before changing a rule in src/ai/shopSpeech.ts. Rebuild the standalone lab after changing prompts.

## Samsung A17 follow-up · 21 December 2026

Build 126 installed over 125. The first rice attempt reported a busy service. A separate synthetic English request from the PC took 10.5 seconds and succeeded. The phone retry took an estimated 5–15 seconds and incorrectly assigned Isatu as customer. The exact provider failure and the original transcripts are unknown.

On the next build, check that a spoken paid sale starts with the customer blank. Choose a customer explicitly if needed. Verify that a genuine repayment still suggests the named person. Check the same rice sale with no customer and cancel. Time three attempts separately from Stop to text and from text to preview. Log the network type and any failures. Transcription still depends on the network. Matching sale transcripts can avoid follow-up requests, and a sale cue skips the extra transcript rewrite. Daily allowance exhaustion now has a separate message.

## Android upgrade and transcription · 21 December 2026

The A17 reported online on validated Wi-Fi. Android had installed 127, but the active page was still from 126. Its local cloud module returned 404. The voice warning appeared before a speech request could start. A full app restart activated the waiting worker. The 127 module loaded with HTTP 200 and the tester confirmed live speech worked again. Do not clear app storage for this symptom.

After restart the preview left the customer blank, showed 500 and requested a quantity and method. The tester reported “yunz” and “orani moni”. The recording was interpreted as “su bag”, which does not establish a quantity. The successful request took about 4.4 seconds, with a separate request ending after about 5 seconds. These are request durations, not a measured Stop-to-preview interval.

For future APKs the Android workflow serves a retiring worker at the old URL. Native startup skips web worker registration. Web builds retain offline caching. Run node tests/e2e/android-upgrade.mjs to check migration in Chrome. On the next device upgrade verify the active page matches the APK, the cloud module loads on first launch, the locally saved demo sale remains and the web app still reopens offline. The new transcription rules and worker migration still need device testing.

## Build 128 · 21 December 2026

The first launch on the A17 loaded the new APK JavaScript and cloud module with no active web worker. The tester said Le 500. The preview showed Le 1,700. Two bags, Orange Money and a blank customer were correct. Speech took 6.4 seconds, followed by two requests lasting 3.0 and 1.3 seconds. No original audio was retained. The source of the number substitution is unconfirmed.

Replay the displayed wording “A sɔl tu bag rɛs fɔ 1700, orange, moni.” to test local interpretation. Never substitute 500 automatically. Test that the spoken amount is editable and requires verification. After an edit the previous confirmation must be cleared. The isolated browser test verifies the corrected Le 500 total in storage. Live speech accuracy and latency require a separate device retest.
