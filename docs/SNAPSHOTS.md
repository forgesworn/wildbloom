# Private folder snapshots

**Use disposable data only.** A 5 GiB storage test exhausted a 16 GB Mac.
The native reader now avoids retained Node Blob streams. The storage
test also requires an external memory limit. Ordinary CLI commands have
no such limit. See the [measurements and incident record](PRODUCT-DELIVERY.md#large-file-evidence)
before choosing an input size.

This is a local operator trial for disposable files. Keep your independent
backup. Use the Node.js CLI in this checkout with the pinned Node version,
installed dependencies and a private working directory outside Git. The
browser and Drop do not open snapshot inventories. A 5 GiB trial ceiling
does not change any browser, Drop or storage operator limit.

## What survives losing the computer

- Save two independent copies of the exact `receipts.json` bytes, the
  SHA-256 printed by **prepare**, the ordered four-line node file and
  the owner's public hex key. Keep the digest somewhere you trust. A
  different valid old version also has valid signatures.
- Secure the file recovery key separately. Losing it loses access to the
  entire series. Identity recovery words cannot replace it. Never send it
  to a signer, storage operator, repository or build system.
- Retain a working CLI version, dependency lock and setup instructions.
  Practise on a fresh machine. Restoring needs two different verified
  part indices **for every object including the inventory**. No signer,
  local encrypted pieces, original machine or relay is needed.
- The receipt list reveals the owner, destinations, encrypted sizes,
  object identities and reuse across snapshots. Treat the list, pin,
  node file, working folders and signing exchange as private. Operators
  can observe requests and repeated content. A shared failure group is
  a real-world property. Four names alone cannot establish independence.

## Rehearse with a test folder

Run from the repository root. Set the shell variables below to private
absolute paths. `OWNER` is the 64-character lower-case **public** key.
`KEY` is a new file path on separate private storage. No key value belongs
on the command line. Use an empty, trusted parent for each new folder.
Keep the source still during preparation. Avoid shared or synchronised
temporary directories. Local filesystems must support hard links.

`NODES` points at a UTF-8 text file. Replace these examples with four
approved, distinct HTTPS origins in four declared failure groups. Keep
line order, groups and optional weights unchanged. The CLI uses direct
connections. Only explicit loopback development permits HTTP with
`--allow-loopback`. There is no Tor mode in this trial.

```text
https://one.example site-a 1
https://two.example site-b 1
https://three.example site-c 1
https://four.example site-d 1
```

```sh
npm run snapshot -- help
npm run snapshot -- key --key "$KEY"
npm run snapshot -- prepare --source "$SOURCE" --stage "$STAGE" \
  --key "$KEY" --owner "$OWNER" --nodes "$NODES"
```

**Prepare** does no networking. For each new encrypted piece and the
inventory, review the unsigned event at the prompt, sign with the external
owner signer and return only the complete signed event as `signed.json` in
the indicated directory. Each prompt uses a new temporary directory.
A large snapshot can require hundreds of manual signatures. No automatic
signer or key import is provided. An interrupted hand-off may leave a
private temporary directory. Inspect and remove only your own abandoned
handoffs after closing the process.

Save the recovery materials above before continuing. Set `PIN` to the
printed digest. If operators supply limits, add `--limits "$LIMITS"` to
**store**. The file is a JSON array in node order with four entries like
`{"maxBlobBytes":20000000,"availableBytes":3000000000}`. This conservative
test assumes an empty store even on retries. It neither discovers nor
reserves capacity. Without limits, confirm capacity with each operator
first. A refusal can still happen during storage.

```sh
npm run snapshot -- store --stage "$STAGE" --pin "$PIN" \
  --owner "$OWNER" --nodes "$NODES" --saved-separately
```

**Store** checks the pinned list, approved destinations and every staged
encrypted object before the first request. It checks existing parts by
reading them, asks for fresh scoped signatures for uploads and verifies
the result by reading it back. Each upload hand-off closes after 60
seconds and is bound to the exact host and part digest. Never reuse it.
The inventory goes last. On interruption
or refusal keep the completed stage and repeat the same command. The retry
unit is one complete missing or unverified part at a destination. If a
successful write lost its reply, a matching read avoids uploading it
again. There is no byte-offset resume. Re-running store never consults
a changed source. Prepare a new version to capture edits.

For the recovery rehearsal use a fresh directory named by `SAVED` holding
only your backed-up `receipts.json`. Use the saved digest and node file.
`OUT` must not exist.

```sh
npm run snapshot -- check --stage "$SAVED" --pin "$PIN" \
  --owner "$OWNER" --nodes "$NODES"
npm run snapshot -- restore --stage "$SAVED" --pin "$PIN" \
  --owner "$OWNER" --nodes "$NODES" --key "$KEY" --output "$OUT"
```

**Check** reads storage without a signer or recovery key. Results are in
inventory-first order, then receipt-list order. Each `verified` array is
indexed by part and counts verified locations. Exit 0 means all requested
protection was present during the check. Exit 2 means incomplete coverage.
If every object is still `recoverable`, save a copy now. Exit 1 means the
operation failed. Retain all materials and retry unavailable destinations.

**Restore** fetches the encrypted inventory, checks its contents against
the signed list and retrieves enough verified parts. It checks each
authenticated piece and the complete length and SHA-256 before exposing
the final file name. On a handled failure it removes its new output
directory. After a hard stop a private directory can contain a plaintext
`.partial` and completed files. Treat it as incomplete, retry into a fresh
directory and securely handle the abandoned files. Never overwrite an
earlier recovery. Open the recovered files independently.

## Keeping another version

Prepare into a **new** stage with the same key, owner and node list, adding
`--previous "$STAGE" --previous-pin "$PIN"`. This requires the old local
stage. The CLI reuses verified encrypted pieces and signed receipts for
unchanged whole files, including renamed ones. Changed files are sealed
again. Each version has its own encrypted inventory, list and pin.
Deleting a source file does not delete earlier remote data. Keep the
previous stage, records, key and independent originals until you have
restored and checked the successor. Reused pieces remain necessary for
both versions. There is no remote garbage collection or unattended repair.

## Format and resource limits

- `wildbloom.snapshot/1` is an experimental local container. Each 32 MiB
  piece (last may be shorter, one piece even for an empty file) and
  `index.bin` use the existing FSWNENC2 encoder with a common recovery
  input and fresh per-object randomness. Each has its own signed v1
  2-of-4 erasure pool receipt. The envelope and pool formats are unchanged.
- The encrypted JSON inventory has `format` and `files`. Each file records
  `path`, `size`, `sha256` and ordered signed `pieces`. The separate raw
  UTF-8 receipt list has `format`, signed `root` and unique signed
  `pieces`. Pin the exact bytes including whitespace. Reformatting changes
  the digest. No interoperability with another snapshot reader is claimed.
- One object at a time, up to 5 GiB total source, 1,024 files and 1,024
  pieces, 8 MiB each for inventory and list. Staging needs roughly a
  source copy plus envelope overhead, restoration a new source copy.
  Space checks reserve at least another 128 MiB. Allow for old stages
  and failed runs. Total remote part bytes are roughly twice the sealed
  data before read-backs. See [measurements](PRODUCT-DELIVERY.md).
- Regular files only. No empty directories, symlinks, special files,
  permission or date preservation. Paths use slash separators, up to
  240 ASCII characters and 100 per component. Start with a letter, digit,
  underscore or hyphen. Remaining characters may also include spaces
  and dots except at the end. Case collisions, reserved device names
  and aliases are rejected. This is a restricted subset for the trial.

## Running the storage test

Run this on the M4 in a fresh, disposable Linux container. Use an
isolated checkout and a reviewed Linux `wildbloomd` for the same CPU.
Install the locked dependencies with `npm ci --ignore-scripts` and
compile with `node_modules/.bin/tsc -p tsconfig.native.json` inside a
limited build container. The command below uses that compiled copy.
Keep the live checkout, real stores and personal data out of the mounts.

Allow six times the source size plus 4 GiB free **on both the host and
the container filesystem**. A virtual disk may report more free space
than the host has. For 5 GiB this means at least 34 GiB free. Leave
headroom for other jobs. Keep the temporary data on disposable disk.

```sh
docker run --rm --init --network=none --user=node \
  --memory=1g --memory-swap=1g --cpus=2 --pids-limit=128 \
  --cap-drop=ALL --security-opt=no-new-privileges \
  -v "$COMPILED_CHECKOUT:/app:ro" -v "$LINUX_DAEMON:/wildbloomd:ro" \
  -w /app -e WILDBLOOM_NODE_BIN=/wildbloomd -e TOKIO_WORKER_THREADS=1 \
  -e WILDBLOOM_SNAPSHOT_MIB=33 node:24.19.0-trixie \
  timeout --kill-after=6s 25m node scripts/pool-acceptance.mjs --snapshot
```

Begin with 1 or 33 MiB. Increase to 256, 1024 and 5120 MiB one at a
time, checking restored digests, memory and free space between runs.
Stop on failure. The npm entry checks the budget before compilation.
The direct entry checks again before starting the four storage processes.
Both require a private Linux cgroup v2 with a memory limit of at most
1 GiB and swap disabled. A JavaScript heap limit alone misses native
buffer storage and child processes. The kernel limit applies even if
the client stalls. Removing the container discards the fixtures even
when the client cannot run its cleanup handler.

## Git checkout verification

For a project whose asset names and digests may be disclosed, commit only
a `wildbloom-files.json` manifest of expected **restored** files. Each entry
contains exactly a relative path, byte length and lower-case SHA-256.
Never commit the private receipt list, signing exchange, node file, key
or stages. Keep any legacy large-file source available.

```json
{"format":"wildbloom.files/1","files":[{"path":"empty.bin","size":0,"sha256":"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"}]}
```

```sh
npm run snapshot -- verify-checkout --checkout "$CHECKOUT" --output "$OUT"
```

Use a trusted clean checkout at the intended revision and a separate
restored folder. Confirm the reported revision, manifest validation and
full file verification independently. Missing, extra or different files
stop the check. The command does no networking and runs no build. Run
the project's build only after all checks succeed. The automated trial
uses a disposable local repository and synthetic build. It leaves Forge
and existing assets alone.
