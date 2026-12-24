# Web Demo Development Plan

**Goal:** a fully working browser demo of Coin Dealer Desk that is deployed to GitHub Pages,
so anyone with the link can try the real dealer workflow (intake → receipt → pricing → sale →
flip preview) without installing anything.

**Status:** Proposal — not yet started.
**Owner:** Joe Wittlich
**Target branch:** `features` (merged to `main` via PR; Pages deploys from `main`)

---

## 1. Success criteria (definition of done)

The demo is done when all of these are true:

- [ ] `https://joewittlich.github.io/coin-inventory/` loads the full app with no console errors and no CSP violations.
- [ ] A visitor can complete the real workflow end to end: add a coin, review and confirm it, see `CD-0001` assigned, add a photo/invoice, see suggested listing price, record a sale, see realized profit.
- [ ] Data persists across page reloads (IndexedDB in the visitor's browser).
- [ ] "Load sample data" seeds a couple of realistic coins so the demo is not an empty table.
- [ ] A visible demo banner states that data stays in this browser and this is a demo, not the product.
- [ ] `npm test` (domain + desktop store) and `npm run test:desktop` (Electron smoke) still pass unchanged.
- [ ] The web build has its own tests: unit tests for the browser desk logic and a headless browser smoke test, both green in CI.
- [ ] The GitHub Actions `pages` workflow builds and deploys automatically on push to `main`.
- [ ] README has a "Live demo" section with the link, and a short "Demo limitations" list.
- [ ] The Electron app is not modified in any user-visible way and its packaging/release flow is untouched.

---

## 2. Non-goals (explicitly out of scope for this iteration)

- No server, backend, accounts, login, or multi-user sync — Pages is static hosting only.
- No change to the desktop app's features, pricing rules, or storage format.
- No auto-update, no import/restore of desktop backups (a JSON download is offered instead,
  clearly labelled as a data copy, not a verified backup).
- No new dependencies in the runtime bundle (devDependencies only: `fake-indexeddb` for tests).
- No attempt to make the demo a production web product (auth, hosting database, attachment
  object storage would be a separate project — see §9).

---

## 3. Key design decisions

| # | Decision | Rationale |
|---|---|---|
| D1 | Reuse `src/domain.ts`, `src/types.ts`, `src/renderer.ts`, `src/index.html`, `src/styles.css` as the web UI. | Renderer is pure DOM (`textContent` only, no `innerHTML`) and already talks to one interface: `window.desk: DeskAPI` (`src/types.ts:78-88`). |
| D2 | Extract the business rules that live inside `Store` (`src/store.ts`) into a platform-neutral core module so the web store cannot drift from the desktop store. | Stock numbering, sale locking, currency lock, attachment validation must behave identically in both targets. Existing tests (`src/store.test.ts`, Electron smoke) guard the refactor. |
| D3 | Web persistence = IndexedDB, one JSON document for the whole desk state (settings, coins, attachment metadata, attachment blobs kept in a separate IDB store). | `snapshot()` already returns the full dataset and the renderer is built around it; dealer-scale data is small; matches the existing design. |
| D4 | Platform differences are surfaced through a small `platform` field on `Snapshot` (`"desktop" | "web"`), not by forking the renderer. | Lets the renderer relabel "Back up" → "Download data copy" and the data-path line without duplicating UI code. |
| D5 | Web attachments use a hidden `<input type="file">` created in the `addAttachment` call (still inside the click's user activation). Photos are returned to the renderer as data URLs, same as the desktop IPC returns today. | Zero renderer change; current CSP `img-src data:` keeps working. (Blob URLs are a fallback if large photos become a memory problem.) |
| D6 | `backup()` in the web build downloads a JSON data copy (no attachment bytes, same content as private export) and the UI says so. | "Verified backup" byte-verification is desktop-only; the demo must not claim a guarantee it can't keep. |
| D7 | Static build output goes to `dist-web/` via esbuild (already a devDependency, already bundles `renderer.ts` in `scripts/copy-ui.cjs`). | Same toolchain, no new build system; desktop `dist/` untouched. |
| D8 | Deployment = GitHub Actions `pages.yml` (build → `actions/upload-pages-artifact` → `actions/deploy-pages`), triggered on push to `main` plus `workflow_dispatch`, with a path filter so unrelated merges don't redeploy. | Least-privilege Pages deployment; repo is public so Pages is free; relative asset URLs in `index.html` already work under the `/coin-inventory/` subpath. |
| D9 | Tests: node:test for pure core + browser desk logic (in-memory storage adapter, and `fake-indexeddb` for the IDB adapter); Playwright Chromium against a local static server for the browser smoke. | Matches the project's existing test style (node:test, Playwright); no new test framework. |

---

## 4. Target architecture

```
src/
  domain.ts            (unchanged) pure validation + money math
  types.ts             (+ Snapshot.platform: "desktop" | "web")
  renderer.ts          (small changes: platform-aware labels)
  index.html/styles.css (unchanged, or + demo banner element)
  store.ts             (desktop SQLite store; delegates transition rules to desk-core)
  main.ts/preload.ts   (unchanged — desktop only)
  desk/
    core.ts            NEW pure state transitions shared by both targets
    storage.ts         NEW DeskStorage interface (load/save desk document)
  web/
    idb-storage.ts     NEW IndexedDB implementation (+ memory implementation for tests)
    browser-desk.ts    NEW WebDesk implementing DeskAPI over core + DeskStorage
    entry.ts           NEW web bootstrap: attaches window.desk, sets platform/banner
    sample-data.ts     NEW sample coins for the "Load sample data" button
scripts/
  build-web.cjs        NEW esbuild → dist-web/ (+ index.html, styles.css)
  smoke-web.cjs        NEW Playwright Chromium smoke against dist-web/
.github/workflows/
  ci.yml               (+ web tests + web smoke job)
  pages.yml            NEW build + deploy to GitHub Pages on push to main
```

### `src/desk/core.ts` (shared business rules)

Pure functions over a plain state object:

- `nextStockNumber(state)` / `assignStockNumber` — `CD-0001` sequence rules.
- `saveCoin(state, id | null, input)` — create/edit rules: never assign numbers on drafts, reject `Sold`, reject editing sold records, reject setting status `Sold` by edit.
- `sellCoin(state, id, input)` — lifecycle checks (received before sold, date ordering), fee snapshot, net computation, immutability once sold.
- `saveSettings(state, settings)` — currency lock once stock exists.
- `validateAttachmentFile(name, bytes)` — extension/magic-byte/size rules (shared with desktop).

`Store` (`src/store.ts`) keeps SQLite/SQL and delegates every rule to `core.ts`.
`WebDesk` (`src/web/browser-desk.ts`) keeps IndexedDB and delegates every rule to `core.ts`.

---

## 5. Work plan (phases as small, reviewable PR-sized steps)

Each phase ends with: tests green, one commit series on `features`, manual check of the
phase's acceptance criteria. Phases 1–4 can each land as their own PR or as one PR with
separate commits — recommend separate PRs for Phase 1 (touches desktop) and Phase 5 (deploy).

### Phase 0 — Align on this plan (this document)
- Review and approve §1–§3; resolve open questions in §8.
- **Acceptance:** plan committed; open questions answered or explicitly deferred.

### Phase 1 — Extract shared desk core (refactor, no behavior change)
- Create `src/desk/core.ts` with the pure transition functions listed above.
- Refactor `src/store.ts` to delegate to core; keep SQL schema and SQLite persistence exactly as-is.
- Add direct unit tests for core rules (`src/desk/core.test.ts`), including cases currently
  only covered through `Store`.
- Add a `Snapshot.platform` field (`"desktop"` from `Store`); adjust `types.ts`; renderer
  tolerates it.
- **Acceptance:** `npm test` (existing 7 tests unchanged except type tweaks) + `npm run test:desktop` green;
  no schema/`user_version` change; app behavior identical.

### Phase 2 — Storage adapter + browser desk logic
- `src/desk/storage.ts`: `DeskStorage` interface — load/save a serialisable desk document
  (settings, coins, sales, attachment metadata) and put/get/delete attachment blobs.
- `src/web/idb-storage.ts`: IndexedDB implementation (`coin-dealer-desk` DB, object stores
  `desk` and `blobs`), single transaction per save; graceful fallback to an in-memory
  adapter with a visible warning if IndexedDB is unavailable (private mode).
- `src/web/browser-desk.ts`: implement all `DeskAPI` methods (snapshot, saveCoin, sellCoin,
  saveSettings, addAttachment, openAttachment, photo, backup, exportInventory) over
  core + storage. File picking via hidden `<input type="file">`; `openAttachment` opens
  a blob URL; `backup`/`exportInventory` download JSON via Blob + anchor.
- Tests: `src/web/browser-desk.test.ts` using the memory adapter (node:test) covering the
  same lifecycle assertions as `store.test.ts`; `src/web/idb-storage.test.ts` using
  `fake-indexeddb` (new devDependency) for round-trip and auto-increment ids.
- **Acceptance:** `npm test` runs and passes all old + new tests; no Electron files touched.

### Phase 3 — Web entry + UI adaptation
- `src/web/entry.ts`: `window.desk = createWebDesk(...)`, populate the demo banner,
  wire "Load sample data" (seeds two sample coins via `src/web/sample-data.ts`) and
  "Reset demo data" (clears IndexedDB desk + blobs and reloads to an empty desk),
  import `renderer.ts` last.
- `src/index.html`: add hidden demo banner with `Load sample data` and `Reset demo data`
  controls (hidden unless web).
- `src/renderer.ts`: platform-aware labels only — data path → "Browser storage (IndexedDB)",
  "Back up" → "Download data copy" in web, notification text matched; anything else stays shared.
- **Acceptance:** manual run of the web build in a browser completes the full workflow,
  survives reload, loads sample data, and resets to an empty desk; desktop smoke still green.

### Phase 4 — Web build + tests in CI
- `scripts/build-web.cjs`: esbuild `src/web/entry.ts` → `dist-web/renderer.js` (bundles
  domain, core, web modules), copy `index.html`/`styles.css`.
- `package.json`: `build:web`, `test:web` scripts; include new tests in `npm test` or a
  `test:unit` script; make sure the existing desktop `npm test` command still covers everything.
- `scripts/smoke-web.cjs`: serve `dist-web/` on an ephemeral local port, Playwright Chromium:
  add coin → confirm → `CD-0001` appears → add photo → reload → data still there → record sale
  → sold badge; assert zero console errors and zero CSP violations.
- `ci.yml`: add `web` job on `ubuntu-latest` (build:web, unit tests, `npx playwright install --with-deps chromium`, smoke-web).
- **Acceptance:** CI green on `features`; `npm run build:web` + `npm run test:web` pass locally.

### Phase 5 — GitHub Pages deployment
- **Prerequisite:** Q6 (§8) decided — enabling Pages is a one-time repo-owner setting.
- `.github/workflows/pages.yml`: on push to `main` (paths: `src/**`, `scripts/**`, `package*.json`,
  `index.html`-related) + `workflow_dispatch` → `npm ci`, `npm run build:web`, upload-pages-artifact
  (`dist-web`), deploy-pages; permissions `pages: write`, `id-token: write`; environment `github-pages`;
  concurrency group `pages`.
- One-time repo setting: **Settings → Pages → Source: GitHub Actions** (manual; list in README/PR).
- Verify the deployed URL: workflow + reload persistence + no CSP violations + no console errors.
- **Acceptance:** live URL works end to end; re-running deploy on `main` is idempotent; desktop `release.yml` unchanged.

### Phase 6 — Docs, polish, review
- README: "Live demo" section with the URL and a short "Demo limitations" list
  (data in this browser only, clearing site data wipes it, no verified backup, single tab).
- Optional cheap polish: favicon/title, aria polish — only if trivial.
- PR review against §1 checklist; merge to `main`; confirm Pages deploy; tag not required
  (desktop version unchanged).

### Estimates (focused effort)

| Phase | Estimate | Risk |
|---|---|---|
| 0 Approve plan | 15 min | low |
| 1 Shared core refactor | 3–4 h | med — touches desktop store; covered by tests |
| 2 Storage + browser desk | 4–5 h | med — IndexedDB semantics |
| 3 Web entry + UI | 2–3 h | low |
| 4 Web build + CI tests | 2–3 h | low–med — Playwright in CI |
| 5 Pages deploy | 1–2 h | low |
| 6 Docs + polish | 1–2 h | low |
| **Total** | **~1.5–2 days** | |

---

## 6. Testing strategy

| Layer | What it covers | Tool | When |
|---|---|---|---|
| Domain units | fee rounding, listing price, validation, flip (unchanged) | `node --test` | every `npm test` |
| Core units (new) | stock numbering, sale locking, settings lock, attachment sniff | `node --test` | every `npm test` |
| Web desk units (new) | same lifecycle assertions as `store.test.ts`, on memory adapter | `node --test` | every `npm test` |
| IDB adapter (new) | put/get/round-trip, auto-increment ids | `node --test` + `fake-indexeddb` | every `npm test` |
| Desktop smoke (existing) | Electron intake → photo → backup → sale → restart | Playwright Electron | `npm run test:desktop`, CI |
| Web smoke (new) | built bundle: intake → reload persistence → sale, CSP clean | Playwright Chromium | `npm run test:web`, CI `web` job |
| Manual Pages check | deployed URL, real browser | checklist in PR | per deploy |

Rules: every phase adds tests before/with the code it covers; no phase merges with a red
test or without its acceptance criteria; a failing browser smoke fails CI.

---

## 7. Git and iteration workflow

- Work stays on `features`; each phase is one or more commits with clear messages
  (`feat(web): …`, `refactor(desk): …`, `ci(pages): …`).
- Phase 1 (touches desktop store) and Phase 5 (deployment) get their own PRs to `main`;
  other phases can ride in one combined PR if preferred. CI must be green before merge.
- Pages deploy happens only on merge to `main`; `features` stays preview-free (Pages free
  tier has a single live site). Use the `web` CI job's artifacts/logs to inspect builds before merge.
- Desktop release tags (`v*`) and `release.yml` are untouched by this work; the demo is
  web-only and does not bump `package.json` version unless a release is intended.

---

## 8. Decisions log

Resolved before Phase 1:

| # | Question | Decision |
|---|---|---|
| Q1 | Demo label/branding | Keep the "Coin Dealer Desk" name; show a visible demo banner (data stays in this browser, not the product). |
| Q2 | New devDependency | `fake-indexeddb` approved as the only new devDependency. |
| Q3 | Sample data | Approved: "Load sample data" button seeding two near-realistic coins (one Roman, one Greek), fixture-shaped. |
| Q4 | `Snapshot.platform` field | Approved: additive field, `"desktop"` / `"web"`. |
| Q5 | "Reset demo data" button scope | In scope for Phase 3 (clears IndexedDB desk + blobs and reloads), not deferred. |
| Q6 | GitHub Pages configuration | **Open** — to be discussed in the next decisions round, before Phase 5. |

Still open:

- Q6 — GitHub Pages setup: Pages source setting (GitHub Actions vs branch), repo visibility
  implications, deploy trigger/path filter, environment/deploy approval protection, custom
  domain. See discussion notes when decided.

---

## 9. Risks and mitigations

| Risk | Likelihood | Mitigation |
|---|---|---|
| Web rules drift from desktop `Store` | med | D2 shared `core.ts`; parity tests on both stores; desktop smoke unchanged |
| Phase 1 refactor breaks desktop behavior | low–med | pure refactor; existing `store.test.ts` + Electron smoke gate it; keep SQL/schema untouched |
| IndexedDB unavailable / quota (private mode, 20 MB photos) | low | memory fallback + warning banner; keep 20 MB limit; document quota |
| CSP breaks under blob/data URLs | low | keep data-URL strategy (already allowed by `img-src data:`); smoke asserts no CSP violations |
| Pages subpath asset breakage | low | relative URLs already used; verify deployed URL in Phase 5 checklist |
| Playwright Chromium setup flakiness in CI | low | official `npx playwright install --with-deps chromium`; cache optional |
| Demo mistaken for the product | low | demo banner + README limitations; `platform` label tweaks |
| Scope creep (import/restore, multi-tab sync, autosave) | med | §2 non-goals; defer to a later iteration; single-tab documented |
| Desktop release pipeline accidentally triggered | low | web work doesn't touch `release.yml` or `v*` tags |

---

## 10. Post-demo follow-ups (not this iteration)

- Import a data copy back into the demo (restore round-trip).
- Multi-tab safety (BroadcastChannel or storage-event refresh).
- `codesign`/Azure signing for the desktop installer (separate track).
- Optional: a "try the pricing calculator only" static page for the README homepage.
