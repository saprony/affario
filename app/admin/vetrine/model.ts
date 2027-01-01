export type Section = "published" | "reserve" | "opportunity";
export type Category = {
  id: string; name: string; rev: string; published: number; publishedCount: number;
  reserve: number; opportunity: number; minimum: number;
};
export type Offer = {
  id: string; rev: string; identityId: string; asin: string; marketplace: string; family: string | null;
  identity: Record<string, string | null>; redirect: string; categoryId: string; category: string;
  section: Section | "unassigned"; slot: number | null; positionId: string | null; positionRev: string | null;
  top: number | null; status: string; price: number | null; prior: number | null; shipping: number | null;
  average: number | null; class: string | null; coverage: number; result: string; anomalies: string[];
  review: string; validUntil: string | null; commercialUntil: string | null;
  editorialRemaining: number | null; graceRemaining: number | null;
  topRemaining: number | null; reserveRechecked: boolean | null;
};
export type Dashboard = {
  categories: Category[]; offers: Offer[]; vacation: boolean; configRev: string; spent: number; budgetCeiling: number;
  refreshMinutes: number; reviewTimes: string[]; serverAt: string;
  notifications: { id: string; rev: string; type: string; severity: string; occurrences: number; acknowledged: boolean }[];
  exclusions: { id: string; rev: string; scope: string; reason: string; reference: string }[];
};
export type Feedback = { message?: string; ok?: boolean; confirm?: { token: string; key: string } };
