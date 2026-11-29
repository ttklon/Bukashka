/** Общие типы контракта API. Импортируются и сервером, и клиентом. */

export type Rarity =
  | 'Consumer Grade'
  | 'Industrial Grade'
  | 'Mil-Spec Grade'
  | 'Restricted'
  | 'Classified'
  | 'Covert'
  | 'Extraordinary'
  | 'Contraband';

export type Wear =
  | 'Factory New'
  | 'Minimal Wear'
  | 'Field-Tested'
  | 'Well-Worn'
  | 'Battle-Scarred';

export interface Skin {
  id: string;
  name: string;
  image: string;
  rarity: Rarity;
  category: string;
}

export interface Item {
  id: string;
  name: string;
  image: string;
  rarity: Rarity;
  wear: Wear;
  float: number;
  price: number;
  category: string;
}

export interface CaseItem {
  skin: Skin;
  price: number;
  chance: number;
  tier: Rarity;
}

export interface CaseSummary {
  id: string;
  name: string;
  image: string;
  price: number;
  items: number;
  released: string;
  accent: string;
  topItem: { name: string; image: string; price: number };
}

export interface CaseDetails extends CaseSummary {
  contents: CaseItem[];
  odds: { tier: Rarity; chance: number; color: string }[];
  ev: number;
  houseEdge: number;
}

export interface InventoryItem {
  uid: string;
  item: Item;
  caseId: string;
  caseName: string;
  obtainedAt: string;
}

export interface User {
  id: string;
  name: string;
  avatar: string;
  steamId: string | null;
  balance: number;
  inventory: InventoryItem[];
  stats: { opened: number; spent: number; won: number; best: number };
  clientSeed: string;
  serverSeedHash: string;
  nonce: number;
}

export interface DropEvent {
  id: string;
  userName: string;
  avatar: string;
  item: Item;
  caseName: string;
  at: string;
  demo: boolean;
}

export interface OpenResult {
  item: InventoryItem;
  reel: Item[];
  winIndex: number;
  balance: number;
  nonce: number;
  clientSeed: string;
  serverSeedHash: string;
  roll: string;
}

export interface ApiError {
  error: string;
  code: string;
}
