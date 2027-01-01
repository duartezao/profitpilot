/** Dados do mapa partilhados entre servidor e browser. */

export type MapCompany = {
  id: string;
  name: string;
  /** Nome ou alcunha de quem está por trás da empresa. */
  ownerName: string | null;
  hqCountry: string | null;
  hqRegion: string | null;
  hqSource: "address" | "legal_form" | null;
  lastSearchedAt: string | null;
  nextSyncAt: string | null;
};

export type MapStore = {
  id: string;
  host: string;
  /** Dono principal primeiro; vazio = sem dono conhecido. */
  companyIds: string[];
  brandName: string | null;
  niche: string | null;
  /** Campanhas que a loja faz (Natal, Fecho da loja…); null = ainda não se sabe. */
  campaigns: string[] | null;
  notes: string | null;
  advertisers: string[];
  country: string | null;
  status: "confirmed" | "probable" | "no_owner" | "unchecked";
  reason: string | null;
  foundOn: string | null;
  state: "open" | "locked" | "closed" | "unreachable" | null;
  activeAdCount: number;
  /** false = nunca se leram os anúncios desta loja (0 não quer dizer nada). */
  adsKnown: boolean;
  creativeCount: number;
  landingUrls: string[];
  lastCheckedAt: string | null;
};

export type MapData = { companies: MapCompany[]; stores: MapStore[] };
