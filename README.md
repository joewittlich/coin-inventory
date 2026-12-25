# Coin Dealer Desk

A local-first Electron desktop app for an individual coin dealer, currently built
for Windows. Linux support is planned for a later release; macOS is not supported.
No account, server, subscription, AI API key, or internet connection is needed to use it.
The existing accession workbook and companion enrichment workflow are untouched.

## Install on Windows

If no published release appears on the
[Releases page](https://github.com/joewittlich/coin-inventory/releases), an
installer is not publicly available yet. You can try the
[browser demo](https://joewittlich.github.io/coin-inventory/) in the meantime;
its data is separate from the desktop app.

1. On a Windows computer, open the
   [Releases page](https://github.com/joewittlich/coin-inventory/releases) and
   select the latest published release.
2. Under **Assets**, download the Windows installer ending in `.exe`. Do not
   download the source-code files.
3. Open your Downloads folder, double-click the installer, and follow any
   on-screen instructions.
4. Open **Coin Dealer Desk** from the Windows Start menu. No Node.js, terminal,
   account, or internet connection is needed to run the installed app.
5. Set up your currency and default selling platform under **Platform & settings**,
   then add your first coin. Use **Back up** regularly, preferably to another drive.

The installer is not currently code-signed, so Windows may display a security
warning. Download it only from the official Releases page; if you are unsure
about a warning or file, do not run it and contact the maintainer.

Before installing an update, create a backup and close the app. Then download and
run the newer installer from the Releases page. See
[Local storage, backup and recovery](#local-storage-backup-and-recovery) for
backup and restore instructions.

## Live demo (webdemo)

A browser-only demo of the dealer workflow runs on GitHub Pages:
https://joewittlich.github.io/coin-inventory/

The demo is a static build of the same shared UI and business rules, with data kept
in the visitor's browser (IndexedDB). It is not the desktop product and not the basis
for a hosted web app. Demo limitations: data is stored in one browser and is lost if
site data is cleared; there is no verified backup ("Download data copy" gives JSON
only, without attachment bytes); photos and invoices stay in the browser; use one
tab at a time.

**Load sample data** adds 32 fictional inventory records, including purchased,
received, listed and sold examples, without changing your platform settings.
The 30 newer Roman examples include a public auction comparison in each coin's
private notes; purchase and sale transactions are fictional. Comparisons are
from [Heritage Showcase 61667, November 8, 2026](https://www.coinarchives.com/a/results.php?search=Heritage+61667&s=0&upcoming=0&results=100);
condition and realized prices vary. Sample prices are in USD, so the demo must
be set to USD before loading them. Loading again adds another set of records.

## Dealer workflow

Use **Dark mode** in the sidebar to switch the interface between light and dark.
The choice is saved locally on this computer or in this browser; it is not part
of an inventory backup. Ticket previews and printing stay on a white background.

1. Configure a currency, default platform, percentage fee and fixed fee in
   **Platform & settings**. Only currencies with two decimal places are supported.
   Currency becomes locked once stock exists; no currency conversion is performed.
2. **Add coin** when buying at auction. Enter attribution, source, lot / invoice
   reference, purchase date, hammer price, buyer premium, shipping and tax.
   All purchase amounts must be in the configured currency. Allocate shared invoice
   costs to individual coins yourself; do not count a cost twice.
3. Review and confirm the draft. One physical coin gets one permanent `CD-0001`-style
   stock number. Numbers are allocated atomically on confirmed save, not while filling
   in a draft. Cancelling an unsaved draft does not reserve a number.
4. On delivery, edit the record, enter the receipt date and change status to
   **Received**. Attach an invoice if available; invoices and photos are optional.
   Files are copied into the app's own storage. Originals can then move without
   breaking the record. JPEG, PNG and WebP are supported; invoices / other attachments
   may also be PDF. Each attachment must be nonempty and at most 20 MB.
5. Enter **desired net proceeds**, meaning the amount to receive *after platform fees*,
   not profit. The app calculates the lowest listing price, in cents, that meets that
   target, and shows all-in cost and target profit. Change status to **Listed** when
   listing the coin. The app does not publish listings.
6. **Record sale** after receiving the coin. Enter the actual gross amount collected,
   sale date, actual platform and fees, and any other sale costs. Customer name,
   contact / address and sale notes are optional. Review and confirm; the app marks
   the coin **Sold**, saves actual net proceeds and shows realized profit.
7. Create a backup after each working session, preferably on another drive.

The commission percentage applies to the item price; the separate processing
percentage applies to the item price plus the entered buyer-paid shipping and
tax. These buyer-paid amounts are used only as a fee basis, not seller revenue.
Each percentage fee is rounded half-up to the nearest cent, then the fixed fee
is added. The listing calculation uses the same rounding rule.

The optional **Whatnot - U.S. coins, standard tier** preset sets 4% commission,
2.9% processing and $0.30 per transaction. Apply it in settings for new coins,
or separately to an individual coin or sale; the values remain editable.
Enter estimated buyer-paid shipping and tax for a listing, and actual amounts
for a sale. Whatnot's rates vary by seller tier and applicable category, and
promotions or fees can change; consult its [fee schedule](https://help.whatnot.com/hc/en-us/articles/4847069165965-Whatnot-seller-fees)
and [eligible coin categories](https://help.whatnot.com/hc/en-us/articles/14477076380941-Reduced-commission-on-Coins-Money).
This is an estimate, not a Whatnot integration or a guarantee of settlement
accuracy. Actual rounding, taxes on fees, promotions, and bundled orders can
differ. The app records one coin per sale and does not allocate per-transaction
fees across bundles; adjust amounts manually for such orders.
Other sale costs reduce realized net and profit; they are not included in the
pre-sale net target. Actual sale proceeds may be negative if fees exceed the price.
This is inventory bookkeeping, not tax or accounting advice.

## Profile and flip tickets

Open **Profile & ticket** to configure your inventory fields and the public flip.
There is one profile per installation (or per browser in the demo).

- Rename built-in fields and reorder them within their sections. Optional fields
  can be hidden; fields needed by the inventory and sales workflow remain visible.
- Add custom text, long-text, date, number, or dropdown fields. Dropdown options
  are entered one per line. Numbers use a decimal point when needed.
- Hiding a field does not delete its existing values. A saved custom field cannot
  be deleted or have its type changed; hide it instead. If a dropdown option is
  removed, previously saved values remain available on existing coins.
- Custom fields are private by default. Mark one **Public** before it can be
  inserted in a public flip. Check your labels, field values, and fixed ticket
  text for sensitive information before printing.

The original ticket format is the default. To create your own, clear **Use the
original standard / Roman Republic format**, enter the desired lines, and use
the public-field picker and **Insert field** button. Empty values appear as `?`;
line breaks within a field are converted to spaces. A new coin's stock number
appears as `?` until the coin is saved. The preview uses the newest
coin when one exists. A changed template applies to previews and prints for all
coins, including sold coins, without changing their saved records.

Optionally enable **Use a visual ticket layout** to design front and back faces.
Add the current ticket text, custom text with public fields, or reusable imported
PNG, JPEG or WebP graphics. Drag items and their corner handles, or use the
position and size controls. Items can be reordered, and text has adjustable font
size. Graphics are copied into the profile, not linked to the original files
(2 MB each, 4 MB total). Review fixed text and images for private information.

The suggested 1.75-inch square and safe inset are starting points, not a guarantee
of fit: measure your own flip. Choose front-only, duplex (enable two-sided
printing in the printer dialog), or foldable output. Select Letter or A4 paper,
print at actual size, and test the printer's duplex flip edge and alignment.
Print and measure a sample before cutting; printer margins and plastic pockets
vary. The original text-only print behavior remains available when the visual
layout is disabled.

Profiles, custom values and embedded ticket graphics are included in desktop
backups and private exports.
Existing databases and demo data are upgraded automatically with the original
profile and ticket as defaults. Back up your desktop data before upgrading:
older versions of the app cannot open an upgraded database.

## Coin-cabinet rules carried forward

- Persistent stock numbers, no deletion or number reuse, reattribution in place.
- Rank / type is required; uncertain attribution can use a type label and low confidence.
- Issue date, series, obverse / reverse, module, clock-format die axis and primary
  catalog reference remain separate fields. Secondary references belong in notes.
- Review before saving; a save is not certification of an identification.
- The default public flip omits prices, source, private notes and customer data.
  Custom tickets offer public fields only, though custom text must still be
  reviewed. Default standard flips have eight lines; Roman moneyer issues have
  the nine-line Republic format.
  For anonymous folles, manually supply the issuing authority and the denomination
  `AE Follis, Anonymous Class X`. The dealer must review all attribution and flip text.
- Optional dealer photos are explicitly stored locally, unlike transient photos
  used by the original AI accession desk.

The dealer database is the authority for this app, rather than the cabinet's live
Excel Control sheet. The distinct `CD-` prefix prevents confusion with cabinet IDs.

## Local storage, backup and recovery

The exact data directory appears in **Platform & settings**. Normally it is beneath
Electron's per-user application-data directory, in a `data` subfolder, containing:

```text
dealer.sqlite
attachments/
```

**Back up** creates a uniquely named directory containing the database,
attachments, and a `backup.json` version marker. The database is integrity-checked
and every recorded attachment is byte-verified against its backup before success.
A missing attachment makes the backup fail explicitly.

To recover:

1. Fully quit the app.
2. Copy the existing data directory somewhere safe.
3. Replace `dealer.sqlite` and `attachments` in the displayed data directory with
   those from one complete verified backup. Do not mix backups.
4. Reopen the app and check inventory and attachments.

**Private export** writes versioned JSON with all coin and sale records, settings,
profile and attachment metadata. It includes prices and customer information, excludes
attachment bytes, and is **not** a backup or the public `cc-catalog` handoff format.

There is no app-level encryption or password protection. Protect the OS account,
use disk encryption, and protect backups and private exports. The renderer has no
Node access or network access; filesystem operations run through a restricted
preload bridge. Opening a stored attachment uses the OS's associated viewer.

## Version-one boundaries and future AI

Completed sales are immutable in this version. There is no delete, refund /
return, sale correction, multi-user sync, automatic invoice allocation, workbook
import, public catalog export, or marketplace integration. Unsaved edits are not
automatically persisted; navigation / closing asks before discarding coin changes,
and recording a sale requires that those changes are saved first.

AI is deliberately absent. A future optional assistant could draft invoice fields
or coin descriptions from specifically selected material, with explicit consent
before any external upload and review before applying suggestions. It must never
allocate stock numbers, overwrite authoritative attribution, expose customer /
purchase records by default, or silently save model output. Provider choice
(including a low-cost DeepSeek offering) should be verified against current model
availability, pricing, privacy and image support when that phase begins.

## Developer setup and build

To run from source, install Node.js 24 or newer and npm. Open a terminal in the
repository directory and run:

```powershell
npm install
npm start
```

`npm start` compiles the TypeScript and UI files, then launches Electron using
development output in `dist`. The app stores its local database and attachments
in Electron's per-user application-data directory.

If npm reports blocked dependency install scripts, review and approve the Electron,
esbuild and electron-winstaller scripts using your npm version's install-script controls.
For npm 12, after reviewing those packages:

```powershell
npm install-scripts approve electron esbuild electron-winstaller
npm rebuild electron esbuild electron-winstaller
```

Build and test commands:

```powershell
npm test
npm run test:desktop
npm run test:webdemo
npm run package
npm run dist
```

`npm run build:webdemo` builds the browser demo into `dist-webdemo/`; `npm run test:webdemo`
runs its headless browser smoke test. Merges to `main` that touch the webdemo build deploy it
to GitHub Pages via `.github/workflows/pages.yml` (one-time repo setting: Settings -> Pages ->
Source: GitHub Actions).

`package` produces an unpacked application in `release`. `dist` builds the Windows
NSIS installer. Linux AppImage packaging is planned for a later release; macOS is
not supported. Validate each build on the platform it targets. Distribution to other
people should use code signing (not configured here); unsigned apps may trigger
operating-system warnings. The manifest overrides vulnerable transitive build-tool
versions of minimatch, semver and tar with patched releases. Revalidate packaging when
updating the toolchain.

Tests exercise pricing boundaries, validation, permanent IDs, lifecycle and sale
locking, attachment validation, verified backup recovery, and an actual Electron
intake-to-sale flow with restart persistence. One behavioural contract suite
(`src/shared/desk-contract.ts`) runs against both the desktop SQLite store and the
browser webdemo store, and a zone boundary test enforces the shared/desktop/webdemo
import rules. The desktop smoke test uses temporary
data and does not touch the real workbook or app inventory.
