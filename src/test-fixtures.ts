import { CoinInput } from "./types";

export function sample(): CoinInput {
  return {
    name: "Crispus", title: "Caesar", series: "roman", dateStruck: "317 AD", mint: "Heraclea", mintmark: "MHT",
    obverse: "DN FL IVL CRISPUS NOB CAES", reverse: "Camp gate", diameter: "20", weight: "2.5", dieAxis: "6H",
    denomination: "AE3 Nummus", catalogRef: "RIC VII HER 23", confidence: "Medium", notes: "Private note", source: "Auction",
    auctionLot: "123", acquiredDate: "2026-12-01", receivedDate: "2026-12-10", status: "Received",
    purchasePrice: 10000, buyerPremium: 2000, shipping: 500, tax: 300, desiredNet: 18000,
    platform: "Marketplace", feeBps: 1250, fixedFee: 30
  };
}
