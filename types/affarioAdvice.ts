export type AffarioAdviceStatus = "AVAILABLE" | "INSUFFICIENT_DATA";

export type AffarioAvailableAdviceLabel =
  | "Ottimo momento"
  | "Buon prezzo"
  | "Prezzo nella media"
  | "Conviene aspettare";

export type AffarioUnavailableAdviceLabel =
  | "Storico ancora insufficiente"
  | "Prezzo attualmente non disponibile"
  | "Prezzo e storico insufficienti per l'analisi"
  | "Analisi temporaneamente non disponibile";

export type AffarioAdviceLabel =
  | AffarioAvailableAdviceLabel
  | AffarioUnavailableAdviceLabel;

export type AffarioAdviceTone =
  | "POSITIVE"
  | "NEUTRAL"
  | "NEGATIVE"
  | "MUTED";

export type AffarioAdviceRecommendation =
  | "BUY_NOW"
  | "BUY"
  | "NEUTRAL"
  | "WAIT"
  | "NONE";

export type AffarioPriceHighlight =
  | "LOWEST_12_MONTHS"
  | "LOWEST_SINCE_AVAILABLE"
  | null;

export type AffarioAdvice = {
  status: AffarioAdviceStatus;
  score: number | null;
  label: AffarioAdviceLabel;
  message: string;
  tone: AffarioAdviceTone;
  recommendation: AffarioAdviceRecommendation;
  priceHighlight: AffarioPriceHighlight;
};
