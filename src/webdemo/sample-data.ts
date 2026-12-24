import { CoinInput } from "../shared/types";

// Sample coins for the webdemo "Load sample data" button. Realistic shapes,
// clearly optional demo content.

export const SAMPLE_COINS: CoinInput[] = [
  {
    name: "Crispus", title: "Caesar", series: "roman", dateStruck: "317 AD", mint: "Heraclea", mintmark: "MHT",
    obverse: "DN FL IVL CRISPUS NOB CAES", reverse: "Camp gate, three turrets",
    diameter: "20", weight: "2.5", dieAxis: "6H", denomination: "AE3 Nummus", catalogRef: "RIC VII HER 23",
    confidence: "Medium", notes: "Sample data — private note, never shown on the public flip.",
    source: "Sample auction", auctionLot: "Lot 42", acquiredDate: "2026-11-02", receivedDate: "2026-11-12", status: "Received",
    purchasePrice: 8500, buyerPremium: 1700, shipping: 450, tax: 0, desiredNet: 16000,
    platform: "Marketplace", feeBps: 1250, fixedFee: 30
  },
  {
    name: "Athens", title: "Tetradrachm (type)", series: "greek", dateStruck: "c. 454-404 BC", mint: "Athens", mintmark: "",
    obverse: "Helmeted head of Athena right", reverse: "Owl standing right, olive sprig",
    diameter: "24", weight: "17.2", dieAxis: "?", denomination: "Tetradrachm", catalogRef: "HGC 4, 1597 (type)",
    confidence: "Low", notes: "Sample data — attribution unverified.",
    source: "Sample auction", auctionLot: "Lot 87", acquiredDate: "2026-11-20", receivedDate: "2026-11-28", status: "Listed",
    purchasePrice: 22000, buyerPremium: 4400, shipping: 600, tax: 0, desiredNet: 40000,
    platform: "Marketplace", feeBps: 1250, fixedFee: 30
  }
];
