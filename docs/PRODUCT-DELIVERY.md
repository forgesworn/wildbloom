# Recovery and release evidence

20 December 2026. [Product goal](PRODUCT-GOAL.md) ·
[Rehearse a recovery](POOL-STORAGE.md) · [Folder trial](SNAPSHOTS.md) ·
[Release gates](ACCEPTANCE.md)

**A fresh browser recovered the original bytes after two losses, repair and
a second loss.** The owner used a signer for repair. Recovery from the
repaired pair used the same receipt and a separately held key with no
signer, discovery relay, peer network or retained file. All the nodes
were disposable processes on one machine. Independent custody and a
first-time user's ability to recover unaided still need demonstration.

## Public release on 20 December 2026

The [web deployment](https://github.com/forgesworn/wildbloom/actions/runs/50659746926)
at `30609c8` includes the recovery changes and the hover contrast fix.
An independent download from [the public site](https://wildbloom.forgesworn.dev/)
matched all 15 files in the build record
(`19f4a44ad772b22b66a21cd5397d8b9abbc49d475a32da485a3b26bab6b7e3dd`).
This identifies the build before the installer links changed.

The [Windows and Linux preview](https://github.com/forgesworn/wildbloom-node/releases/tag/v0.3.17-preview.1)
includes Drop's save confirmation. The [installer workflow](https://github.com/forgesworn/wildbloom-node/actions/runs/50661319348)
at `c2e891a` exercised the installed Windows NSIS and Linux Debian packages
on hosted runners. It built the MSI and RPM without installing them.
All four are unsigned manual installs.

The [signed Mac 0.3.17 preview](https://github.com/forgesworn/wildbloom-node/releases/tag/v0.3.17-preview.2)
includes the same Drop change from `c2e891a`. Apple accepted the app and
disk image for each architecture. The [installed upgrade checks](https://github.com/forgesworn/wildbloom-node/actions/runs/50675642736)
verified the signed, stapled images by SHA-256. Fresh Apple Silicon and
Intel runners upgraded from 0.3.3 to 0.3.17 and retained the operator's
settings and onion identity after restart. These are manual installs.
Physical Mac, login and reboot checks remain open.

The `--latest` check downloaded all six public installers and compared
their hashes with the [reviewed record](node-previews.json), GitHub
digests, checksum lists and platform evidence, including Apple acceptance
for the two Mac images. The review workflow flags changes for a person
to check. See [the product goal](PRODUCT-GOAL.md) for outstanding trials.

## What was tested locally

| Component | Local revision or SHA-256 |
| --- | --- |
| Original browser and snapshot candidate | `f4f51610dac86ac23b6e9a9620f0a33a6b7a5be4` based on `cf5b86b36f697bf84d06a73f562a07145a578665` |
| Native memory fix and capped acceptance | `7f1f9c87172f1793402b8b062598341963c0ead2` |
| Node, Drop and Rust probe | `ca2ba1ce9a864082c9d2de7b618c0e7d362c1f47` based on `7089d393bd58947ac5926189f2a602aa304e4d35` |
| Foregather | `25097d9ac2d3a174b37711579c9f921d55d99648` |
| Original macOS browser build, 15 files | `88dc39ae788f03f42eece86e4e751df52900e9d65ff9fe8af33cd9d08192fbd5` |
| Revised Linux browser build, 15 files | `eadd794ef1dfec23c441a5a6b67f6d9c923ab0d4fc9ffc34eac6538b954e5e96` |
| npm lock | `068edc51fa47df07c1fa175618897ad244fda6e7c8a18509cf27fbfa0e13bb57` |
| Foregather server, debug | `781f44e43160715d1c773b49fa7887e36a65a7a5a6f2571acd8680088cea8a78` |
| Storage daemon, initial debug build | `339b8946489cb109e03dacccea23fb57fe2ffe26e4416b524e8260bf9f41d13e` |
| Storage daemon after workspace tests, debug | `ef0b263510d7b06874eeab56ac97dc70ab9a3486fbb3b294841eb1dde65c782e` |
| Linux arm64 storage daemon, debug, Rust 1.94.1 | `82837f3ff0dd17b3f1dee3c5e96184fae68b83b0f7f8ea18fb599c681b02a82c` |

The original run used macOS 14.6.1 arm64, Node.js 24.19.0, npm 11.17.0
and Chrome 158.0.8127.108. All daemon builds use the same daemon source. The
recipient and direct fixtures use separate loopback pairing builds.
The production hash applies to the main browser build. No installed
desktop package or public deployment of this revision was tested.

The revised source passed type checking and 715 tests in 47 files
on the M4 in isolated Linux arm64 containers. Core line coverage was
96.9%. The install policy, vectors, cross-device self-test, checkout
preflight tests, build, deployment acceptance and secret scan passed.
The deployment verifier used a disposable Git copy with no remote.
Chrome for Testing 158.0.8127.18 passed browser smoke and storage
discovery with the image's Node.js 24.24.0 runner. The build and
snapshot tests used the pinned 24.19.0. The earlier browser pool and
desktop results below apply to the original candidate.

## Recover, check and repair

- `npm run ci` passed locally. 703 tests in 46 files, build and deployment
  checks, Chrome smoke, storage discovery, secret scan and dependency audit.
  The audit retained the existing Node-only UDP parser exception for
  `GHSA-2p57-rm9w-gvfp`. The Playwright Firefox smoke passed. Playwright
  WebKit could not start a blank page in 90 seconds on this host.
- `npm run acceptance:pool` used a 1,048,595-byte source, six real
  loopback nodes including spares, and two later replacements. All six
  choices of surviving indices restored identical bytes in fresh contexts.
  Browser routing refused the other destinations for the six combinations.
  The check read only selected locations. Interrupting it preserved the
  previous completed observation. A one-part result gave retry guidance.
  The test also stopped real processes, recovered from parity, repaired
  onto approved spares, verified four parts and stopped the old survivors.
  A new profile downloaded the exact source from the repaired pair.
  Replacements required a new signature and retained previous assignments.
  Native receipt import and repeated owner repair passed. Unit tests
  separately cover missing, mismatched, unreachable and unchecked parts,
  signature and identity refusal, deadlines, interrupted writes and reuse.
- `npm run acceptance:pool -- --existing-envelope` recovered all six
  pairs for a 65,608-byte encrypted fixture without creating a new key.
  The originating app must still authenticate the restored collection.
  `npm run acceptance:recovery` stopped the original node, restarted the
  replica and recovered through a relay and from a saved event after the
  relay stopped. A wrong key and a corrupt copy yielded no plaintext.
- `npm run acceptance:maximum` and the optional
  `WILDBLOOM_MAXIMUM_IN_MEMORY=1` variant passed consecutively with a
  352 MiB reported JS heap limit. Disk and in-memory 256 MiB inputs
  produced 269,488,200-byte envelopes and exact downloads. One byte
  over the limit was refused. Earlier loaded runs intermittently failed
  preparing an in-memory blob or returning from a download. A smoke
  rerun also timed out starting the explainer film. Retest on low-memory
  hardware. A JS heap setting does not constrain total browser memory.

## Sharing and installation

- `npm run acceptance:get` passed 19 cases against real Foregather and
  synthetic storage. Drop's `drop_share_to_the_get_page` test also used
  real disposable storage and a 1,500,000-byte synthetic PDF. The
  browser driver checked the three words, recipient screen, reply count
  and file digest. The engine checked its share state and the actual
  stored object before and after the reply. The default policy deleted
  the shared copy after the person confirmed. Blocked and cancelled
  clicks were simulated by preventing the download. Repeated saves,
  closing the tab, losing the reply and the old recipient from
  `cf5b86b` did not authorise deletion. The reverse combination used a
  sender with no open reply channel. An installed legacy sender and
  native OS download dialogues remain untested.
- To repeat, build the recipient with
  `VITE_WILDBLOOM_PAIR_RELAY=http://127.0.0.1:5472/pair/v1/`. Use the
  Node desktop `tests/drop-get-journey.mjs` driver and the matching
  ignored Rust test, with a fresh hand-off directory per case. Set
  `GET_OUTCOME` to `confirm`, `close`, `lost` or `legacy`. Only the last
  uses the previous browser build. Never retain the hand-off files.
- Node workspace formatting, Clippy with warnings denied and workspace
  tests passed with one ignored test. The separate desktop crate passed
  six share and fourteen direct-message tests. The wider ignored
  `drop_end_to_end` test passed both retention policies and preservation
  of the owner's copy. One intervening run timed out waiting for a watched
  file. The rerun passed. Desktop `npm test` covered mocked IPC, rows,
  settings, sharing, keyboard, accessibility and 15 direct-window cases.
- `DIRECT_FAKE_MEDIA=1 DIRECT_REQUIRE_TURN=1 npm run acceptance:direct`
  passed 12 cases, including a host-only path, genuine coturn, a cut
  path with ICE restart, refusal, departure and the 250,000,000-byte
  offer limit. This uses two Chromes, an emulated phone and a test
  receiver. Only the isolated synthetic-device contexts could gather
  reachable host candidates here. The default exposed a tunnel interface.
  The receiver samples time and byte count together to avoid counting
  automation delays as traffic bursts. Production permissions are unchanged.

## Large-file evidence

**The 5 GiB synthetic file restored exactly after two node stops.**
The client peaked at 615 MiB on Linux arm64. This is one file on a
single physical host. The ordinary macOS CLI and independent storage
operators remain unqualified.

### What went wrong

The first 5 GiB run exposed a truncated file length. On the pinned
runtime `openAsBlob` reported 1,073,741,824 bytes for a 5,368,709,120-byte
file. The original restore check failed. The corrected source reader uses
filesystem lengths and explicit offsets. A sparse-file regression checks
the tail across the 4 GiB boundary. Acceptance checks the piece count
before any upload.

In the second run the reader staged all 160 pieces. During storage the
owner reported the Node.js process at 21 GB on a 16 GB Mac with 37.3 GB
of swap used across the machine. The process was terminated before
verification and recovery. Its disposable stores and staging area were
removed. There was no allocation trace from that machine.

The M4 reproduced the growth with just 256 MiB in an isolated Linux
container. During preparation the JS heap was about 38 MiB while
`arrayBuffers` reached 626 MiB. The kernel killed the process at the
1 GiB group limit. Forcing collection between pieces still left roughly
99 MiB more buffers per full piece, consistent with a 33 MiB envelope
and its four coded parts. Even before any upload, 160 such increments
would total about 15.5 GiB.

An isolated Node.js 24.19.0 comparison used eight fresh 4 MiB files per
method and collected garbage before and after. A stream reader, async
stream iteration and a streamed file write each left 32 MiB of extra
buffers. Sliced array-buffer reads left zero extra MiB. The native path
now hashes and writes in slices of at most 1 MiB and hands HTTP one
size-checked coded part as bytes. Browser hashing still reads a stream.
The encoding, receipts and file limits are unchanged.

### Bounded storage and recovery

The [test procedure](SNAPSHOTS.md#running-the-storage-test) uses a fresh
Linux cgroup v2 on the M4 for each input. The client, Git, synthetic build
and four real storage processes share 1 GiB with no swap, two CPUs and a
25-minute timeout. Only loopback is available. The host and guest were
checked for free disk space. Both entry points refused a looser memory
limit. A nonzero swap allowance, an unknown size and mixed fixture flags
were also refused. The ordinary operator CLI has no enforced memory cap.

The test uses one object at a time, 32 MiB pieces,
a 2-of-4 layout, no tracker and no automatic signer in the product.
The harness signs synthetic events in process. Its time includes
preparation, storage, read-backs, complete and degraded checks, recovery,
manifest comparison and a disposable build. Client RSS excludes storage
processes. Staged bytes exclude the source, remote stores, recovered
files and filesystem overhead. Upload bytes exclude reads and headers.
Use the figures for sizing a trial only. Load varied during the runs.

After the fix, every run below restored the exact length and SHA-256
using the separately saved receipts and key after two nodes stopped.
The synthetic checkout verified and built, then refused a changed file.
There were zero retried upload bytes and zero out-of-memory events.

| Source MiB | Pieces | Client peak RSS KiB | Group anonymous MiB | Staged bytes | Uploaded bytes | Elapsed ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 139,288 | 96 | 2,166,177 | 4,325,696 | 1,253 |
| 33 | 2 | 537,224 | 444 | 36,771,418 | 73,532,880 | 6,676 |
| 256 | 8 | 603,940 | 559 | 276,909,221 | 553,788,688 | 45,173 |
| 1,024 | 32 | 593,872 | 543 | 1,107,435,005 | 2,214,761,104 | 174,806 |
| 5,120 | 160 | 629,284 | 562 | 5,537,364,610 | 11,074,198,160 | 890,889 |

| Source MiB | Restored SHA-256 |
| ---: | --- |
| 1 | `30e14955ebf1352266dc2ff8067e68104607e750abb9d3b36582b8af909fcb58` |
| 33 | `31403318ac5b6c9f70c69605c3baf916dafd2898dec61ab7d4f4c88f9a3dded7` |
| 256 | `80e296af57e84df0ca0c9bf61692a777a8011f7c50181612b047b8e0460276ba` |
| 1,024 | `1f7e0c0d3fefe5579e556a04f7796b7de01278916e49a6d31df864e16adf1708` |
| 5,120 | `57e12af0a841bfd8cff0ebec8c4e8bac76cd05687abc0f1920bebc21c22de6be` |

From 256 MiB to 5 GiB, input grew 20-fold while peak client RSS rose
about 4%. Group anonymous memory is the largest 100 ms sample, so it
can miss short peaks. File cache is charged separately within the same
limit. Including cache, the kernel recorded up to 1,024.9 MiB during
reclaim against the configured 1,024 MiB limit. For 5 GiB, the sampled
client maxima were 29 MiB of JS heap, 282 MiB external and 367 MiB of
array buffers. These counters overlap and peak at different times.

At restoration the source, staged files, uploaded parts and recovered
file together accounted for about 25.47 GiB of logical data in the
largest test. Allow additional space for the database, temporary writes
and filesystem overhead. Peak allocated disk space was not measured.

### Separate codec measurements

The Rust `wildbloom-envelope` release example `segment_probe` measured
only the streaming codec. It encrypted and opened different synthetic
data with a temporary payload high-water mark of 68,158,024 bytes in
each run. Each restored digest matched its own source.

| MiB | Pieces | Elapsed ms | Max RSS bytes | Restored SHA-256 |
| ---: | ---: | ---: | ---: | --- |
| 256 | 8 | 51,986 | 5,668,864 | `2be85ee8b69eb29fb025671366bb539a188554aac0ac55ca210b201b7c54c77e` |
| 1,024 | 32 | 187,005 | 4,571,136 | `b35a93414274c8fe4fd473fa3dd5afb837df55ff5f5371561d72b8057900b9d6` |
| 5,120 | 160 | 416,809 | 7,831,552 | `c57d6dccd0d4d4de1e2b6fefdd1e78b20b7f1c0b7ff6aca13cf50023fd99c3be` |

The snapshot tests simulated an early abort, a halfway interruption,
a lost upload reply, insufficient space, a 507 refusal, a final link
failure and an abandoned output directory. They checked refusal of
changed source and staged data, no duplicate confirmed writes, exact
restoration of both versions after edits, rename and deletion, and
preservation of older data. A hard power loss, target-specific budgets,
cross-platform filesystem behaviour and operational signing at scale
remain open. The manifest and build tests use a synthetic Git project.
No Forge data moved and no legacy source was retired.

## Review the screens

Use the candidate build above with `npm run serve:production` and its
printed loopback origin. Prepare four disposable permitted storage nodes,
two empty spares, a test external signer and a reference photo. Retain
independent copies. Use the matching Drop engine and pairing fixture
for recipient review.

1. **Keep** at `/#client-keep`. Choose the split layout and inspect the
   photo. Check the bytes, failure groups and matching references. Save
   the key separately and two receipt copies. The storage action needs
   consent. Check read-back and absence of public events.
2. **Recover** at `/#client-retrieve`. In a fresh profile open the private
   receipt with two nodes down. Look for Unchecked, inspect destinations
   and cost, run a check, interrupt a repeat and confirm the time stays
   unchanged. Save and open the photo outside the browser. Compare the
   original digest. Repeat the second loss and below-threshold exercise
   in the [first demonstration](PRODUCT-GOAL.md#the-first-demonstration).
3. **Share**, **Drop sharing settings**, **share sheet**, **file list**
   and **Get**. Inspect the policy before sharing. Try both settings,
   decline mismatched words, cancel a save and use Save again. Confirm
   only after opening the saved file. Compare the actual copy and both
   screens. Check that missing confirmation leaves the outcome unknown.
4. **Publish** at `/#client-public`. Confirm the previous file, key,
   receipt and consent have gone. Prepare a new disposable file. Compare
   the preview with the signing request. Do not publish to public relays.
5. Repeat with keyboard, screen reader, high zoom, narrow width and
   first-time users without coaching. Record assistance and failures.
   Repeat on independent devices before claiming physical recovery.

Enduring named access, reverse direct transfer, desktop-to-desktop and
multi-file transfer remain open. The draft direction and refusal vectors
are for review. The site still requires the [independent review and
retest](SECURITY-REVIEW-BRIEF.md), [physical peer exercise](CROSS-DEVICE-ACCEPTANCE.md),
[manual accessibility checks](ACCESSIBILITY.md) and outstanding release
gates. Keep independent backups of irreplaceable files.
