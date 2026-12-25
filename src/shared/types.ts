export const SERIES = ["roman", "greek", "byzantine", "medieval", "judaean", "misc", "modern"] as const;
export type Series = typeof SERIES[number];
export type StockStatus = "Purchased" | "Shipped" | "Received" | "Listed" | "Sold";
export interface Settings {
  currency: string;
  platform: string;
  feeBps: number;
  fixedFee: number;
  processingBps?: number;
}
export interface CoinInput {
  name: string;
  title: string;
  series: Series;
  dateStruck: string;
  mint: string;
  mintmark: string;
  obverse: string;
  reverse: string;
  diameter: string;
  weight: string;
  dieAxis: string;
  denomination: string;
  catalogRef: string;
  grade?: string;
  provenance?: string;
  location?: string;
  confidence: "High" | "Medium" | "Low" | "?";
  notes: string;
  source: string;
  auctionLot: string;
  acquiredDate: string;
  receivedDate: string;
  shippedDate?: string;
  carrier?: string;
  trackingNumber?: string;
  status: StockStatus;
  purchasePrice?: number;
  buyerPremium?: number;
  shipping?: number;
  tax?: number;
  desiredNet: number;
  desiredProfitBps?: number;
  estimatedSaleCosts?: number;
  estimatedShippingIncome?: number;
  askingPrice?: number;
  listingVenue?: string;
  platform: string;
  feeBps: number;
  fixedFee: number;
  processingBps?: number;
  buyerShipping?: number;
  buyerTax?: number;
  customValues?: Record<string, string>;
}
export type CustomFieldType = "text" | "textarea" | "date" | "number" | "dropdown";
export interface BuiltinField {
  id: string;
  label: string;
  visible: boolean;
}
export interface CustomField {
  id: string;
  label: string;
  type: CustomFieldType;
  visible: boolean;
  public: boolean;
  options: string[];
}
export interface TicketGraphic {
  id: string;
  name: string;
  dataUrl: string;
}
export interface TicketItemBase {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
export type TicketItem =
  | (TicketItemBase & { type: "template"; fontSize: number })
  | (TicketItemBase & { type: "text"; text: string; fontSize: number })
  | (TicketItemBase & { type: "image"; graphicId: string; fit: "contain" | "cover" });
export interface TicketLayout {
  enabled: boolean;
  widthIn: number;
  heightIn: number;
  safeIn: number;
  mode: "single" | "duplex" | "foldable";
  paper: "letter" | "a4";
  backEnabled: boolean;
  graphics: TicketGraphic[];
  front: TicketItem[];
  back: TicketItem[];
}
export interface Profile {
  builtins: BuiltinField[];
  customFields: CustomField[];
  ticketTemplate: string | null;
  ticketLayout?: TicketLayout | null;
}
export interface SaleInput {
  soldDate: string;
  grossPrice: number;
  feeBps: number;
  fixedFee: number;
  otherCosts: number;
  processingBps?: number;
  buyerShipping?: number;
  buyerTax?: number;
  actualFee?: number;
  shippingIncome?: number;
  platform: string;
  customerName: string;
  customerContact: string;
  notes: string;
}
export interface Sale extends SaleInput {
  fee: number;
  net: number;
}
export interface ReturnInput {
  returnedDate: string;
  refund: number;
  feesRecovered: number;
  returnCosts: number;
  reason: string;
}
export type SaleEvent =
  | { kind: "correction"; recordedAt: string; reason: string; previous: Sale }
  | { kind: "return"; recordedAt: string; sale: Sale; details: ReturnInput };
export interface Coin extends CoinInput {
  id: number;
  stockNumber: string;
  createdAt: string;
  updatedAt: string;
  sale: Sale | null;
  saleHistory: SaleEvent[];
}
export type AttachmentKind = "obverse" | "reverse" | "invoice" | "other";
export const ATTACHMENT_KINDS: readonly AttachmentKind[] = ["obverse", "reverse", "invoice", "other"];
export interface Attachment {
  id: number;
  coinId: number;
  kind: AttachmentKind;
  originalName: string;
  storedName: string;
  mime: string;
}
export type Platform = "desktop" | "webdemo";
export interface Snapshot {
  settings: Settings;
  profile: Profile;
  coins: Coin[];
  attachments: Attachment[];
  dataPath: string;
  platform: Platform;
}
export interface CoinRecord {
  id: number;
  stockNumber: string;
  data: CoinInput;
  sale: Sale | null;
  saleHistory?: SaleEvent[];
  createdAt: string;
  updatedAt: string;
}
export interface DeskDocument {
  schemaVersion: 8;
  settings: Settings;
  profile: Profile;
  coins: CoinRecord[];
  attachments: Attachment[];
  nextCoinId: number;
  nextAttachmentId: number;
}
export type LegacyDeskDocument =
  | (Omit<DeskDocument, "schemaVersion" | "profile"> & { schemaVersion: 1 })
  | (Omit<DeskDocument, "schemaVersion"> & { schemaVersion: 2 | 3 | 4 | 5 | 6 | 7 });
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
export interface DeskAPI {
  snapshot(): Promise<Result<Snapshot>>;
  saveCoin(id: number | null, input: CoinInput): Promise<Result<Coin>>;
  sellCoin(id: number, input: SaleInput): Promise<Result<Coin>>;
  correctSale(id: number, input: SaleInput, reason: string): Promise<Result<Coin>>;
  returnSale(id: number, input: ReturnInput): Promise<Result<Coin>>;
  saveSettings(settings: Settings): Promise<Result<Settings>>;
  saveProfile(profile: Profile): Promise<Result<Profile>>;
  addAttachment(id: number, kind: AttachmentKind): Promise<Result<boolean>>;
  openAttachment(id: number): Promise<Result<void>>;
  photo(id: number): Promise<Result<string>>;
  backup(): Promise<Result<string | null>>;
  exportInventory(): Promise<Result<string | null>>;
}
