# Flip ticket layout: iteration design

## Scope

Add one optional visual ticket layout to the existing profile. The existing
text-only ticket, including its current printing behavior, remains unchanged
until the dealer enables the visual layout. Layout changes affect previews and
prints for all coins, including sold coins, but never mutate coin or sale data.

The editor has front and optional back faces. Dealers can add, move, resize and
reorder text and reusable imported graphics on either face. A text item can use
the current ticket template or its own fixed text and public field placeholders.
An image can use fit or fill. The preview shows the cut edge and a text-safe
inset; it does not imply that a specific plastic pocket has a standard interior.
Controls for position and dimensions supplement pointer dragging and resizing.

New layouts start with a 1.75-inch square face and a 0.125-inch safe inset as
adjustable suggestions, not guaranteed pocket dimensions. Physical sizes are
measured in inches; positions and sizes of elements are relative to the face.

## Printing

- Single: print the front face.
- Duplex: print the front and back on separate, centered pages; the dealer must
  enable two-sided printing and choose the correct flip edge in the printer
  dialog. Symmetric centering reduces, but cannot eliminate, registration error.
- Foldable: print both faces side by side with a fold guide.

Print on selected US Letter or A4 paper at actual size, with a cut outline.
Warn if an element overflows its box. Printer scaling, hardware margins and
registration vary, so the dealer must print and measure a test before use.
Physical printing and pocket fit cannot be certified by browser tests alone.

## Data, privacy and compatibility

The profile owns the layout and embedded reusable PNG, JPEG or WebP graphics.
Graphics are selected locally, validated and size-limited; they are not linked
to the original file or downloaded from a network. They are included in the
desktop database backup and private JSON export; the browser demo stores them
in its existing browser-local document. Coin photo attachments remain separate.

Only existing public ticket fields may be used in text items. Fixed text and
user-supplied graphics must still be reviewed before printing. Rendering uses
text and image elements, not user-supplied HTML or executable SVG.

Upgrade existing desktop and browser data to the new schema with visual layout
disabled. Older versions must reject the upgraded data rather than silently
discard it. Saving a profile must not delete coin data or change sold records.
Validate layout, placeholders and image references at the persistence boundary.

## Deferred

Multiple layouts or profiles, printing multiple different coins on one sheet,
freeform drawing, advanced typography and image editing, automatic printer
calibration, and platform-specific printer control are outside this iteration.

## Validation

Cover legacy migrations and printing, layout and image validation, profile
round-trips and backups on both storage backends, public-field restrictions,
editor interaction, sold-coin previews, and duplex/foldable print geometry.
Use browser-generated output for repeatable checks and report that a physical
printer and actual plastic flip still require manual verification.
