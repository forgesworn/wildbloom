# Wildbloom product goal — get your files back after a loss

Local candidate, 20 December 2026. See the [delivery record](PRODUCT-DELIVERY.md)
for measured results and gaps, the [private recovery guide](POOL-STORAGE.md)
for a rehearsal and [production acceptance](ACCEPTANCE.md) for release gates.
Ticks below describe local evidence only. A partly verified item stays open.

**Someone who has lost their computer and two of their four storage
locations can recover the original file on a replacement computer.** They
can do it with their saved receipt and separate recovery key, without the
publishing signer, a discovery relay, a Wildbloom account or help from the
person who set it up. They can practise this before anything goes wrong.

Start with one private file in a 2-of-4 pool. Each location holds a
different part of the encrypted file. Any two intact parts are enough to
rebuild it. The receipt tells Wildbloom where to look and how to check
the parts. The key unlocks the file.

The local browser and Node tests cover loss, recovery, repair and a second
loss. The next acceptance step is an uncoached rehearsal on independent
machines. [Folder snapshots](SNAPSHOTS.md) remain a separate operator trial.

## The first demonstration

Give someone a disposable photograph, a test signer and four configured
storage destinations. Keep a reference copy outside the test. Give them
no protocol instructions.

1. They choose **Keep**, see where the encrypted parts will go, how much
   space they will use and which losses the layout can tolerate. They can
   explain who can read the photograph and what they need to keep.
2. They save the key separately, sign and save the private receipt, then
   approve storage. They see four parts verified by reading them back.
   No announcement, public file event, magnet or swarm is created.
3. Close the browser and take two destinations offline. On a clean device
   with no signer, they choose **Recover**, open the receipt locally and
   approve a check of its destinations. They see **2 of 4 parts verified.
   You have enough to recover. Save a copy now.**
4. They supply the separate key, recover the photograph, save it and open
   it outside Wildbloom. Compare the saved bytes with the reference. The
   person can explain why losing one more part matters.
5. Bring the two destinations back with empty test stores. On an owner
   device, approve repair with the signer, without entering the file key.
   Check all four parts again. Take the two original survivors offline
   and recover from the repaired pair using the same receipt.

Run the same exercise below the threshold. The person should know what
to try next, which material to keep and why a failed check does not mean
their file has been permanently lost.

## Starting point

Baseline reviewed at browser `cf5b86b` and Wildbloom Node `7089d39`.

- The baseline browser supported [saved events and explicit replicas](APPLICATION-RECOVERY.md),
  [private pool receipts, read-back and repair](POOL-STORAGE.md). A normal
  pool restore [stops once it has enough parts](../src/core/pool.ts).
  That is efficient for recovery and leaves the other parts untested.
- [Wildbloom Node desktop](https://github.com/forgesworn/wildbloom-node/blob/7089d393bd58947ac5926189f2a602aa304e4d35/docs/DESKTOP-POOLS.md)
  already imports receipts, checks placement without signing and supervises
  owner repair. Reuse its meanings and test both clients against the same
  cases. Keep persistent supervision in Node.
- The baseline browser started with infrastructure and publishing. Bring
  the plain language of [Get](../src/get/copy.ts) and [Send](../src/send/copy.ts)
  to the main client. Keep detailed controls available for operators.

## First corrections

### Let the recipient confirm a save

The baseline Get page sent a downloaded reply after clicking a download
link. The [current recipient](../src/get/main.ts) uses a distinct
[save confirmation](../src/get/reply.ts). An isolated Chromium test of the baseline
produced the same reply with downloads allowed and disabled. Under
[Drop's default policy](https://github.com/forgesworn/wildbloom-node/blob/7089d393bd58947ac5926189f2a602aa304e4d35/desktop/src-tauri/src/drop/share.rs#L467-L498)
that reply can remove the temporary shared copy. The sender's original
is separate.

- [x] After verification, say where to look and offer **Save again** and
  **I've saved it**. Explain that confirmation can remove the shared copy.
  Send confirmation at most once, only after the person confirms. A
  recipient can still save locally after the reply window closes.
- [x] Use a distinct confirmation with Drop. A new sender must treat
  the legacy `downloaded` reply as a hand-off only and leave the shared
  copy until expiry or manual stop. A new page must withhold any reply
  that triggers early deletion on older senders until the person confirms.
  Show the retention policy before sharing.
- [x] Run an old recipient against the new Drop engine and exercise a new
  recipient against a sender without a reply channel.
- [ ] Run the new recipient with an installed legacy sender and check retention.
- [x] Exercise blocked, cancelled, repeated and successful saves, a closed
  tab and a lost reply with a real pairing fixture and disposable Drop
  store. Check the saved bytes, receiver screen, sender state, reply
  count and actual copy retention. A missing reply leaves the recipient's
  outcome unknown.
- [ ] Repeat with the native sender screen and real system download dialogue.

### Keep the installation route current

- [x] Use one reviewed, platform-specific release record for the site and
  README. Have release automation propose updates and flag drift.
  Check the actual assets, hashes, signing evidence and preview labels
  for each platform. Keep this check out of page load.
- [x] Verify the [public downloads](PRODUCT-DELIVERY.md#public-release-on-20-december-2026)
  after an authorised release. Repeat the check whenever a platform changes.

## Milestone 1 — keep a file privately and practise getting it back

### Choose a task before choosing a protocol

| Task | What the person sees first | Boundary |
| --- | --- | --- |
| **Keep** | Where to store the file, space needed and what can fail together | Encrypted, private recovery record. No public announcement or peer distribution. |
| **Share** | Who should receive it, how to compare words and when the share ends | Explain whether a temporary copy is stored or both people must be present for direct delivery. |
| **Publish** | A preview of exactly what other people will learn | Upload, signing, relay publication and seeding each require a deliberate action. |
| **Recover** | Open a saved record, check storage or restore a file | Local inspection first. No signer or publishing setup for an ordinary restore. |

- [x] Make the four routes easy to find. Start with the working pool path
  for Keep and the existing invitations for Share. Retain existing recovery
  links and an advanced route to relay lookup, node services and transport
  settings. Never imply that one node provides redundancy.
- [x] Treat audience and storage layout as separate choices. Carry the
  audience with the signed record across import, retry and replacement.
  Keep private records out of the public event, torrent and web seed
  builders. Publishing a private item starts a separate operation with a
  fresh record, fresh encryption when protected, a disclosure preview and
  fresh consent. Leave the original and its permissions alone. Test that
  restoring a private receipt with trackers previously configured still
  produces no magnet, tracker traffic or relay publication.
- [x] Preserve old records. Existing pool receipts stay private. A saved
  file event can have been signed offline, so its presence says nothing
  about whether it was published. Unknown audience never grants permission
  to announce. The [v1 receipt](POOL-STORAGE.md#receipt-contract) rejects
  extra fields. Version any extension and test old readers and writers.
- [ ] Distinguish **only me**, **named people** and **public**. A paired
  transfer verifies a session. Offer enduring named access only after
  recipient binding, adding and removing people, and recovery on another
  device have an agreed, tested contract. Explain that copies or keys
  already received cannot be recalled.

### Make the recovery material usable a year later

- [x] Before upload, let the owner save the signed pool receipt and require
  acknowledgement of separate key custody. Help the owner match a receipt
  to its key among several backups without exposing the source filename.
  Test with two files of the same name and a replacement receipt. A short
  matching reference can help people choose. Always verify the full record
  and authenticate the file.
- [x] Explain what each item does, how to keep two independent copies of
  the receipt and how to keep the key separately. Never put the key in
  the receipt, browser storage, logs or a network request. Identity
  recovery words cannot replace a missing file key.
- [x] For an existing encrypted collection, preserve the exact ciphertext.
  Direct the person back to its originating app to authenticate and open
  it. Do not create a second file key or solicit recovery words.

### Answer three different questions

| Action | Evidence of success | Authority |
| --- | --- | --- |
| **Check storage** | Complete reads match the recorded sizes and hashes. Show time and coverage. | Read approved destinations only. No key, signer or writes. |
| **Test my recovery** | Use the saved material to reconstruct and authenticate the file locally. Offer to save and reopen it. | Explicit fetch and local key entry. No repair or publication. |
| **Repair** | Restore missing copies or parts, then verify each by reading it back. | Receipt owner's signer, approved destinations and fresh permission. No decryption key. |

Show a session-only list of the records the person opened. A receipt
describes the intended layout. Until checked, show **Unchecked**. Show
which locations a check will contact and the expected transfer cost in
bytes. Let the person stop it. Keep the time of any previous completed
check visible and label an interrupted or partial result as such. Keep
**Recover now** available without a full check. Someone on a metered
connection should be able to fetch just the parts they need.

| Completed check of a 2-of-4 file | Next action |
| --- | --- |
| 4 distinct parts verified | All requested parts verified at the time shown. Practise recovery. |
| 3 verified | One further part can become unavailable. Restore the missing protection. |
| 2 verified | No margin remains. Recover a copy now, then repair. |
| 0 or 1 verified | Too few verified to recover. Retry unavailable locations or find another copy. Keep the receipt and key. |

Count distinct part indices for split storage. For replicated storage,
count verified copies in distinct declared failure groups. One copy can
recover the file. Separate unchecked, unreachable, missing and mismatched
results. Never infer independent sites from hostnames or describe past
checks as a promise of future custody.

### Acceptance tests

- [x] Recover from all six surviving pairs in clean browser profiles. Test
  a wrong key, tampered receipt, corrupt part, timeout, cancellation, full
  node and loss below threshold. Never offer unauthenticated plaintext or
  attempt reconstruction writes below threshold. Retry without stale
  results or duplicate uploads of verified parts.
- [x] Also recover from one surviving replica, an old signed event with
  its relay offline and an existing encrypted collection. Replace a lost
  destination with a newly signed receipt. The old receipt still uses
  only its original destinations. Repair never deletes older remote copies.
- [x] Repeat with the public Wildbloom site unavailable using a verified
  [local build](DEPLOYMENT.md) and only the selected storage destinations.
  Start with no cached file, key or receipt. A rehearsal that only reads
  back the open session's copy cannot establish recovery after device loss.
- [x] Observe actual requests and signer prompts. Opening or importing
  makes none. Changing file, record, audience, destination or network
  profile cancels superseded work and clears affected consent. Tor-only
  paths never fall back to clearnet or load WebTorrent. Keep the existing
  [signing](EXTERNAL-SIGNING.md) and [privacy](PRIVACY.md) boundaries.
- [ ] Repeat the first demonstration on independent physical machines
  using the [Node checklist](https://github.com/forgesworn/wildbloom-node/blob/7089d393bd58947ac5926189f2a602aa304e4d35/docs/PHYSICAL-POOL-ACCEPTANCE.md).
  Have a first-time user do it without coaching. Record where they needed
  help. Repeat with keyboard, screen reader, zoom and a narrow display.
  Make every status understandable without colour.

## Milestone 2 — large files and recoverable folders

Prove the same journey with a **5 GiB synthetic file** on the native path
first. Use only disposable data. The main browser caps
source files at 256 MiB. Direct send has a separate 250,000,000-byte limit.
Keep each advertised limit until that path passes its own tests.

- [ ] Start with the existing native streaming and Node CLI capabilities.
  Provide reusable prepare, store, check and restore operations. Share
  conformance cases with the browser. Preserve [FSWNENC2](FSWNENC2.md)
  and legacy reads. Version format changes with independent vectors.
  Check the limits of every reader, receipt, node and repair tool before
  creating a backup. Tell the owner which tools can restore it.
- [x] [Compare 256 MiB, 1 GiB and 5 GiB](PRODUCT-DELIVERY.md#bounded-storage-and-recovery)
  using the same native 2-of-4 layout under a 1 GiB limit on Linux arm64.
  Restore the exact digest after two node stops. Peak client RSS was
  590, 580 and 615 MiB respectively. No upload bytes were retried.
- [ ] Agree memory, temporary space and concurrency budgets per target
  before testing. Repeat the comparison on each target, including peak
  allocated disk space, bytes retried, elapsed time and restored digest.
  Keep working memory bounded as file size grows.
  Check local space and any available quota and per-blob limits before
  upload. Handle a refusal partway through without losing verified work.
- [ ] Interrupt early, halfway and after a write whose reply was lost.
  Restart, recheck completed objects and transfer only missing work.
  Specify the retry unit. Ordinary Blossom uploads cannot be assumed to
  resume at a byte offset. Reject changed input and stale authorisation.
  Exercise full disks and cleanup after a crash. Preserve the last
  restorable version until the new one passes verification.
- [x] For folders, keep a private versioned inventory of names, paths
  and contents. Change one file, rename another and delete a third.
  Verify unchanged data is reused within the same private backup and both
  snapshots restore exactly into separate empty directories. A local
  deletion must not silently remove the previous backup. Test name
  collision rules and recovery of the inventory itself.
- [ ] Repeat the folder exercise and collision checks on each target filesystem.
- [ ] For Forge, keep a versioned manifest in Git and large files in
  Wildbloom. From a clean checkout, report the revision, manifest check
  and actual file restoration separately. Compare lengths and SHA-256
  after decryption where required, then build. Keep private locators and
  keys out of Git and build logs. Preserve legacy sources until verified.

## Follow-on — direct transfer in both directions

The proposal in Wildbloom Node `docs/FROM-DROP-DRAFT.md` and the
[shared refusal cases](../test-vectors/from-drop-draft.json) leave current
readers unchanged.
Keep the existing phone-to-Drop journey working. Specify the reserved
`from-drop` direction with Node and shared vectors before implementing
Drop-to-phone. Then test desktop-to-desktop and multiple files with
individual results. Keep receiver acceptance before peer creation, the
configured ICE allowlist, relay-only choice and receiver-acknowledged
progress. Never fall back to stored sharing without permission.

Exercise direct and relayed transfers, refusal, network changes and loss
of the final acknowledgement on physical devices. If the receiver might
already have kept the file, say so. Make retry safe for an existing file.

## How to decide what is ready

Extend the existing `smoke:browser`, `acceptance:recovery`, `acceptance:pool`,
`acceptance:get`, `acceptance:direct` and `acceptance:maximum` journeys.
Record the exact browser and Node revisions, build
hashes, platforms, fixture sizes, outcomes and remaining gaps. Use
disposable files and redact private records, locations and secrets.

Track automated runs, installed builds, public deployment, physical
recovery and human usability separately. Refresh the [independent review
brief](SECURITY-REVIEW-BRIEF.md) against the actual candidate and require
independent retest of findings. The [physical peer test](CROSS-DEVICE-ACCEPTANCE.md)
and [accessibility review](ACCESSIBILITY.md) remain distinct. Keep advising
people to retain an independent backup of irreplaceable files.

This goal leaves storage and repair with the owner and chosen operators.
It introduces no central file catalogue, hosted key recovery, mandatory
account or new default network contact. It grants no authority to deploy,
spend money, move live files or retire existing copies.
