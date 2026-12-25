import { CoinInput, SaleInput, StockStatus } from "../shared/types";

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

// Each example is a fictional inventory item, not the auction specimen itself.
// The lot and realized price refer to a public comparison of the same type.
const comparisons: [number, string, string, string, string, string, string, number][] = [
  [23001, "Octavian", "30-29 BC", "Italy (uncertain)", "Triumphal arch and quadriga", "AR Denarius", "RIC I 267", 550],
  [23002, "Augustus", "c. 19 BC", "Spain (uncertain)", "Civic wreath", "AR Denarius", "RIC I 77a", 550],
  [23003, "Augustus", "19-18 BC", "Spain (uncertain)", "Civic wreath", "AR Denarius", "RIC I 40a", 750],
  [23004, "Augustus", "c. 18 BC", "Spain (uncertain)", "Temple of Mars Ultor", "AR Denarius", "RIC I 120a", 510],
  [23005, "Augustus", "2 BC-AD 4", "Lugdunum", "Gaius and Lucius standing with shields", "AR Denarius", "RIC I 207", 2400],
  [23009, "Divus Augustus", "AD 34-37", "Rome", "Eagle on globe", "AE As", "RIC I (Tiberius) 82", 460],
  [23010, "Marcus Agrippa", "AD 37-41", "Rome", "Neptune with dolphin and trident", "AE As", "RIC I (Gaius) 58", 250],
  [23011, "Tiberius", "AD 18-35", "Lugdunum", "Livia as Pax seated", "AR Denarius", "RIC I 30", 1300],
  [23014, "Tiberius", "AD 15-18", "Lugdunum", "Livia as Pax seated", "AR Denarius", "RIC I 26", 800],
  [23018, "Caligula", "AD 37", "Lugdunum", "Radiate head of Divus Augustus", "AR Denarius", "RIC I 2", 5750],
  [23019, "Claudius", "AD 41-42", "Rome", "Pax-Nemesis advancing", "AR Denarius", "RIC I 10", 2800],
  [23020, "Claudius", "AD 42-43", "Western mint (uncertain)", "Spes advancing with flower", "AE Sestertius", "RIC I 99", 440],
  [23021, "Claudius", "AD 41-42", "Western mint", "Minerva advancing with spear and shield", "AE As", "RIC I 100", 370],
  [23022, "Nero", "AD 67-68", "Rome", "Jupiter seated", "AR Denarius", "RIC I 69", 700],
  [23023, "Nero", "AD 54-68", "Rome", "Emperor and soldier on horseback", "AE Sestertius", "RIC I 580", 525],
  [23024, "Nero", "AD 54-68", "Rome", "Temple of Janus", "AE Sestertius", "RIC I 270", 650],
  [23025, "Nero", "c. AD 65", "Rome", "Roma seated on arms", "AE Dupondius", "RIC I 296", 725],
  [23026, "Nero", "c. AD 65", "Rome", "Temple of Janus", "AE As", "RIC I 306", 550],
  [23027, "Galba", "AD 68-69", "Rome", "Hispania advancing", "AR Denarius", "RIC I 193", 950],
  [23028, "Galba", "AD 68-69", "Lugdunum", "Victory on globe", "AR Quinarius", "RIC I 132 var.", 185],
  [23029, "Otho", "AD 69", "Rome", "Ceres standing", "AR Denarius", "RIC I 2", 550],
  [23031, "Vitellius", "AD 69", "Rome", "Vesta seated", "AR Denarius", "RIC I 107", 220],
  [23032, "Vespasian", "AD 72-73", "Rome", "Priestly implements", "AR Denarius", "RIC II.1 356", 500],
  [23033, "Vespasian", "c. AD 70", "Rome", "Confronted heads of Titus and Domitian", "AR Denarius", "RIC II.1 16", 440],
  [23034, "Vespasian", "AD 71", "Rome", "Pax seated", "AR Denarius", "RIC II.1 41", 260],
  [23035, "Vespasian", "AD 69-70", "Rome", "Judaea seated by trophy", "AR Denarius", "RIC II 2", 240],
  [23036, "Vespasian", "AD 69-70", "Rome", "Judaea seated by trophy", "AR Denarius", "RIC II 2", 750],
  [23037, "Titus", "AD 80", "Rome", "Elephant advancing", "AR Denarius", "RIC II.1 115", 1000],
  [23038, "Titus", "AD 79", "Rome", "Figure on rostral column", "AR Denarius", "RIC II.1 28", 380],
  [23039, "Domitian", "AD 90-91", "Rome", "Minerva with spear and shield", "AR Denarius", "RIC II.1 721", 700]
];

export const SAMPLE_SALES = new Map<number, SaleInput>();
const comparisonUrl = "https://www.coinarchives.com/a/results.php?search=Heritage+61667&s=0&upcoming=0&results=100";
const statuses: StockStatus[] = ["Purchased", "Received", "Listed", "Received"];
comparisons.forEach(([lot, name, dateStruck, mint, reverse, denomination, catalogRef, dollars], index) => {
  const sold = index % 4 === 3;
  const grossPrice = dollars * 100;
  SAMPLE_COINS.push({
    name, title: name === "Marcus Agrippa" ? "Imperial issue" : "Emperor", series: "roman", dateStruck, mint, mintmark: "",
    obverse: `Portrait of ${name}`, reverse, diameter: "", weight: "", dieAxis: "", denomination, catalogRef,
    confidence: "Medium",
    notes: `Fictional inventory example. Comparison: Heritage Showcase 61667, lot ${lot}, 8 Nov 2026, reported price realized $${dollars} USD. ${comparisonUrl} Condition and actual value can differ.`,
    source: "Fictional dealer purchase", auctionLot: `Demo ${index + 1}`, acquiredDate: "2026-11-10",
    receivedDate: index % 4 === 0 ? "" : "2026-11-15", status: statuses[index % 4]!,
    purchasePrice: Math.round(grossPrice * 0.6), buyerPremium: Math.round(grossPrice * 0.12),
    shipping: 1000, tax: 0, desiredNet: Math.round(grossPrice * 0.9),
    platform: "Whatnot", feeBps: 400, processingBps: 290, fixedFee: 30, buyerShipping: 499, buyerTax: 0
  });
  if (sold) SAMPLE_SALES.set(SAMPLE_COINS.length - 1, {
    soldDate: "2026-11-25", grossPrice, platform: "Whatnot", feeBps: 400, processingBps: 290,
    fixedFee: 30, buyerShipping: 499, buyerTax: Math.round(grossPrice * 0.06), otherCosts: 500,
    customerName: "", customerContact: "", notes: "Fictional demo sale; not the comparison auction."
  });
});
