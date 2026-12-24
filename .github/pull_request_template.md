## What changed

<!-- One or two sentences. -->

## Affects

- [ ] `shared` — reaches both the desktop product and the webdemo
- [ ] `desktop` only
- [ ] `webdemo` only
- [ ] CI / docs / tooling only

## Checklist

- [ ] If behavior changed in `shared`, the desk contract suite (`src/shared/desk-contract.ts`) was updated and passes against both adapters
- [ ] `npm test` passes (shared, desktop Store, webdemo WebDesk, IndexedDB adapter, boundary check)
- [ ] `npm run test:desktop` passes (Electron smoke) — for `shared` or `desktop` changes
- [ ] `npm run test:webdemo` passes (browser smoke) — for `shared` or `webdemo` changes
