# Record the Wildbloom explainers

**Practice and Setup** use the homepage. Practice recovers the built-in
picture from two parts, with simulated storage and no file picker. Setup
shows the reviewed desktop downloads and selects a public instruction
without downloading software, changing the clipboard or contacting an
assistant. Both recordings use isolated browser sessions and a local build.
No browser address bar or server address is added to the films.

**Keep and Recover** are separate technical demonstrations. They use the production browser build, a test signer and four
disposable Wildbloom Node processes on loopback. A single session supplies
both films. The first clip in Recover is a cut forward to the actual check.
The opening picture comes from the site's valley illustration. The final
picture uses the saved download after a byte-for-byte comparison.

The separate `render.py` makes the older silent illustration. The homepage serves
the reviewed `practice.mp4` and `setup.mp4` files from `src/assets/film/`
on demand. Their matching WebVTT files supply the captions and transcripts.
Keep the technical films, voice cache and offline viewers out of the build.

## Make a cut

Use a clean filming copy containing these scripts, with no personal files.
Showreel copies untracked, non-ignored files to its recording host too.
Use the project's Node and npm versions, Chrome, FFmpeg and Showreel.
For the technical pair only, the recording host needs a reviewed `wildbloomd` binary. Set
`WILDBLOOM_NODE_BIN` there if it lives outside the default sibling build.
The voice helper uses the local Showreel checkout under
`~/WebstormProjects/showreel` or `SHOWREEL_ROOT`.

From the project root, run the following commands in order. The first step
sends uncached script lines and voice direction to the configured speech
service and incurs a charge. Use only the public narration script.
The recorder uses real time for approvals, downloads and storage checks.
The action highlights and pauses are timed to the narration.

```sh
node scripts/marketing-film/voice.mjs
showreel record beginners --on m4
showreel cut practice setup
node scripts/marketing-film/preview.mjs
```

Open `~/Builds/wildbloom/video/Wildbloom-Start.html` in Chrome. Both films,
captions, transcripts, practice run and setup helper work offline. The
installer and client links open real destinations when chosen. The
`cut/` folder holds the individual MP4 and WebVTT files.

For the separate technical pair, use the same voice preparation, then run
the following commands. Record both films together in one disposable pool.

```sh
showreel record journey --on m4
showreel cut keep recover
node scripts/marketing-film/preview.mjs --technical
```

The technical viewer is `Original-technical-cuts.html` in the same folder.

## Review before publishing

- For Practice, turn off place 1 and check the disabled action, bring back
  place 4 and recover the picture. For Setup, check the platform labels,
  signing status and highlighted text. Verify no network or clipboard use.
- Check that Keep shows the test setup, separate key and receipt downloads,
  upload consent and four verified parts. Keep the signer and receipt
  contents masked. Never use a personal browser profile.
- Check that two nodes actually stop and that a fresh context with no
  signer restores the original bytes. The test uses a single computer.
  It does not demonstrate independence across physical sites.
- Watch the actions with captions enabled and listen through the gaps,
  including the end of each take. Check the transcript links, caption files,
  both downloads and the narrow layout. Recheck timing after any voice change.
- Keep playback user initiated. The offline review file embeds the films.
  For a website release, serve the separate media on demand and check
  the production player and deployment tests.
