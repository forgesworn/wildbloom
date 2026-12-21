# Wildbloom

**Lose a laptop. Keep your files.** Encrypt a file in your browser and store
it in places you choose. In a four-part pool set up to need two parts,
you can lose your computer and two storage locations and still get the
file back. You need **two different intact parts, your private receipt
and the separate recovery key**.

[Open Wildbloom](https://wildbloom.forgesworn.dev/#client) ·
[Try the sample](https://wildbloom.forgesworn.dev/#storage) ·
[Watch the films](https://wildbloom.forgesworn.dev/#film) ·
[Recover a file](https://wildbloom.forgesworn.dev/#client-retrieve) ·
[Guide for AI assistants](docs/AI-GUIDE.md)

**Public preview.** Keep an independent backup. A fresh browser recovered
the original file from every pair of parts in a [controlled test](docs/PRODUCT-DELIVERY.md).
The test used processes on one machine. Independent storage, real device
loss and recovery by someone new to the product still need field testing.
See the [product goal](docs/PRODUCT-GOAL.md) and [open release gates](docs/ACCEPTANCE.md#release-gates-not-yet-satisfied).

## Where to start

| I want to… | Start here | What I need |
| --- | --- | --- |
| Understand the idea | [Try the sample](https://wildbloom.forgesworn.dev/#storage) | Choose **Recover the picture**. The browser rebuilds a sample with simulated storage. No install or signer needed. |
| Get set up | [Help me set up](https://wildbloom.forgesworn.dev/#ai) | Choose your task for steps, desktop installers and an optional prompt. |
| Keep one file privately | [Keep](https://wildbloom.forgesworn.dev/#client-keep) | A signer and multiple locations that accept my uploads. No relay or peer network. |
| Get a file back | [Recover](https://wildbloom.forgesworn.dev/#client-retrieve) | A saved record, enough available data and the key for an encrypted file. No signer. |
| Send to one person | [Share](https://wildbloom.forgesworn.dev/#client-share) | Wildbloom Drop on a computer and a private invitation for the other device. |
| Make a file discoverable | [Publish](https://wildbloom.forgesworn.dev/#client-public) | A Blossom server, a signer and a Nostr relay for publication. Public metadata even with encryption. |
| Provide storage or use Drop | [Install Wildbloom Node](#wildbloom-node) | A computer I control. One machine is one point of failure. |

The website needs no install or Wildbloom account. ForgeSworn publishes
the software and serves the static client. Storage comes from you or an
operator you choose. The browser works on one file at a time, up to
**256 MiB** for Keep and Publish. [Folder snapshots](docs/SNAPSHOTS.md)
are a separate command-line trial with disposable data.

## Ask your own AI assistant

Choose a [prompt for your task](https://wildbloom.forgesworn.dev/#ai) or
paste this into an assistant that can read public links.

> Read https://wildbloom.forgesworn.dev/llms.txt and help me set up Wildbloom one step at a time. Ask about my device and storage first. Never ask for private data or take actions for me.

If your assistant cannot open links, give it the [plain-text guide](public/llms.txt).
Keep files, keys, receipts, signed events, invitations, pairing words,
screenshots and payment details out of chat. There is no built-in AI
service. You decide which public instructions to share.

## First run

### Keep a private file

1. Start with a disposable photo. Choose **Keep**. For a split pool,
   leave **Parts needed to recover** at 2 and **Total coded parts** at 4.
   Enter four approved storage origins under **Pool nodes**, one per line
   with its failure group. [See the worked example](docs/AI-GUIDE.md#keep-a-private-file).
   With only two independent destinations, choose **Replicated pool** and
   two complete copies instead.
2. Connect a NIP-07 browser signer or use [External signer handoff](docs/EXTERNAL-SIGNING.md).
   A signer approves requests without giving Wildbloom your private signing key.
3. Choose the photo and **Inspect locally**. Check placement and space.
   Save the recovery key separately and tick its acknowledgement.
4. Choose **Sign private receipt**. Save two copies of the receipt away
   from the key and confirm you saved it. It records where to look.
   Nothing has been uploaded yet.
5. Review the destinations, approve sending and read-back, then choose
   **Upload prepared payload**. Check that all four parts verified.
   If a write stops, keep the receipt and key. See [pool recovery and repair](docs/POOL-STORAGE.md).

### Practise recovery

In a fresh browser choose **Recover**, load the saved receipt and choose
**Verify saved event locally**. Check the author and listed locations
before contacting them. **Check storage** reads those locations without
a signer or key. With enough parts, enter the separate recovery key in
Wildbloom and choose **Recover now**. Save the result, open it and compare
it with the original. Do this before you rely on the arrangement.

- **Exactly two of four verified** means recover and save a copy now.
  There is no spare part left. Repair afterwards.
- **Fewer than two verified** means keep the receipt and key, retry
  unavailable locations or find another backup. A failed check alone
  cannot establish permanent loss.
- **A signed file event instead of a receipt** uses [file-event recovery](docs/APPLICATION-RECOVERY.md).
  A saved event works without a relay. An event ID alone needs a relay
  retaining the event. The file bytes must still be available.
- **An existing encrypted collection** uses its original app and recovery
  material. Follow the [encrypted-file instructions](docs/POOL-STORAGE.md#operator-journey).
  Wildbloom cannot recreate a lost encryption key from a signing identity.

### Send to one person

**Share** explains the two Drop journeys. Use the invitation you receive.
Opening a bare pairing page cannot create a session.

- **From Drop to a browser** uses a temporary encrypted copy and the
  recipient page `/get`. Keep Drop open for pairing. Communicate the four
  words separately and compare the three check words. Confirm **I've saved it**
  only after opening the saved file. Confirmation can remove the shared copy.
- **From a phone to Drop** starts with **Receive a file** on the computer.
  Open its invitation on the phone (`/send`). Both people stay online.
  Direct send supports up to **250,000,000 bytes**. No server stores the
  file for later collection. A relay may carry the transfer.

Session verification does not grant ongoing access. Someone who already
received a file can keep a copy.

## Wildbloom Node

[Wildbloom Node](https://github.com/forgesworn/wildbloom-node#install-and-run)
is the companion storage server and desktop tray app. It can store encrypted
bytes, run Drop, check receipts and perform explicitly authorised
[owner repair](docs/NODE.md#pool-storage-and-owner-repair). **Node.js**
is the development runtime used to build this browser project.

<!-- node-previews -->
[macOS 0.3.17 preview](https://github.com/forgesworn/wildbloom-node/releases/tag/v0.3.17-preview.2) (signed and notarised) and
[Windows and Linux 0.3.17 preview](https://github.com/forgesworn/wildbloom-node/releases/tag/v0.3.17-preview.1) (unsigned)
<!-- end-node-previews -->

These are manual installs. Match the platform, architecture and SHA-256
against the [reviewed installer record](docs/node-previews.json). Check
[installation evidence and limits](docs/PRODUCT-DELIVERY.md#public-release-on-20-december-2026)
before upgrading. The [preview workflow](.github/workflows/node-previews.yml)
checks for changes. Maintainers can run `node scripts/node-previews.mjs --verify`
to recheck pinned downloads or `--latest` to check for newer previews.
Review the proposed changes to the record, README and homepage together.

[Node services](https://wildbloom.forgesworn.dev/#client-services) include
opt-in discovery, operator checkout and full-read audits. An operator
decides access, retention, capacity, pricing and refunds. Payment buys an
allowance on that node. A receipt for payment cannot recover a file.
Read [how node services work](docs/NODE-SERVICES.md) before committing funds.

## What publication reveals

Private pool receipts stay private. **Publish** starts a separate operation
for a new file. Review **What everyone could see** before signing. Upload,
event signing, relay publication and optional peer seeding are separate
actions. Save the signed file event for recovery even if you never announce it.

Encryption protects content, name and file type by default. It leaves
transfer timing, padded length, ciphertext hash and connection metadata
visible to the relevant services. A public event also links the signing
identity to the file address and metadata. Other people can retain it.
Keep the file key separate. The [envelope](docs/ENCRYPTION.md) still
awaits [independent review](docs/SECURITY-REVIEW-BRIEF.md).

## Network profiles

- **Direct** uses HTTPS Blossom storage and WSS relays where needed.
  Optional WebTorrent uses explicit trackers with no default STUN or TURN
  server. Peers can see network addresses. Connectivity is best effort.
- **Tor-only** requires Tor Browser and checksum-valid v3 onion endpoints.
  It refuses clearnet fallback and peer delivery. A signer or reused identity
  can still link activity. See [privacy](docs/PRIVACY.md) and the
  [threat model](docs/THREAT-MODEL.md).
- **Drop** has separate pairing pages outside those client profiles.
  The [pairing service](src/get/config.ts) defaults to
  `https://shelter.forgesworn.dev/pair/v1/` at build time.
  The [direct sender](src/direct/config.ts) accepts only invited ICE URLs
  on its build-time list, which defaults to `stun:stun.cloudflare.com:3478`.
  Hiding an address requires a permitted TURN route. A relay run by the
  receiver can still see it.

For the exact protocol boundaries see [Ecosystem](docs/ECOSYSTEM.md)
and [Architecture](docs/ARCHITECTURE.md).

## Run it locally

Only for development or self-hosting. Use Node.js 24 and npm 11. Match
[.nvmrc](.nvmrc) for canonical builds. From a clean checkout run

```sh
npm ci --ignore-scripts
npm run dev
```

Open the loopback URL Vite prints. This starts the browser client only.
It supplies no storage, signer, relay or tracker. Stop the server with
Ctrl+C. For local direct-mode testing use explicit loopback endpoints.
Keep [installation policy](.npmrc) enabled. See [AGENTS.md](AGENTS.md)
for repository conventions and [all scripts](AGENTS.md#all-npm-scripts).

## Verify it

| Goal | Command | Requirements |
| --- | --- | --- |
| Check version pins and installer links offline | `npm run install:policy` | Checkout with dependencies installed |
| Type and unit checks | `npm run typecheck` then `npm test` | No storage nodes |
| Production client and local browser journey | `npm run check` | Chrome or Chromium, see script table |
| Same checks plus dependency audit | `npm run ci` | Also needs the npm registry |
| Other engines | `npm run smoke:browser:firefox` or `npm run smoke:browser:webkit` | Built client and matching Playwright browser |

[CI](.github/workflows/ci.yml) compares build evidence across Windows,
Linux and macOS. The [acceptance guide](docs/ACCEPTANCE.md) details
coverage, browser, peer, Tor, maximum-size and deployment checks.
The [audit policy](scripts/audit.mjs) has one guarded exception for
`GHSA-2p57-rm9w-gvfp` in a Node-only tracker parser. Use disposable
fixtures and a suitable test host. Snapshot acceptance requires an
[isolated Linux memory limit with zero swap](docs/SNAPSHOTS.md#running-the-storage-test).

## Production serving

`npm run build` then `npm run serve:production` serves the static client
on loopback with security headers and `/healthz`. The public assistant
entry point is [`/llms.txt`](https://wildbloom.forgesworn.dev/llms.txt).
Keep release evidence outside the web root. See [deployment](docs/DEPLOYMENT.md)
for exact build and verification commands and [operations](docs/OPERATIONS.md)
for monitoring and rollback. [Support](SUPPORT.md) covers general questions.
Use [private reporting](SECURITY.md) for sensitive issues.

## Specifications

- [NIP-07: browser signer](https://github.com/nostr-protocol/nips/blob/master/07.md)
- [NIP-35: torrents](https://github.com/nostr-protocol/nips/blob/master/35.md)
- [NIP-94: file metadata](https://github.com/nostr-protocol/nips/blob/master/94.md)
- [NIP-98: HTTP auth](https://github.com/nostr-protocol/nips/blob/master/98.md),
  kind `27235`, for private checkout and storage-audit requests. These
  authorisations are never published to relays.
- [Blossom BUDs](https://github.com/hzrd149/blossom/tree/master/buds):
  BUD-01 and BUD-02 for retrieval and upload, BUD-11 (kind `24242`) for upload
  authorisation, and
  [BUD-03](https://github.com/hzrd149/blossom/blob/master/buds/03.md)
  (kind `10063`) for trusted server-list discovery. Mirroring between nodes
  uses [BUD-04](https://github.com/hzrd149/blossom/blob/master/buds/04.md),
  which Wildbloom Node performs; this browser app does not call it.
- Kind `31402` with the
  [`forgesworn-storage-service-v1` profile](https://github.com/forgesworn/402-announce/blob/main/docs/storage-service-v1.md)
  from `402-announce`, for opt-in public storage-service discovery.

These specifications are draft/optional where they say so. Compatibility is
therefore tested against the documented shapes, not promised forever.

## Legal

Drafts for the operator to check and adopt, not legal advice:

- [Online Safety Act position](docs/legal/online-safety-position-draft.md)
- [Privacy notice](docs/legal/privacy-notice-draft.md)
- [Terms of use](docs/legal/terms-draft.md)

## Name

Wildbloom is a working name and has not received legal trade mark clearance.

## Licence

Wildbloom is free and open-source software under the [MIT Licence](LICENSE).

If this work is useful, you can support its continued development through the
[ForgeSworn sponsorship links](https://github.com/sponsors/TheCryptoDonkey).
