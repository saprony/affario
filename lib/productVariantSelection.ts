import type { AffarioProductSearchVariant } from "../types/productSearch";
import { findSearchVariant, getRequiredAsin } from "./affarioProductSearch";

export type VariantSelection = Readonly<Record<string, string>>;

export type VariantSelectorStep = {
  dimension: string;
  dimensionIndex: number;
  values: readonly string[];
};

export const SEARCH_CARD_PRODUCT_TITLE_MAX_LENGTH = 64;

const SEARCH_CARD_PRODUCT_TITLE_FALLBACK = "Prodotto rilevato";
const ELLIPSIS = "…";

const DIMENSION_PRIORITY = [
  "style",
  "size",
  "capacity",
  "memory",
  "storage",
  "color",
  "colour",
] as const;

const ATTRIBUTE_LABELS: Readonly<Record<string, string>> = {
  capacity: "Capacità",
  memory: "Capacità",
  memorystoragecapacity: "Memoria",
  rammemoryinstalledsize: "RAM",
  storage: "Capacità",
  color: "Colore",
  colour: "Colore",
  style: "Configurazione",
};

const LABELED_DETAIL_DIMENSIONS = new Set([
  "memorystoragecapacity",
  "rammemoryinstalledsize",
]);

const ATTRIBUTE_UNIT_TOKENS = new Set([
  "gb",
  "tb",
  "ml",
  "cm",
  "mm",
  "kg",
]);

const CAPACITY_DIMENSIONS = new Set([
  "size",
  "capacity",
  "memory",
  "storage",
]);

function normalizeText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/(\p{L})(\p{N})/gu, "$1 $2")
    .replace(/(\p{N})(\p{L})/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function getAttributeValue(
  variant: AffarioProductSearchVariant,
  dimension: string
): string | null {
  const normalizedDimension = normalizeText(dimension);
  const entry = Object.entries(variant.attributes).find(
    ([candidateDimension]) =>
      normalizeText(candidateDimension) === normalizedDimension
  );

  return entry?.[1] ?? null;
}

function getNormalizedAttributeValues(
  variants: readonly AffarioProductSearchVariant[],
  dimension: string
): Set<string> {
  return new Set(
    variants
      .map((variant) => getAttributeValue(variant, dimension))
      .filter((value): value is string => Boolean(value))
      .map(normalizeText)
  );
}

export function shouldShowIndicativeImageNote(
  imageUrl: string | null,
  variants: readonly AffarioProductSearchVariant[]
): boolean {
  if (!imageUrl) return false;

  const colors = new Set(
    variants.map((variant) =>
      normalizeText(
        getAttributeValue(variant, "color") ??
          getAttributeValue(variant, "colour") ??
          ""
      )
    )
  );
  colors.delete("");
  return colors.size > 1;
}

function isColorDuplicatedByStyle(
  variants: readonly AffarioProductSearchVariant[],
  colorDimension: string,
  styleDimension: string
): boolean {
  const colorValues = getNormalizedAttributeValues(variants, colorDimension);
  const styleValues = getNormalizedAttributeValues(variants, styleDimension);

  return (
    colorValues.size > 0 &&
    styleValues.size > 0 &&
    [...colorValues].every((value) => styleValues.has(value))
  );
}

function matchesSelection(
  variant: AffarioProductSearchVariant,
  selection: VariantSelection
): boolean {
  return Object.entries(selection).every(
    ([dimension, value]) => getAttributeValue(variant, dimension) === value
  );
}

export function getVariantCandidates(
  variants: readonly AffarioProductSearchVariant[],
  selection: VariantSelection
): AffarioProductSearchVariant[] {
  return variants.filter((variant) => matchesSelection(variant, selection));
}

function queryContainsAttributeValue(query: string, value: string): boolean {
  const normalizedQuery = normalizeText(query);
  const normalizedValue = normalizeText(value);

  if (!normalizedQuery || !normalizedValue) {
    return false;
  }

  if (` ${normalizedQuery} `.includes(` ${normalizedValue} `)) {
    return true;
  }

  const queryTokens = new Set(normalizedQuery.split(" "));
  const distinctiveValueTokens = normalizedValue
    .split(" ")
    .filter(
      (token) => token.length >= 2 && !ATTRIBUTE_UNIT_TOKENS.has(token)
    );

  return (
    distinctiveValueTokens.length > 0 &&
    distinctiveValueTokens.every((token) => queryTokens.has(token))
  );
}

function getCapacityInGigabytes(value: string): number | null {
  const match = value
    .trim()
    .replace(",", ".")
    .match(/^(\d+(?:\.\d+)?)\s*(gb|tb)$/i);

  if (!match) {
    return null;
  }

  const quantity = Number(match[1]);

  if (!Number.isFinite(quantity)) {
    return null;
  }

  return match[2].toLowerCase() === "tb" ? quantity * 1024 : quantity;
}

function compareAttributeValues(
  dimension: string,
  left: string,
  right: string
): number {
  if (CAPACITY_DIMENSIONS.has(normalizeText(dimension))) {
    const leftCapacity = getCapacityInGigabytes(left);
    const rightCapacity = getCapacityInGigabytes(right);

    if (leftCapacity !== null && rightCapacity !== null) {
      return (
        leftCapacity - rightCapacity ||
        left.localeCompare(right, "it", { numeric: true })
      );
    }
  }

  return left.localeCompare(right, "it", { numeric: true });
}

function getTitlePrefix(title: string): string {
  const separator = /:\s|;\s|,\s|[|•]|\s[-–—]\s/u.exec(title);

  return separator?.index === undefined
    ? title
    : title.slice(0, separator.index);
}

function abbreviateSearchCardProductTitle(title: string): string {
  if (title.length <= SEARCH_CARD_PRODUCT_TITLE_MAX_LENGTH) {
    return title;
  }

  const contentLimit =
    SEARCH_CARD_PRODUCT_TITLE_MAX_LENGTH - ELLIPSIS.length;
  const candidate = title.slice(0, contentLimit + 1);
  const lastWordBoundary = candidate.lastIndexOf(" ");

  if (lastWordBoundary <= 0) {
    return `${SEARCH_CARD_PRODUCT_TITLE_FALLBACK}${ELLIPSIS}`;
  }

  return `${candidate.slice(0, lastWordBoundary)}${ELLIPSIS}`;
}

function getGigabyteQuantity(value: string | null): number | null {
  const match = value
    ?.trim()
    .replace(",", ".")
    .match(/^(\d+(?:\.\d+)?)\s*(?:gb|go)$/iu);

  if (!match) {
    return null;
  }

  const quantity = Number(match[1]);
  return Number.isFinite(quantity) ? quantity : null;
}

function isCombinedSizeRepresentedByKnownAttributes(
  variant: AffarioProductSearchVariant,
  dimension: string,
  value: string
): boolean {
  if (normalizeText(dimension) !== "size") {
    return false;
  }

  const combinedSize = value
    .trim()
    .replace(",", ".")
    .match(/^(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)\s*(?:gb|go)$/iu);
  const installedRam = getGigabyteQuantity(
    getAttributeValue(variant, "RamMemoryInstalledSize")
  );
  const storage = getGigabyteQuantity(
    getAttributeValue(variant, "MemoryStorageCapacity")
  );

  return (
    combinedSize !== null &&
    installedRam !== null &&
    storage !== null &&
    Number(combinedSize[1]) === installedRam &&
    Number(combinedSize[2]) === storage
  );
}

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getFlexibleAttributePattern(value: string): string {
  return value
    .trim()
    .replace(/(\p{L})(\p{N})/gu, "$1 $2")
    .replace(/(\p{N})(\p{L})/gu, "$1 $2")
    .split(/\s+/u)
    .map(escapeRegularExpression)
    .join("\\s*");
}

function getTitleAttributeForms(value: string): string[] {
  const normalizedValue = value.trim().replace(/\s+/gu, " ");
  const withoutDescriptivePrefix = normalizedValue
    .replace(/^con\s+/iu, "")
    .trim();
  const canIgnoreDescriptivePrefix =
    withoutDescriptivePrefix !== normalizedValue &&
    normalizeText(withoutDescriptivePrefix).split(" ").length >= 2;

  return canIgnoreDescriptivePrefix
    ? [normalizedValue, withoutDescriptivePrefix]
    : [normalizedValue];
}

function getVariableAttributeValues(
  variants: readonly AffarioProductSearchVariant[]
): string[] {
  return Array.from(
    new Set(
      getVariantDimensions(variants).flatMap((dimension) => {
        const values = getAvailableVariantAttributeValues(
          variants,
          dimension,
          {}
        );

        return values.length > 1
          ? values.flatMap(getTitleAttributeForms)
          : [];
      })
    )
  ).sort((left, right) => right.length - left.length);
}

export function getVariantDimensions(
  variants: readonly AffarioProductSearchVariant[]
): string[] {
  const dimensions = new Map<string, string>();

  for (const variant of variants) {
    for (const dimension of Object.keys(variant.attributes)) {
      const normalizedDimension = normalizeText(dimension);

      if (normalizedDimension && !dimensions.has(normalizedDimension)) {
        dimensions.set(normalizedDimension, dimension);
      }
    }
  }

  const styleDimension = dimensions.get("style");

  if (styleDimension) {
    for (const colorKey of ["color", "colour"]) {
      const colorDimension = dimensions.get(colorKey);

      if (
        colorDimension &&
        isColorDuplicatedByStyle(
          variants,
          colorDimension,
          styleDimension
        )
      ) {
        dimensions.delete(colorKey);
      }
    }
  }

  return [...dimensions.entries()]
    .sort(([leftKey, leftDimension], [rightKey, rightDimension]) => {
      const leftPriority = DIMENSION_PRIORITY.indexOf(
        leftKey as (typeof DIMENSION_PRIORITY)[number]
      );
      const rightPriority = DIMENSION_PRIORITY.indexOf(
        rightKey as (typeof DIMENSION_PRIORITY)[number]
      );
      const normalizedLeftPriority =
        leftPriority === -1 ? Number.MAX_SAFE_INTEGER : leftPriority;
      const normalizedRightPriority =
        rightPriority === -1 ? Number.MAX_SAFE_INTEGER : rightPriority;

      return (
        normalizedLeftPriority - normalizedRightPriority ||
        leftDimension.localeCompare(rightDimension, "it")
      );
    })
    .map(([, dimension]) => dimension);
}

export function getVariantDimensionLabel(
  dimension: string,
  variants: readonly AffarioProductSearchVariant[]
): string {
  const normalizedDimension = normalizeText(dimension);

  if (normalizedDimension === "size") {
    const values = getAvailableVariantAttributeValues(
      variants,
      dimension,
      {}
    );
    const isStorageSize =
      values.length > 0 &&
      values.every((value) => getCapacityInGigabytes(value) !== null);

    return isStorageSize ? "Capacità" : "Taglia";
  }

  return ATTRIBUTE_LABELS[normalizedDimension] ?? dimension;
}

export function getDisplayFamilyTitle(
  title: string,
  variants: readonly AffarioProductSearchVariant[]
): string {
  const originalTitle = title.trim().replace(/\s+/g, " ");

  if (!originalTitle) {
    return SEARCH_CARD_PRODUCT_TITLE_FALLBACK;
  }

  let displayTitle = getTitlePrefix(originalTitle).trim();
  let removedAttribute = true;
  const attributeValues = getVariableAttributeValues(variants);

  while (removedAttribute && displayTitle) {
    removedAttribute = false;

    for (const value of attributeValues) {
      const attributePattern = getFlexibleAttributePattern(value);
      const trailingAttribute = new RegExp(
        `(?:\\s*[,;/|–—-]\\s*|\\s+)${attributePattern}\\s*$`,
        "iu"
      );
      const normalizedTitle = displayTitle.replace(trailingAttribute, "").trim();

      if (normalizedTitle !== displayTitle) {
        displayTitle = normalizedTitle;
        removedAttribute = true;
        break;
      }
    }
  }

  return abbreviateSearchCardProductTitle(displayTitle || originalTitle);
}

export function getAvailableVariantAttributeValues(
  variants: readonly AffarioProductSearchVariant[],
  dimension: string,
  requiredSelection: VariantSelection
): string[] {
  return Array.from(
    new Set(
      variants
        .filter((variant) => matchesSelection(variant, requiredSelection))
        .map((variant) => getAttributeValue(variant, dimension))
        .filter((value): value is string => Boolean(value))
    )
  ).sort((left, right) => compareAttributeValues(dimension, left, right));
}

export function getVariantSelectorSteps(
  variants: readonly AffarioProductSearchVariant[],
  dimensions: readonly string[],
  selection: VariantSelection
): VariantSelectorStep[] {
  const steps: VariantSelectorStep[] = [];
  const appliedSelection: Record<string, string> = {};

  for (const [dimensionIndex, dimension] of dimensions.entries()) {
    const values = getAvailableVariantAttributeValues(
      variants,
      dimension,
      appliedSelection
    );

    if (values.length < 2) {
      continue;
    }

    steps.push({ dimension, dimensionIndex, values });

    const selectedValue = selection[dimension];

    if (!selectedValue || !values.includes(selectedValue)) {
      break;
    }

    appliedSelection[dimension] = selectedValue;
  }

  return steps;
}

export function createInitialVariantSelection(
  query: string,
  variants: readonly AffarioProductSearchVariant[],
  dimensions: readonly string[]
): VariantSelection {
  const selection: Record<string, string> = {};
  const exactVariant = findSearchVariant(query, variants);

  for (const dimension of dimensions) {
    const availableValues = getAvailableVariantAttributeValues(
      variants,
      dimension,
      selection
    );

    if (availableValues.length < 2) {
      continue;
    }

    if (exactVariant) {
      const value = getAttributeValue(exactVariant, dimension);
      if (!value) {
        break;
      }
      selection[dimension] = value;
      continue;
    }

    const matchingValues = availableValues.filter((value) =>
      queryContainsAttributeValue(query, value)
    );

    if (matchingValues.length !== 1) {
      break;
    }

    selection[dimension] = matchingValues[0];
  }

  return selection;
}

export function findVariantForSelection(
  variants: readonly AffarioProductSearchVariant[],
  selection: VariantSelection,
  explicitAsin: string | null = null
): AffarioProductSearchVariant | null {
  const candidates = getVariantCandidates(variants, selection);

  if (explicitAsin !== null) {
    return candidates.find(({ asin }) => asin === explicitAsin) ?? null;
  }

  return candidates.length === 1 ? candidates[0] : null;
}

export function getInitialVariantAsin(
  query: string,
  variants: readonly AffarioProductSearchVariant[]
): string | null {
  return getRequiredAsin(query) ?? findSearchVariant(query, variants)?.asin ?? null;
}

export function getDetectedVariantCountLabel(count: number): string {
  return count === 1
    ? "1 variante rilevata"
    : `${count} varianti rilevate`;
}

export function getVariantDescription(
  variant: AffarioProductSearchVariant
): string {
  const variants = [variant];
  const values = getVariantDimensions(variants).flatMap((dimension) => {
    const value = getAttributeValue(variant, dimension);

    if (
      !value ||
      isCombinedSizeRepresentedByKnownAttributes(
        variant,
        dimension,
        value
      )
    ) {
      return [];
    }

    const normalizedDimension = normalizeText(dimension);

    return LABELED_DETAIL_DIMENSIONS.has(normalizedDimension)
      ? [`${getVariantDimensionLabel(dimension, variants)}: ${value}`]
      : [value];
  });

  return values.length > 0 ? values.join(" · ") : "Variante rilevata";
}
