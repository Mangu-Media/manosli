# Production checks

Dated, end-to-end proofs that the shipped manosli+ web app does what the
README promises. Append a row block per run; never rewrite history.

**What is checked.** `v4/app/e2e/player.spec.ts` (Playwright, Chromium) runs
the same six steps against whatever `E2E_BASE_URL` points at:

| # | Step | Assertion |
| --- | --- | --- |
| 1 | load `/app` | HTTP 200, `<title>` contains "manosli", the "Top Charts" section renders, local-storage state key `manosli.player.v1` is written (no session → local mode) |
| 2 | play a track from the demo catalogue | click the first chart row; the detached `Audio` element gets a `/audio/*.mp3` src, reaches `paused === false` with `currentTime > 0`, and `currentTime` still advances one second later; the now-playing bar shows the track |
| 3 | like it | heart turns filled; `likedTrackIds` in localStorage grows by exactly one id |
| 4 | reload, like persisted | `likedTrackIds` is identical after reload; the row's heart is still filled |
| 5 | open `/studio` | HTTP 200, "Artist Studio" visible |
| 6 | zero page errors | no uncaught exceptions (`pageerror`) during the whole run; console errors are attached as an annotation but do not fail the run |

The spec is read-only with respect to any backend: it never signs in or
creates an account, so the account-sync API (`/api/library/sync`, which needs
`MONGODB_URI` / `JWT_SECRET`) is not exercised and its state does not affect
the result. Likes live in the test browser's localStorage only.

How to run:

```bash
cd v4/app
npm install --package-lock=false --legacy-peer-deps
npm run build
npx playwright install --with-deps chromium
npm run test:e2e                                           # local build via vite preview
E2E_BASE_URL=https://manosli.vercel.app npm run test:e2e   # read-only run against production
```

CI (`.github/workflows/ci.yml`) runs the local-build variant on every pull
request and push to `main`, after `npm run build` and the verifier scripts
(`v4/verifier/run.sh`).

---

## 2026-12-14

Tester: Claude (for redinc23). Source: branch `claude/ci-and-e2e`, based on
`main @ 659370d`. Playwright 1.66.0, Chromium (Chrome for Testing
160.0.8195.19), Node 22.

| Run | Target | Commit | Started (UTC) | 1 load `/app` | 2 play | 3 like | 4 reload persisted | 5 `/studio` | 6 page errors | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| local build | `http://127.0.0.1:4173` (`vite preview` of `npm run build`) | 659370d + this branch | 2026-12-14T20:32:47Z | pass (818 ms) | pass (2257 ms) | pass (484 ms) | pass (305 ms) | pass (169 ms) | 0 | **PASS** (4.3 s) |
| production | `https://manosli.vercel.app` | 659370d (Vercel deploy of 2026-09-16) | 2026-12-14T20:32:53Z | pass (1513 ms) | pass (1749 ms) | pass (750 ms) | pass (643 ms) | pass (340 ms) | 0 | **PASS** (5.2 s) |

Notes:

- Production `/app` and `/studio` return 200; `<title>` is
  "manosli+ — Sound, understood."; `/audio/ledger.json` lists 23 files.
  The track played in both runs was the first "Top Charts" row
  (`/audio/*.mp3`, served same-origin).
- No console errors were recorded in either run.
- The production bundle hash (`assets/index-BkBNWhhM.js`) differs from a
  fresh local build (`assets/index-CKjZ7lGn.js`) because the repository has
  no lockfile and dependencies resolve afresh on each install. The behaviour
  under test was identical.
- Verifier scripts v2, v3, v4, v5, v7, v8, v9, v10 all exit 0 on this tree
  (v1 and v6 are superseded and are not run; see `v4/verifier/README.md`).
- `npm run lint` reports 54 pre-existing errors in `src/`; lint is therefore
  not part of the CI gate yet. The new `e2e/` and `playwright.config.ts`
  files lint clean.
