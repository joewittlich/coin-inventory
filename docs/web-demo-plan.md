# Web Demo Development Plan

**Goal:** a fully working browser demo of Coin Dealer Desk that is deployed to GitHub Pages,
so anyone with the link can try the real dealer workflow (intake → receipt → pricing → sale →
flip preview) without installing anything.

**Status:** Phases 1–6 implemented on `features`; first deploy needs the one-time repo
setting **Settings → Pages → Source: GitHub Actions** after merging to `main`.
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
- [ ] The webdemo build has its own tests: unit tests for the browser desk logic and a headless browser smoke test, both green in CI.
- [ ] The GitHub Actions `pages` workflow builds and deploys automatically on push to `main`.
- [ ] README has a "Live demo" section with the link, and a short "Demo limitations" list.
- [ ] The Electron app is not modified in any user-visible way and its packaging/release flow is untouched.
- [ ] The repo is split into `shared` / `desktop` / `webdemo` zones with a machine-checked boundary test and one shared contract suite green against both adapters, so product and demo cannot drift.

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
| D1 | Reuse the shared zone (`src/shared/`: `domain.ts`, `types.ts`, `ui/renderer.ts`, `ui/index.html`, `ui/styles.css`) as the webdemo UI. | Renderer is pure DOM (`textContent` only, no `innerHTML`) and already talks to one interface: `window.desk: DeskAPI` (`src/shared/types.ts`, formerly `src/types.ts:78-88`). |
| D2 | Extract the business rules that live inside `Store` into `src/shared/desk-core.ts` so the web store cannot drift from the desktop store; run one parameterised contract suite against both adapters. | Stock numbering, sale locking, currency lock, attachment validation must behave identically in both targets. Existing tests (`src/desktop/store.test.ts`, Electron smoke) guard the refactor. |
| D3 | Web persistence = IndexedDB, one JSON document for the whole desk state (settings, coins, attachment metadata, attachment blobs kept in a separate IDB store). | `snapshot()` already returns the full dataset and the renderer is built around it; dealer-scale data is small; matches the existing design. |
| D4 | Platform differences are surfaced through a small `platform` field on `Snapshot` (`"desktop" | "webdemo"`), not by forking the renderer. | Lets the renderer relabel "Back up" → "Download data copy" and the data-path line without duplicating UI code. |
| D5 | Web attachments use a hidden `<input type="file">` created in the `addAttachment` call (still inside the click's user activation). Photos are returned to the renderer as data URLs, same as the desktop IPC returns today. | Zero renderer change; current CSP `img-src data:` keeps working. (Blob URLs are a fallback if large photos become a memory problem.) |
| D6 | `backup()` in the webdemo build downloads a JSON data copy (no attachment bytes, same content as private export) and the UI says so. | "Verified backup" byte-verification is desktop-only; the demo must not claim a guarantee it can't keep. |
| D7 | Web static build output goes to `dist-webdemo/` via esbuild (already a devDependency, already bundles `renderer.ts` in `scripts/copy-ui.cjs`); desktop output becomes `dist/shared/**` + `dist/desktop/**`. | Same toolchain, no new build system; each artifact contains its own zones only. |
| D8 | Deployment = GitHub Actions `pages.yml` (build → `actions/upload-pages-artifact` → `actions/deploy-pages`) with Pages source set to GitHub Actions; trigger per Q6.4 (see §8). | Least-privilege Pages deployment; repo is public so Pages is free; relative asset URLs in `index.html` already work under the `/coin-inventory/` subpath. |
| D9 | Tests: node:test for pure core + browser desk logic (in-memory storage adapter, and `fake-indexeddb` for the IDB adapter); Playwright Chromium against a local static server for the browser smoke. | Matches the project's existing test style (node:test, Playwright); no new test framework. |
| D10 | Three-zone repo layout (`src/shared`, `src/desktop`, `src/webdemo`) with machine-checked import boundaries, a single shared contract suite run against both adapters, and CI running both target jobs on every push/PR. | Makes product vs demo separation obvious to humans (folders, docs, commit scopes) and machines (boundary test, contract suite, separate builds/packaging); shared code changes reach both targets by construction. |

---

## 4. Target architecture and repository organization

The repo is split into three zones under `src/`. A file's zone decides who uses it and what it
is allowed to import.

```
src/
  shared/                 <- compiled into BOTH targets (product + demo)
    domain.ts             pure validation + money math (moved, unchanged)
    domain.test.ts
    types.ts              DeskAPI contract; Snapshot.platform added
    desk-core.ts          NEW: pure state transitions — single source of business rules
    desk-core.test.ts     NEW: direct unit tests for the rules
    desk-contract.ts      NEW: parameterised contract suite run against BOTH adapters
    test-fixtures.ts      shared fixtures
    boundaries.test.ts    NEW: machine check of the zone import rules
    ui/
      renderer.ts         shared DOM UI (moved; platform-aware labels only)
      index.html          (+ hidden demo banner / sample / reset controls)
      styles.css
  desktop/                <- PRODUCT ONLY (Electron)
    main.ts
    preload.ts
    store.ts              SQLite Store (moved; delegates rules to desk-core)
    store.test.ts         thin wrapper: runs desk-contract against Store
  webdemo/                <- DEMO ONLY (GitHub Pages; static, browser-local)
  (web/ is RESERVED for a future proper web app — see Naming below)
    entry.ts              NEW: web bootstrap, sets window.desk + demo banner
    browser-desk.ts       NEW: WebDesk implements DeskAPI over desk-core + storage
    storage.ts            NEW: DeskStorage interface + memory adapter (tests/fallback)
    idb-storage.ts        NEW: IndexedDB adapter
    browser-desk.test.ts  NEW: runs desk-contract against WebDesk
    idb-storage.test.ts   NEW: round-trip / id allocation (fake-indexeddb)
    sample-data.ts        NEW: seed coins for "Load sample data"
scripts/
  clean.cjs               NEW: removes dist/ and dist-webdemo/ before builds
  copy-ui.cjs             esbuild shared/ui/renderer.ts -> dist/desktop/renderer.js (+ html/css)
  build-webdemo.cjs           NEW: esbuild webdemo/entry.ts -> dist-webdemo/renderer.js (+ html/css)
  smoke.cjs/smoke-entry.cjs  desktop smoke (paths updated to dist/desktop)
  smoke-webdemo.cjs           NEW: Playwright Chromium smoke against dist-webdemo/
docs/
  web-demo-plan.md
.github/
  workflows/ci.yml        desktop job + webdemo job, both on every push/PR
  workflows/release.yml   desktop installer (existing; entry path updated)
  workflows/pages.yml     NEW: deploy dist-webdemo to GitHub Pages
  pull_request_template.md  NEW: zone checkbox + contract-test reminder
```

**Naming (Q7):** the demo zone is `webdemo`, not `web`. This demo is a static,
browser-local build (IndexedDB, no server, no auth, no verified backup) and is **not** the
foundation of a future proper web app. `src/web/` is reserved for that future target, which
would reuse `src/shared/` (desk-core, UI, DeskAPI types) with a new server-backed `DeskAPI`
adapter; naming the demo `web` would wrongly imply it is that product.

Build output mirrors the zones: desktop `dist/` contains `dist/shared/**` + `dist/desktop/**`
only (electron-builder `files` excludes `dist/webdemo/**` and test files; `package.json` `main` ->
`dist/desktop/main.js`); webdemo `dist-webdemo/` is a single esbuild bundle rooted at `src/webdemo/entry.ts`.

### Zone import rules (machine-enforced)

| Zone | May import | Must not import |
|---|---|---|
| `src/shared/**` | `src/shared/**`, standard Web/JS APIs (`Intl`, `TextEncoder`, `crypto.randomUUID`, `Uint8Array`) | `node:*`, `electron`, anything from `desktop/` or `webdemo/` |
| `src/desktop/**` | `src/desktop/**`, `src/shared/**`, `node:*`, `electron` | anything from `webdemo/` |
| `src/webdemo/**` | `src/webdemo/**`, `src/shared/**` | `node:*`, `electron`, anything from `desktop/` |

Enforcement is threefold: (1) `src/shared/boundaries.test.ts` scans imports per zone and fails
`npm test` on a violation; (2) the webdemo build uses esbuild `platform: "browser"`, so a Node builtin
imported by shared/webdemo code fails `npm run build:webdemo`; (3) desktop packaging only includes
`dist/shared` + `dist/desktop`. Attachment byte checks in `desk-core.ts` take a `Uint8Array`
(Node `Buffer` and browser `Uint8Array` are both accepted), keeping the core platform-neutral.

### Why this prevents product/demo drift

1. **One implementation of every rule.** `src/shared/desk-core.ts` holds stock numbering, sale
   locking, currency lock, lifecycle/date checks, fee snapshot and attachment sniffing. Both
   `Store` (product) and `WebDesk` (demo) call it — a bugfix or rule change lands in one place and
   reaches both targets by construction; there is nothing to port.
2. **A single contract suite run against both adapters.** `src/shared/desk-contract.ts` exports
   `runDeskContract(label, makeDesk)` containing the behavioral assertions currently in
   `store.test.ts` (IDs persisted, reattribution in place, fee snapshots, currency lock, sale
   lifecycle, duplicate-sale rejection, receipt-before-sale, date ordering). `desktop/store.test.ts`
   runs it against the SQLite `Store`; `webdemo/browser-desk.test.ts` runs the same suite against
   `WebDesk`. A behavior change is written once in the suite and must pass on both — if only one
   adapter was updated, the other run fails on the PR.
3. **CI builds and tests both targets on every push/PR** (desktop job + webdemo job, no path filter),
   so a shared change can never merge with one target red.
4. **Zone-scoped commits and PR checklist.** Commit scopes `shared` / `desktop` / `webdemo`
   (`feat(shared): …`, `fix(desktop): …`) name which zone a change touches; the PR template asks
   "Affects: shared (both) / desktop only / webdemo only" and "contract suite updated if behavior changed".
5. **Deliberate differences are explicit and stay in the adapters.** Product-only: verified backup
   byte-compare, OS viewer open, native file dialogs, single-instance lock, SQLite file.
   Demo-only: IndexedDB, file-input picker, blob download, sample data, reset, demo banner.
   Neither zone reaches into the other; a difference is a documented adapter capability (D5, D6).

### Where does a change go?

| Change | Zone | Reaches |
|---|---|---|
| Pricing / validation / lifecycle rules, flip text | `src/shared/desk-core.ts`, `domain.ts` | product + demo together (extend contract suite if behavior changes) |
| Shared UI, layout, labels | `src/shared/ui/` | product + demo together |
| `DeskAPI` shape / types | `src/shared/types.ts` | both adapters must compile and pass the contract suite |
| SQLite persistence, verified backup, native dialogs, OS viewer, single-instance lock | `src/desktop/` | product only (deliberate) |
| IndexedDB, demo banner, sample data, reset, download-as-copy | `src/webdemo/` | demo only (deliberate) |
| CI / release / Pages wiring | `.github/workflows/`, `scripts/` | no app behavior change |

**Release semantics:** `main` is the single source of truth. The demo deploys the latest `main`
on merge; the product ships tagged `v*` releases built from `main`. Shared code is never forked
per target — if the demo must behave differently, that is an adapter rule in `src/webdemo/` with a
test, not a copy.

**Rejected alternative:** npm workspaces monorepo (`apps/desktop`, `apps/webdemo`, `packages/shared`).
At this size plain zone directories + a boundary test deliver the same guarantees with no extra
tooling; the zone boundaries are chosen so the layout can be promoted to workspaces later if the
targets get separate tooling or release cadences.

---

## 5. Work plan (phases as small, reviewable PR-sized steps)

Each phase ends with: tests green, one commit series on `features`, manual check of the
phase's acceptance criteria. Phases 1–4 can each land as their own PR or as one PR with
separate commits — recommend separate PRs for Phase 1 (touches desktop) and Phase 5 (deploy).

### Phase 0 — Align on this plan (this document)
- Review and approve §1–§3; resolve open questions in §8.
- **Acceptance:** plan committed; open questions answered or explicitly deferred.

### Phase 1 — Restructure into zones + extract shared desk core (refactor, no behavior change)
- Move files into the zone layout above; update imports, tsconfig `rootDir`/`outDir` (dist paths
  become `dist/shared/**` + `dist/desktop/**`), `package.json` `main` -> `dist/desktop/main.js`,
  `scripts/copy-ui.cjs` output -> `dist/desktop/`, `scripts/smoke-entry.cjs` path, and
  electron-builder `files` exclusions (`dist/webdemo/**`, `dist/**/*.test.js`,
  `dist/shared/desk-contract.js`, `test-fixtures.js`).
- Extract the business rules from `Store` into `src/shared/desk-core.ts`; keep SQL schema and
  SQLite persistence exactly as-is; `Store` delegates every rule to core.
- Create `src/shared/desk-contract.ts` (parameterised suite) and make
  `src/desktop/store.test.ts` a thin wrapper that runs it against `Store`; add
  `src/shared/desk-core.test.ts` for direct rule tests.
- Add `Snapshot.platform` (`"desktop"` from `Store`); adjust `types.ts`.
- Add `src/shared/boundaries.test.ts` scanning zone imports.
- **Acceptance:** `npm test` green (domain + core + contract-on-Store + boundary);
  `npm run test:desktop` green; `npm run package` produces an asar containing only
  `dist/shared` + `dist/desktop` (no `dist/webdemo`, no tests); SQL schema/`user_version` unchanged;
  app behavior identical.

### Phase 2 — Web storage adapter + browser desk logic
- `src/webdemo/storage.ts`: `DeskStorage` interface — load/save a serialisable desk document
  (settings, coins, sales, attachment metadata) and put/get/delete attachment blobs; plus a memory
  adapter used by tests and as the fallback when IndexedDB is unavailable.
- `src/webdemo/idb-storage.ts`: IndexedDB implementation (`coin-dealer-desk` DB, object stores
  `desk` and `blobs`), single transaction per save; fall back to memory + visible warning if
  IndexedDB is unavailable (private mode).
- `src/webdemo/browser-desk.ts`: implement all `DeskAPI` methods (snapshot, saveCoin, sellCoin,
  saveSettings, addAttachment, openAttachment, photo, backup, exportInventory) over
  desk-core + storage. File picking via hidden `<input type="file">`; `openAttachment` opens
  a blob URL; `backup`/`exportInventory` download JSON via Blob + anchor.
- Tests: `src/webdemo/browser-desk.test.ts` runs the shared `desk-contract` against `WebDesk` on the
  memory adapter; `src/webdemo/idb-storage.test.ts` uses `fake-indexeddb` (approved new devDependency)
  for round-trip and auto-increment ids.
- **Acceptance:** `npm test` passes domain + core + contract-on-Store + contract-on-WebDesk + IDB + boundary;
  no Electron files touched beyond what Phase 1 already moved.

### Phase 3 — Web entry + UI adaptation
- `src/webdemo/entry.ts`: `window.desk = createWebDesk(...)`, populate the demo banner,
  wire "Load sample data" (seeds two sample coins via `src/webdemo/sample-data.ts`) and
  "Reset demo data" (clears IndexedDB desk + blobs and reloads to an empty desk),
  import `renderer.ts` last.
- `src/shared/ui/index.html`: add hidden demo banner with `Load sample data` and `Reset demo data`
  controls (hidden unless webdemo).
- `src/shared/ui/renderer.ts`: platform-aware labels only — data path → "Browser storage (IndexedDB)",
  "Back up" → "Download data copy" in webdemo, notification text matched; anything else stays shared.
- **Acceptance:** manual run of the webdemo build in a browser completes the full workflow,
  survives reload, loads sample data, and resets to an empty desk; desktop smoke still green.

### Phase 4 — Web build + tests in CI
- `scripts/build-webdemo.cjs`: esbuild `src/webdemo/entry.ts` (platform browser) -> `dist-webdemo/renderer.js`
  (bundles shared + webdemo zones), copy `src/shared/ui/index.html` and `styles.css`.
- `package.json`: `build:webdemo`, `test:webdemo`; `npm test` runs the explicit compiled
  test list — `dist/shared/{domain,desk-core,boundaries}.test.js`,
  `dist/desktop/store.test.js`, `dist/webdemo/{browser-desk,idb-storage}.test.js`.
- `scripts/smoke-webdemo.cjs`: serve `dist-webdemo/` on an ephemeral local port, Playwright Chromium:
  add coin → confirm → `CD-0001` appears → add photo → reload → data still there → record sale
  → sold badge; assert zero console errors and zero CSP violations.
- `ci.yml`: keep the desktop job (paths updated for `dist/desktop`), add a `webdemo` job on
  `ubuntu-latest` (build:webdemo, unit tests, `npx playwright install --with-deps chromium`, smoke-webdemo).
- **Acceptance:** CI green on `features`; `npm run build:webdemo` + `npm run test:webdemo` pass locally;
  no `node:*`/electron import reaches the webdemo bundle.

### Phase 5 — GitHub Pages deployment
- **Prerequisite:** Q6.1 resolved (Pages source = GitHub Actions); Q6.4 (deploy trigger/path filter)
  confirmed before enabling; Q6.5 = automatic deploy. Enabling Pages is a one-time repo-owner setting.
- `.github/workflows/pages.yml`: on the Q6.4-agreed trigger (recommended: push to `main` with path
  filter `src/**`, `scripts/**`, `package*.json`, `.github/workflows/pages.yml`, plus `workflow_dispatch`)
  → `npm ci`, `npm test`, `npm run build:webdemo`, upload-pages-artifact (`dist-webdemo`), deploy-pages;
  permissions `pages: write`, `id-token: write`, `contents: read`; environment `github-pages`;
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
| 1 Zone restructure + shared core | 5–6 h | med — moves files, touches desktop paths; covered by tests + package check |
| 2 Storage + browser desk | 4–5 h | med — IndexedDB semantics |
| 3 Web entry + UI | 2–3 h | low |
| 4 Web build + CI tests | 2–3 h | low–med — Playwright in CI |
| 5 Pages deploy | 1–2 h | low |
| 6 Docs + polish | 1–2 h | low |
| **Total** | **~2 days** | |

---

## 6. Testing strategy

| Layer | What it covers | Tool | When |
|---|---|---|---|
| Domain units | fee rounding, listing price, validation, flip (unchanged) | `node --test` | every `npm test` |
| Core units (new) | stock numbering, sale locking, settings lock, attachment sniff | `node --test` | every `npm test` |
| Contract suite (new) | behavioral parity: same `desk-contract` runs against SQLite `Store` and `WebDesk` | `node --test` | every `npm test` |
| Boundary check (new) | zone import rules (`shared`/`desktop`/`webdemo`) | `node --test` (`boundaries.test.ts`) | every `npm test` |
| IDB adapter (new) | put/get/round-trip, auto-increment ids | `node --test` + `fake-indexeddb` | every `npm test` |
| Desktop smoke (existing) | Electron intake → photo → backup → sale → restart | Playwright Electron | `npm run test:desktop`, CI |
| Webdemo smoke (new) | built bundle: intake → reload persistence → sale, CSP clean | Playwright Chromium | `npm run test:webdemo`, CI `webdemo` job |
| Manual Pages check | deployed URL, real browser | checklist in PR | per deploy |

Rules: every phase adds tests before/with the code it covers; no phase merges with a red
test or without its acceptance criteria; a failing browser smoke fails CI.

---

## 7. Git and iteration workflow

- Work stays on `features`; each phase is one or more commits with zone-scoped messages
  (`feat(shared): …`, `feat(desktop): …`, `feat(webdemo): …`, `ci(pages): …`).
- `.github/pull_request_template.md` carries the zone checkbox (shared / desktop only / webdemo only)
  and an "contract suite updated if behavior changed" item.
- Phase 1 (touches desktop store) and Phase 5 (deployment) get their own PRs to `main`;
  other phases can ride in one combined PR if preferred. CI must be green before merge.
- Pages deploy happens only on merge to `main`; `features` stays preview-free (Pages free
  tier has a single live site). Use the `webdemo` CI job's artifacts/logs to inspect builds before merge.
- Desktop release tags (`v*`) and `release.yml` are untouched by this work; the demo is
  webdemo-only and does not bump `package.json` version unless a release is intended.

---

## 8. Decisions log

Resolved:

| # | Question | Decision |
|---|---|---|
| Q1 | Demo label/branding | Keep the "Coin Dealer Desk" name; show a visible demo banner (data stays in this browser, not the product). |
| Q2 | New devDependency | `fake-indexeddb` approved as the only new devDependency. |
| Q3 | Sample data | Approved: "Load sample data" button seeding two near-realistic coins (one Roman, one Greek), fixture-shaped. |
| Q4 | `Snapshot.platform` field | Approved: additive field, `"desktop"` / `"webdemo"`. |
| Q5 | "Reset demo data" button scope | In scope for Phase 3 (clears IndexedDB desk + blobs and reloads), not deferred. |
| Q6 | GitHub Pages configuration | Resolved in parts — see Q6.1–Q6.6 below. |
| Q7 | Repository organization (product vs demo) | Confirmed: three-zone layout `src/shared`, `src/desktop`, `src/webdemo`. The GitHub demo zone is named `webdemo` because it is a static browser-local demo, not a web-refactor foundation; `src/web/` is reserved for a future proper web app (server-backed DeskAPI adapter reusing `src/shared/`). |

Q6 sub-decisions:

| # | Sub-decision | Decision |
|---|---|---|
| Q6.1 | Pages source | GitHub Actions (`pages.yml` builds and deploys `dist-webdemo/`) |
| Q6.2 | URL / custom domain | Default project URL `https://joewittlich.github.io/coin-inventory/`; no custom domain |
| Q6.3 | Repo visibility | Public for now; revisit if the repo is ever made private (fallbacks: mirror `dist-webdemo` to a public repo, or Cloudflare Pages/Netlify) |
| Q6.4 | Deploy trigger + path filter | Resolved (defaults): push to `main` with path filter (`src/**`, `scripts/**`, `package*.json`, `.github/workflows/pages.yml`) + `workflow_dispatch` |
| Q6.5 | Environment / deploy approval | Automatic deploy, no required reviewer |
| Q6.6 | Preview deployments | Single live demo environment; no PR previews |

Still open: none. Phase 5 needs the one-time repo setting **Settings → Pages → Source:
GitHub Actions** before the first deploy.

---

## 9. Risks and mitigations

| Risk | Likelihood | Mitigation |
|---|---|---|
| Web rules drift from desktop `Store` | low | one `src/shared/desk-core.ts`; shared `desk-contract` run against both adapters; boundary test; CI runs desktop + webdemo jobs on every push |
| Phase 1 zone move breaks desktop paths/packaging | med | mechanical commit-by-commit refactor; `npm test` + `npm run test:desktop` + `npm run package` asar check gate it |
| Phase 1 refactor breaks desktop behavior | low–med | pure refactor; existing contract tests + Electron smoke gate it; keep SQL/schema untouched |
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
- Promote the zone layout to npm workspaces (`apps/desktop`, `apps/webdemo`, `packages/shared`) if the
  targets gain separate tooling or release cadences.
