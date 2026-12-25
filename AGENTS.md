# Agent guide

## Project

Coin Dealer Desk is a local-first Electron app for individual coin dealers.
Windows is the supported desktop target. The GitHub Pages webdemo shares the UI
and business rules but stores separate, disposable data in IndexedDB; it is not
a hosted version of the desktop product. See `README.md` for the dealer workflow,
supported features, data recovery, and release process.

## Code map and boundaries

- `src/shared/`: platform-neutral types, validation, pricing, profile and ticket
  logic; `src/shared/ui/` contains the UI used by both products.
- `src/desktop/`: Electron main process and preload bridge, SQLite store, managed
  attachments, and verified backups.
- `src/webdemo/`: browser entry point, IndexedDB storage, demo backend and sample
  data.
- `src/shared/desk-contract.ts`: behavioral contract exercised by both stores.
  Add shared backend behavior tests here when applicable.
- `scripts/smoke.cjs`: Playwright Electron smoke test. It launches with a
  temporary data directory and exercises intake, backup, profile customization,
  sale correction, returns and restart persistence.

Keep shared production code free of Node and Electron dependencies; desktop and
webdemo code must not import each other. `src/shared/boundaries.test.ts` enforces
the import zones. Keep desktop filesystem access in the main process behind the
restricted preload bridge; do not enable Node integration or network access in
the renderer.

## Invariants

- Preserve permanent stock numbers, review before saving, the distinction between
  purchased/shipped and physically received stock, and sale locking. Corrections
  and full customer returns retain sale history.
- Money is represented in minor units and rates in basis points. Desired return
  is a percentage of acquisition cost; suggested prices account for fees and costs.
  Reuse shared calculation and validation logic instead of duplicating it.
- Keep purchase and customer data private. Public tickets must only expose allowed
  fields; private exports are not backups and do not contain attachment bytes.
- Preserve existing data when changing schemas or profiles. Update desktop and
  webdemo migrations and their tests as appropriate; verify backup and attachment
  behavior when touching persistence.
- Invoice-level cost allocation, partial or supplier returns, consignments and
  marketplace integrations are not currently supported. Do not assume otherwise.

## Build and verification

Use Node.js 24 or newer. Install dependencies with `npm install` when needed;
the README documents npm install-script approval if scripts are blocked.

```text
npm test                 # compile and run unit, contract and boundary tests
npm run test:desktop     # build and run the Electron smoke test
npm run test:webdemo     # build and run the Playwright browser smoke test
npm run dist             # build the Windows NSIS installer
```

Run relevant tests for the change. Run the above test commands sequentially:
the normal build removes both `dist` and `dist-webdemo`, and the webdemo build
also recreates `dist-webdemo`. The browser smoke test needs Playwright Chromium;
CI installs it with `npx playwright install --with-deps chromium`. Desktop smoke
tests require a working Electron/GUI environment. `npm start` uses the normal
per-user app data directory, unlike the isolated desktop smoke test.

CI runs the unit suite plus the desktop smoke test on Windows and the unit suite
plus the webdemo smoke test on Linux. Release Please uses Conventional Commits;
see the README before changing release configuration or producing a release.
