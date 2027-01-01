export const categories = [
  ["smartphone", "Smartphone"], ["gaming-informatica", "Gaming & Informatica"],
  ["audio-wearable", "Audio & Wearable"], ["beauty-cura-persona", "Beauty & Cura persona"],
  ["pet-cura-animale", "Pet & Cura animale"], ["casa-elettrodomestici", "Casa & Elettrodomestici"],
  ["smart-tv-home-cinema", "Smart TV & Home Cinema"],
] as const;

export const snapshotMs = 10_000;

function timestamp(value: unknown) {
  if (value instanceof Date) return value.getTime();
  return typeof value === "string" ? Date.parse(value) : NaN;
}

export type HomeOffer = {
  category: string; slot: number; top: number | null; asin: string; title: string;
  image: string | null; note: string | null; total: number; prior: number;
  record: "absolute" | "365" | "180" | "90"; lifetime: number; topLifetime: number;
};

export function projectHomeOffers(rows: readonly Record<string, unknown>[]): HomeOffer[] {
  return rows.flatMap((row): HomeOffer[] => {
    const { category_code: category, slot, top_rank: top, asin, title, image_url, image_note,
      total_cents: total, previous_min_cents: prior, record_class: record } = row;
    const server = timestamp(row.server_at);
    const lifetime = timestamp(row.visible_until) - server;
    const topLifetime = timestamp(row.top_visible_until) - server;
    if (typeof category !== "string" || !categories.some(([code]) => code === category) ||
      typeof slot !== "number" || !Number.isInteger(slot) || slot < 1 || slot > 5 ||
      typeof asin !== "string" || !/^[A-Z0-9]{10}$/.test(asin) ||
      typeof title !== "string" || !title.trim() ||
      typeof total !== "number" || !Number.isSafeInteger(total) || total <= 0 ||
      typeof prior !== "number" || !Number.isSafeInteger(prior) || prior <= total ||
      (record !== "absolute" && record !== "365" && record !== "180" && record !== "90") ||
      !Number.isFinite(lifetime) || lifetime <= 0) return [];
    return [{ category, slot, asin, title, total, prior, record, lifetime,
      image: typeof image_url === "string" &&
        /^https:\/\/(?:m\.media-amazon\.com|images-na\.ssl-images-amazon\.com)\/images\//.test(image_url)
        ? image_url : null,
      note: image_note ? "Immagine indicativa." : null,
      top: typeof top === "number" && Number.isInteger(top) && top >= 1 && top <= 5 && record !== "90" &&
        Number.isFinite(topLifetime) && topLifetime > 0 ? top : null,
      topLifetime: Number.isFinite(topLifetime) ? Math.min(topLifetime, lifetime) : 0 }];
  }).sort((a, b) => categories.findIndex(([code]) => code === a.category) -
    categories.findIndex(([code]) => code === b.category) || a.slot - b.slot);
}
