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
