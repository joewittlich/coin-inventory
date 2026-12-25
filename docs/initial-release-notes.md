## Coin Dealer Desk 0.1.0

The first release of Coin Dealer Desk is a local-first Windows app for tracking
individual coins from purchase through sale. It works without an account,
subscription, server, or internet connection.

### What you can do

- Record purchases, attribution, grade, provenance, storage location, costs,
  and invoices or photos. Track shipment and receipt separately from stock on hand.
- Calculate a suggested sale price from a desired return on cost, estimated fees,
  selling expenses, and shipping income. Record an asking price and selling venue.
- Record sales, actual fees and customer details; correct a sale with a reason or
  record a full customer return while keeping the sale history.
- Customize inventory fields and print flip tickets with text and imported
  graphics, including duplex and foldable layouts.
- Search inventory and customer details, switch between light and dark mode,
  and create verified local backups.

### Getting started

Download the Windows installer (`.exe`) from this release's assets. Open it and
follow the installation prompts, then launch Coin Dealer Desk from the Start
menu. See the [installation and dealer workflow instructions](https://github.com/joewittlich/coin-inventory/blob/main/README.md#install-on-windows)
for setup and backup guidance.

The installer is not code-signed, so Windows may display a security warning.
Download it only from the official release page. Back up your data regularly,
preferably to another drive. If upgrading an existing development installation,
back it up before opening it with this version; older versions cannot open the
upgraded database.

### Current limitations

- Windows only; Linux support is planned and macOS is not supported.
- Purchase costs shared across an invoice must be allocated manually.
- Partial returns, supplier returns, consignments, multi-venue listings, and
  marketplace integrations are not supported.
- The app does not encrypt data or protect it with a password. Protect your
  computer account, disk, backups, and private exports.
