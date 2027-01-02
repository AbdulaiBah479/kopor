# Owner and cashier sync and local Monime tests · 2 January 2027

The Samsung A17 and PC ran the sync test successfully over USB. The user selected a local payment simulator. No live credentials, cloud accounts, invitations, real transfers or production deployments were used.

## Step 3 · Owner and cashier

The owner ran in desktop Chrome and the cashier in Android Chrome on the A17. The isolated page bundled Kopor's sale, stock, permission and sync logic. A loopback server and temporary USB reverse mapping connected the phone to an embedded PostgreSQL database with Kopor migrations. Test identities replaced Supabase login and a local adapter replaced the hosted API. The installed Kopor app and its shop database stayed separate. The test used a fresh database name, removed the two successful clients' test databases and removed the USB mapping.

- The database fixture checked that an invitation matched the intended phone and could be used once. Wrong codes and unrelated users were rejected.
- The owner stocked ten bags at Le 250 each. The cashier received the product and could not create another one.
- During simulated offline operation the cashier recorded two bags. One sale was queued and zero sales had reached the database.
- The client reconnected and resent the sale and stock movement with the same IDs. Both devices reported one Le 500 sale, eight remaining bags and zero pending writes. PostgreSQL independently confirmed the sale count and stock balance. The stranger saw no sales.
- After adding the payment migration, the stricter cashier permission check passed with two PC profiles. The phone was locked for that extra run.

This covers data synchronization with a simulated connection loss and test identities. It does not establish hosted sign-in, real phone verification, production Supabase connectivity or background synchronization in a suspended Android app.

## Step 4 · Local Monime simulator

Before the fix, two simultaneous checkout confirmations produced two sales. The standalone checkout and USSD path now locks the payment request and commits the status, cash book sale and audit row in one PostgreSQL transaction. A failed audit insert rolled the sale back and kept the request pending. Retry succeeded. Two simultaneous calls, a delayed processing event and a later duplicate left one Le 500 sale and one audit row for the checkout. A separate USSD request also recorded once. Direct execution by a shop owner was denied.

The local tests used the real checkout and webhook handlers with simulated provider responses. Other checks covered permission level, zero amount, wrong webhook secret, unrelated shop, mismatched reference, failed, cancelled, expired, pending and processing states. The offline practice page uses an in-memory simulation. The database test separately exercises the SQL migration. The embedded database serializes SQL execution, so multi-connection load testing is still advisable.

Files in the local Kopor-Pilot folder include Payment-sandbox-135.html and Payment-sandbox-135.pdf. Use **Simulate failed save**, **Two confirmations together**, then **Repeat notice**. The default Le 500 request should leave exactly one sale. The version number identifies the test session. The server fix is on the QA branch only.

Do not treat these results as live Monime certification. Provider authentication, settlement, automatic forwarding and invoice, group or subscription concurrency remain unverified. For a future server rollout apply migration 0053_collection.sql before updating monime-webhook. Reconcile any historical duplicate or incomplete requests separately. No historical entries were changed here.

## Repeat from the repository

Use the lockfile, Node 24 and Chrome. For USB, connect the unlocked A17, authorize debugging and set ADB to the platform-tools executable if it is not on PATH.

```sh
npm run test:db
npm run test:pair
npm run test:pair -- --usb
npm run typecheck:server
npm run lint
npm run knip
```
