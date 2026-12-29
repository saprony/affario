import type {
  AffarioExternalProductCandidate,
  AffarioProductSearchFamily,
  AffarioProductSearchVariant,
} from "../types/productSearch";

export const AFFARIO_PRODUCT_SEARCH_MIN_QUERY_LENGTH = 2;
export const AFFARIO_PRODUCT_SEARCH_MAX_QUERY_LENGTH = 100;
export const AFFARIO_PRODUCT_SEARCH_MAX_RESULTS = 10;

const AFFARIO_IDENTITY_TITLE_MAX_TOKENS = 12;
const AFFARIO_IDENTITY_TITLE_SEPARATOR =
  /[,|:;\u2022]|\s[-\u2013\u2014]\s/u;
const AFFARIO_CONSUMER_RICHNESS_MAX_DIMENSIONS = 3;
const AFFARIO_CONSUMER_RICHNESS_MAX_EXTRA_VALUES_PER_DIMENSION = 3;
const AFFARIO_CONSUMER_IDENTITY_NEAR_DISTANCE = 1;

const SCORE = {
  exactAsin: 10_000,
  exactModel: 5_000,
  allTokens: 2_000,
  modelContainsAllTokens: 1_000,
  exactTitle: 800,
  titlePhrase: 400,
  asinToken: 240,
  modelToken: 180,
  titleToken: 120,
  brandToken: 80,
  variantAttributeToken: 50,
  matchedToken: 20,
} as const;

const EXTERNAL_SCORE = {
  exactAsin: 10_000,
  exactModel: 5_000,
  allTokens: 3_000,
  exactBrandToken: 2_500,
  exactTitle: 2_000,
  titleIdentityPlacement: 2_000,
  titlePhrase: 1_600,
  titleIdentityLeadingTokenPenalty: 250,
  titleIdentityGapTokenPenalty: 150,
  brandToken: 700,
  modelToken: 500,
  titleToken: 350,
  variantToken: 250,
  matchedToken: 50,
} as const;

export type AffarioProductSearchInputErrorCode =
  | "EMPTY_QUERY"
  | "QUERY_TOO_SHORT"
  | "QUERY_TOO_LONG";

export class AffarioProductSearchInputError extends Error {
  constructor(public readonly code: AffarioProductSearchInputErrorCode) {
    super(code);
    this.name = "AffarioProductSearchInputError";
  }
}

export type PreparedAffarioProductSearchQuery = {
  normalizedQuery: string;
  tokens: readonly string[];
};

type ScoredFamily = {
  family: AffarioProductSearchFamily;
  score: number;
  allSignificantTokensMatch: boolean;
  completeIdentityMatch: boolean;
  exactAsin: boolean;
};

type ScoredExternalFamily = ScoredFamily & {
  providerIndex: number;
  consumerVariantRichness: number;
  consumerIdentityAnchorStrength: number;
};

type ExternalAttribute = {
  dimension: string;
  value: string;
};

type WorkingExternalFamily = {
  family: Omit<AffarioProductSearchFamily, "variants">;
  variants: Map<string, Map<string, ExternalAttribute>>;
};

export type AffarioProductFamilyMetadata = {
  asin: string;
  title: string;
  brand: string | null;
  model: string | null;
  imageUrl: string | null;
};

export function normalizeAffarioProductSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function getAsinCandidate(query: string): string | null {
  const normalized = normalizeAffarioProductSearchText(query);
  return /^[a-z0-9]{10}$/.test(normalized) ? normalized.toUpperCase() : null;
}

export function getRequiredAsin(query: string): string | null {
  const asin = getAsinCandidate(query);
  return asin?.startsWith("B0") ? asin : null;
}

export function findSearchVariant(
  query: string,
  variants: readonly AffarioProductSearchVariant[]
): AffarioProductSearchVariant | null {
  const asin = getAsinCandidate(query);
  if (!asin) {
    return null;
  }

  return variants.find((variant) => variant.asin === asin) ?? null;
}

export function prepareAffarioProductSearchQuery(
  query: string
): PreparedAffarioProductSearchQuery {
  const trimmedQuery = query.trim();

  if (!trimmedQuery) {
    throw new AffarioProductSearchInputError("EMPTY_QUERY");
  }

  if (trimmedQuery.length > AFFARIO_PRODUCT_SEARCH_MAX_QUERY_LENGTH) {
    throw new AffarioProductSearchInputError("QUERY_TOO_LONG");
  }

  const normalizedQuery = normalizeAffarioProductSearchText(trimmedQuery);

  if (!normalizedQuery) {
    throw new AffarioProductSearchInputError("EMPTY_QUERY");
  }

  if (normalizedQuery.length < AFFARIO_PRODUCT_SEARCH_MIN_QUERY_LENGTH) {
    throw new AffarioProductSearchInputError("QUERY_TOO_SHORT");
  }

  return {
    normalizedQuery,
    tokens: normalizedQuery.split(" "),
  };
}

function getTokens(value: string | null): Set<string> {
  const normalizedValue = value
    ? normalizeAffarioProductSearchText(value)
    : "";

  return new Set(normalizedValue ? normalizedValue.split(" ") : []);
}

function normalizeAffarioProductIdentity(value: string | null): string {
  return value
    ? value
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "")
    : "";
}

function getIdentityTitlePrefix(title: string): string {
  const separator = AFFARIO_IDENTITY_TITLE_SEPARATOR.exec(title);
  const prefix = separator?.index === undefined
    ? title
    : title.slice(0, separator.index);
  const normalizedPrefix = normalizeAffarioProductSearchText(prefix);

  return normalizedPrefix
    .split(" ")
    .filter(Boolean)
    .slice(0, AFFARIO_IDENTITY_TITLE_MAX_TOKENS)
    .join(" ");
}

function isMixedAlphaNumericToken(token: string): boolean {
  return /\p{L}/u.test(token) && /\p{N}/u.test(token);
}

function addTokens(target: Set<string>, source: ReadonlySet<string>): void {
  for (const token of source) {
    target.add(token);
  }
}

function getVariantTokens(
  variants: readonly AffarioProductSearchVariant[]
): Set<string> {
  const tokens = new Set<string>();

  for (const variant of variants) {
    addTokens(tokens, getTokens(variant.asin));

    for (const [dimension, value] of Object.entries(variant.attributes)) {
      addTokens(tokens, getTokens(dimension));
      addTokens(tokens, getTokens(value));
    }
  }

  return tokens;
}

function getVariantValueTokens(
  variants: readonly AffarioProductSearchVariant[]
): Set<string> {
  const tokens = new Set<string>();

  for (const variant of variants) {
    for (const value of Object.values(variant.attributes)) {
      addTokens(tokens, getTokens(value));
    }
  }

  return tokens;
}

function getConsumerVariantRichness(
  variants: readonly AffarioProductSearchVariant[]
): number {
  const valuesByDimension = new Map<string, Set<string>>();

  for (const variant of variants) {
    for (const [dimension, value] of Object.entries(variant.attributes)) {
      const normalizedDimension = normalizeAffarioProductIdentity(dimension);
      const normalizedValue = normalizeAffarioProductIdentity(value);

      if (!normalizedDimension || !normalizedValue) {
        continue;
      }

      const values =
        valuesByDimension.get(normalizedDimension) ?? new Set<string>();
      values.add(normalizedValue);
      valuesByDimension.set(normalizedDimension, values);
    }
  }

  return [...valuesByDimension.values()]
    .map((values) =>
      Math.min(
        Math.max(0, values.size - 1),
        AFFARIO_CONSUMER_RICHNESS_MAX_EXTRA_VALUES_PER_DIMENSION
      )
    )
    .filter((valueCount) => valueCount > 0)
    .sort((left, right) => right - left)
    .slice(0, AFFARIO_CONSUMER_RICHNESS_MAX_DIMENSIONS)
    .reduce((total, valueCount) => total + valueCount, 0);
}

function countTokenMatches(
  queryTokens: readonly string[],
  fieldTokens: ReadonlySet<string>
): number {
  return queryTokens.filter((token) => fieldTokens.has(token)).length;
}

export function hasAffarioSpecificModelSignal(
  preparedQuery: PreparedAffarioProductSearchQuery
): boolean {
  return preparedQuery.tokens.some(isMixedAlphaNumericToken);
}

export function hasCompleteAffarioIdentityMatch(
  preparedQuery: PreparedAffarioProductSearchQuery,
  family: AffarioProductSearchFamily
): boolean {
  const identityTitlePrefix = getIdentityTitlePrefix(family.title);
  const identityTokens = new Set<string>();

  addTokens(identityTokens, getTokens(family.brand));
  addTokens(identityTokens, getTokens(family.model));
  addTokens(identityTokens, getTokens(identityTitlePrefix));

  const compactModel = normalizeAffarioProductIdentity(family.model);
  const compactTitlePrefix = normalizeAffarioProductIdentity(
    identityTitlePrefix
  );

  const significantQueryTokens = getSignificantQueryTokens(
    preparedQuery.tokens
  );
  const unmatchedQueryTokens = significantQueryTokens.filter(
    (queryToken) =>
      ![...identityTokens].some((identityToken) =>
        affarioSearchTokenMatches(queryToken, identityToken)
      )
  );

  if (unmatchedQueryTokens.length === 0) {
    return true;
  }

  const compactUnmatchedQuery = normalizeAffarioProductIdentity(
    unmatchedQueryTokens.join(" ")
  );

  return (
    compactUnmatchedQuery.length >= 3 &&
    isMixedAlphaNumericToken(compactUnmatchedQuery) &&
    (compactModel.includes(compactUnmatchedQuery) ||
      compactTitlePrefix.includes(compactUnmatchedQuery))
  );
}

function scoreFamily(
  preparedQuery: PreparedAffarioProductSearchQuery,
  family: AffarioProductSearchFamily
): ScoredFamily | null {
  const title = normalizeAffarioProductSearchText(family.title);
  const model = family.model
    ? normalizeAffarioProductSearchText(family.model)
    : "";
  const titleTokens = getTokens(family.title);
  const brandTokens = getTokens(family.brand);
  const modelTokens = getTokens(family.model);
  const variantTokens = getVariantTokens(family.variants);
  const asinTokens = new Set(
    family.variants.map((variant) => variant.asin.toLowerCase())
  );
  const allTokens = new Set<string>();

  addTokens(allTokens, titleTokens);
  addTokens(allTokens, brandTokens);
  addTokens(allTokens, modelTokens);
  addTokens(allTokens, variantTokens);
  addTokens(allTokens, asinTokens);

  const matchedTokens = countTokenMatches(preparedQuery.tokens, allTokens);
  const significantQueryTokens = getSignificantQueryTokens(
    preparedQuery.tokens
  );
  const allSignificantTokensMatch =
    countAffarioSearchTokenMatches(significantQueryTokens, allTokens) ===
    significantQueryTokens.length;
  const completeIdentityMatch = hasCompleteAffarioIdentityMatch(
    preparedQuery,
    family
  );
  const exactVariant = findSearchVariant(
    preparedQuery.normalizedQuery,
    family.variants
  );
  const exactAsin = exactVariant !== null;

  if (matchedTokens === 0 && !exactAsin && !completeIdentityMatch) {
    return null;
  }

  const titleMatches = countTokenMatches(preparedQuery.tokens, titleTokens);
  const brandMatches = countTokenMatches(preparedQuery.tokens, brandTokens);
  const modelMatches = countTokenMatches(preparedQuery.tokens, modelTokens);
  const asinMatches = countTokenMatches(preparedQuery.tokens, asinTokens);
  const variantMatches = countTokenMatches(
    preparedQuery.tokens,
    variantTokens
  );
  const allTokensMatch = matchedTokens === preparedQuery.tokens.length;
  let score = matchedTokens * SCORE.matchedToken;

  score += titleMatches * SCORE.titleToken;
  score += brandMatches * SCORE.brandToken;
  score += modelMatches * SCORE.modelToken;
  score += asinMatches * SCORE.asinToken;
  score += variantMatches * SCORE.variantAttributeToken;

  if (exactAsin) {
    score += SCORE.exactAsin;
  }

  if (model && model === preparedQuery.normalizedQuery) {
    score += SCORE.exactModel;
  } else if (
    model &&
    preparedQuery.tokens.every((token) => modelTokens.has(token))
  ) {
    score += SCORE.modelContainsAllTokens;
  }

  if (allTokensMatch) {
    score += SCORE.allTokens;
  }

  if (title === preparedQuery.normalizedQuery) {
    score += SCORE.exactTitle;
  } else if (title.includes(preparedQuery.normalizedQuery)) {
    score += SCORE.titlePhrase;
  }

  return {
    family: exactVariant
      ? { ...family, representativeAsin: exactVariant.asin }
      : family,
    score,
    allSignificantTokensMatch,
    completeIdentityMatch,
    exactAsin,
  };
}

function keepCompleteTokenMatchesWhenAvailable<T extends ScoredFamily>(
  scoredFamilies: readonly T[]
): T[] {
  const hasCompleteMatch = scoredFamilies.some(
    ({ allSignificantTokensMatch }) => allSignificantTokensMatch
  );

  return hasCompleteMatch
    ? scoredFamilies.filter(
        ({ allSignificantTokensMatch }) => allSignificantTokensMatch
      )
    : [...scoredFamilies];
}

function keepIdentityMatchesWhenAvailable<T extends ScoredFamily>(
  scoredFamilies: readonly T[]
): T[] {
  const identityMatches = scoredFamilies.filter(
    ({ completeIdentityMatch }) => completeIdentityMatch
  );

  return identityMatches.length > 0
    ? identityMatches
    : keepCompleteTokenMatchesWhenAvailable(scoredFamilies);
}

function keepExactAsinMatchesWhenAvailable<T extends ScoredFamily>(
  scoredFamilies: readonly T[]
): T[] {
  const exactAsinMatches = scoredFamilies.filter(({ exactAsin }) => exactAsin);

  return exactAsinMatches.length > 0
    ? exactAsinMatches
    : keepIdentityMatchesWhenAvailable(scoredFamilies);
}

export function rankAffarioProductFamilies(
  preparedQuery: PreparedAffarioProductSearchQuery,
  families: readonly AffarioProductSearchFamily[]
): AffarioProductSearchFamily[] {
  const scoredFamilies = families.flatMap((family) => {
    const scoredFamily = scoreFamily(preparedQuery, family);
    return scoredFamily ? [scoredFamily] : [];
  });

  return keepExactAsinMatchesWhenAvailable(scoredFamilies)
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.family.title.localeCompare(right.family.title, "it") ||
        left.family.familyId.localeCompare(right.family.familyId)
    )
    .slice(0, AFFARIO_PRODUCT_SEARCH_MAX_RESULTS)
    .map(({ family }) => family);
}

function getAttributeKey(dimension: string): string {
  return normalizeAffarioProductSearchText(dimension);
}

function ensureExternalVariant(
  family: WorkingExternalFamily,
  asin: string
): Map<string, ExternalAttribute> {
  const existing = family.variants.get(asin);

  if (existing) {
    return existing;
  }

  const attributes = new Map<string, ExternalAttribute>();
  family.variants.set(asin, attributes);
  return attributes;
}

function mergeExternalAttributes(
  target: Map<string, ExternalAttribute>,
  source: Readonly<Record<string, string>>
): void {
  for (const [dimension, value] of Object.entries(source)) {
    const normalizedDimension = dimension.trim();
    const normalizedValue = value.trim();
    const key = getAttributeKey(normalizedDimension);

    if (
      normalizedDimension &&
      normalizedValue &&
      key &&
      !target.has(key)
    ) {
      target.set(key, {
        dimension: normalizedDimension,
        value: normalizedValue,
      });
    }
  }
}

function getVariantStyle(
  variant: AffarioProductSearchVariant
): string | null {
  const entry = Object.entries(variant.attributes).find(
    ([dimension]) => getAttributeKey(dimension) === "style"
  );

  return entry?.[1].trim() || null;
}

function getStyleFamilyKey(style: string, brand: string | null): string {
  const brandTokens = getTokens(brand);
  const styleTokens = normalizeAffarioProductSearchText(style)
    .split(" ")
    .filter((token) => token && !brandTokens.has(token));
  const alphaNumericModelToken = styleTokens.find(
    (token) => /\p{L}/u.test(token) && /\p{N}/u.test(token)
  );

  if (alphaNumericModelToken) {
    return alphaNumericModelToken;
  }

  const numericTokenIndex = styleTokens.findIndex((token) => /^\d/u.test(token));

  if (numericTokenIndex > 0) {
    return styleTokens.slice(0, numericTokenIndex + 1).join("");
  }

  return styleTokens.slice(0, 2).join("-");
}

function getStyleFamilyTitle(
  brand: string | null,
  style: string
): string {
  const normalizedBrand = brand
    ? normalizeAffarioProductSearchText(brand)
    : "";
  const normalizedStyle = normalizeAffarioProductSearchText(style);

  if (
    normalizedBrand &&
    (` ${normalizedStyle} `).startsWith(` ${normalizedBrand} `)
  ) {
    return style.trim();
  }

  return [brand?.trim(), style.trim()].filter(Boolean).join(" ");
}

export function splitAffarioProductFamilyByConsumerStyle(
  family: AffarioProductSearchFamily,
  metadataByAsin: ReadonlyMap<string, AffarioProductFamilyMetadata>
): AffarioProductSearchFamily[] {
  // The representative can change during ranking. Bind images before grouping.
  const variantsWithImages = family.variants.map((variant) => {
    const metadata = metadataByAsin.get(variant.asin);
    const imageUrl =
      metadata?.asin === variant.asin ? metadata.imageUrl?.trim() : null;
    return imageUrl ? { ...variant, imageUrl } : variant;
  });
  const styleGroups = new Map<
    string,
    {
      variants: AffarioProductSearchVariant[];
      representativeStyle: string;
    }
  >();
  const unclassifiedVariants: AffarioProductSearchVariant[] = [];

  for (const variant of variantsWithImages) {
    const style = getVariantStyle(variant);
    const styleKey = style ? getStyleFamilyKey(style, family.brand) : "";

    if (!style || !styleKey) {
      unclassifiedVariants.push(variant);
      continue;
    }

    const existing = styleGroups.get(styleKey);

    if (existing) {
      existing.variants.push(variant);
    } else {
      styleGroups.set(styleKey, {
        variants: [variant],
        representativeStyle: style,
      });
    }
  }

  if (styleGroups.size <= 1) {
    return [{ ...family, variants: variantsWithImages }];
  }

  const representativeVariant = family.variants.find(
    ({ asin }) => asin === family.representativeAsin
  );
  const representativeStyle = representativeVariant
    ? getVariantStyle(representativeVariant)
    : null;
  const representativeStyleKey = representativeStyle
    ? getStyleFamilyKey(representativeStyle, family.brand)
    : "";
  const fallbackStyleKey = styleGroups.has(representativeStyleKey)
    ? representativeStyleKey
    : styleGroups.keys().next().value;

  if (fallbackStyleKey) {
    styleGroups.get(fallbackStyleKey)?.variants.push(...unclassifiedVariants);
  }

  return [...styleGroups.entries()].map(
    ([styleKey, { variants, representativeStyle: style }]) => {
      const representative =
        variants.find(({ asin }) => asin === family.representativeAsin) ??
        variants.find(({ asin }) => metadataByAsin.has(asin)) ??
        variants[0];
      const metadata = metadataByAsin.get(representative.asin);
      const usesOriginalRepresentative =
        representative.asin === family.representativeAsin;

      return {
        ...family,
        familyId: `${family.familyId}:style:${styleKey}`,
        title:
          metadata?.title ?? getStyleFamilyTitle(family.brand, style),
        brand: metadata?.brand ?? family.brand,
        model:
          metadata?.model ??
          (usesOriginalRepresentative ? family.model : null),
        imageUrl:
          metadata?.imageUrl ??
          (usesOriginalRepresentative ? family.imageUrl : null),
        representativeAsin: representative.asin,
        variants,
      };
    }
  );
}

export function groupAffarioExternalProductCandidates(
  candidates: readonly AffarioExternalProductCandidate[]
): AffarioProductSearchFamily[] {
  const families = new Map<string, WorkingExternalFamily>();
  const candidatesByAsin = new Map(
    candidates.map((candidate) => [candidate.asin, candidate] as const)
  );

  for (const candidate of candidates) {
    const familyId = candidate.parentAsin ?? candidate.asin;

    if (!families.has(familyId)) {
      families.set(familyId, {
        family: {
          familyId,
          title: candidate.title,
          brand: candidate.brand,
          model: candidate.model,
          imageUrl: candidate.imageUrl,
          representativeAsin: candidate.asin,
          parentAsin: candidate.parentAsin,
        },
        variants: new Map(),
      });
    }

    const family = families.get(familyId);

    if (family) {
      mergeExternalAttributes(
        ensureExternalVariant(family, candidate.asin),
        candidate.attributes
      );
    }
  }

  for (const candidate of candidates) {
    const familyId = candidate.parentAsin ?? candidate.asin;
    const family = families.get(familyId);

    if (!family) {
      continue;
    }

    for (const variant of candidate.variants) {
      mergeExternalAttributes(
        ensureExternalVariant(family, variant.asin),
        variant.attributes
      );
    }
  }

  return [...families.values()]
    .map(({ family, variants }): AffarioProductSearchFamily => ({
      ...family,
      variants: [...variants.entries()].map(([asin, attributes]) => ({
        asin,
        attributes: Object.fromEntries(
          [...attributes.values()]
            .sort((left, right) =>
              left.dimension.localeCompare(right.dimension, "it")
            )
            .map(({ dimension, value }) => [dimension, value])
        ),
      })),
    }))
    .flatMap((family) =>
      splitAffarioProductFamilyByConsumerStyle(family, candidatesByAsin)
    );
}

function affarioSearchTokenMatches(
  queryToken: string,
  fieldToken: string
): boolean {
  return (
    fieldToken === queryToken ||
    (queryToken.length >= 3 && fieldToken.startsWith(queryToken))
  );
}

function countAffarioSearchTokenMatches(
  queryTokens: readonly string[],
  fieldTokens: ReadonlySet<string>
): number {
  return queryTokens.filter((queryToken) =>
    [...fieldTokens].some((fieldToken) =>
      affarioSearchTokenMatches(queryToken, fieldToken)
    )
  ).length;
}

function getAffarioSearchTokensNotMatchedByFields(
  queryTokens: readonly string[],
  fieldTokenSets: readonly ReadonlySet<string>[]
): readonly string[] {
  return queryTokens.filter(
    (queryToken) =>
      !fieldTokenSets.some((fieldTokens) =>
        [...fieldTokens].some((fieldToken) =>
          affarioSearchTokenMatches(queryToken, fieldToken)
        )
      )
  );
}

function getSignificantQueryTokens(
  queryTokens: readonly string[]
): readonly string[] {
  const significantTokens = queryTokens.filter((token) => token.length >= 2);

  return significantTokens.length > 0 ? significantTokens : queryTokens;
}

function getExactQueryBrandTokens(
  preparedQuery: PreparedAffarioProductSearchQuery,
  families: readonly AffarioProductSearchFamily[]
): ReadonlySet<string> {
  const queryBrandTokens = new Set<string>();

  for (const family of families) {
    const brandTokens = getTokens(family.brand);

    for (const queryToken of preparedQuery.tokens) {
      if (brandTokens.has(queryToken)) {
        queryBrandTokens.add(queryToken);
      }
    }
  }

  return queryBrandTokens;
}

function getEligibleExternalQueryTokens(
  queryTokens: readonly string[],
  brandTokens: ReadonlySet<string>,
  queryBrandTokens: ReadonlySet<string>
): readonly string[] {
  if (brandTokens.size === 0) {
    return queryTokens;
  }

  return queryTokens.filter(
    (queryToken) =>
      !queryBrandTokens.has(queryToken) || brandTokens.has(queryToken)
  );
}

function hasVariantSpecificQuerySignal(
  preparedQuery: PreparedAffarioProductSearchQuery,
  families: readonly AffarioProductSearchFamily[]
): boolean {
  return families.some((family) => {
    const identityTokens = new Set<string>();
    addTokens(identityTokens, getTokens(family.brand));
    addTokens(identityTokens, getTokens(family.model));
    addTokens(identityTokens, getTokens(getIdentityTitlePrefix(family.title)));

    const variantValueTokens = getVariantValueTokens(family.variants);

    return preparedQuery.tokens.some(
      (queryToken) =>
        ![...identityTokens].some((identityToken) =>
          affarioSearchTokenMatches(queryToken, identityToken)
        ) &&
        [...variantValueTokens].some((variantToken) =>
          affarioSearchTokenMatches(queryToken, variantToken)
        )
    );
  });
}

function getTitleIdentityPlacementScore(
  normalizedTitle: string,
  queryTokens: readonly string[]
): number {
  if (queryTokens.length === 0) {
    return 0;
  }

  const titleTokens = normalizedTitle.split(" ").filter(Boolean);
  let bestScore = 0;

  for (let startIndex = 0; startIndex < titleTokens.length; startIndex += 1) {
    if (!affarioSearchTokenMatches(queryTokens[0], titleTokens[startIndex])) {
      continue;
    }

    let titleIndex = startIndex;
    let queryIndex = 1;

    while (queryIndex < queryTokens.length) {
      titleIndex += 1;

      while (
        titleIndex < titleTokens.length &&
        !affarioSearchTokenMatches(
          queryTokens[queryIndex],
          titleTokens[titleIndex]
        )
      ) {
        titleIndex += 1;
      }

      if (titleIndex >= titleTokens.length) {
        break;
      }

      queryIndex += 1;
    }

    if (queryIndex < queryTokens.length) {
      continue;
    }

    const gapCount =
      titleIndex - startIndex + 1 - queryTokens.length;
    const score = Math.max(
      0,
      EXTERNAL_SCORE.titleIdentityPlacement -
        startIndex * EXTERNAL_SCORE.titleIdentityLeadingTokenPenalty -
        gapCount * EXTERNAL_SCORE.titleIdentityGapTokenPenalty
    );

    bestScore = Math.max(bestScore, score);
  }

  return bestScore;
}

function scoreExternalFamily(
  preparedQuery: PreparedAffarioProductSearchQuery,
  family: AffarioProductSearchFamily,
  providerIndex: number,
  queryBrandTokens: ReadonlySet<string>
): ScoredExternalFamily | null {
  const title = normalizeAffarioProductSearchText(family.title);
  const model = family.model
    ? normalizeAffarioProductSearchText(family.model)
    : "";
  const titleTokens = getTokens(family.title);
  const brandTokens = getTokens(family.brand);
  const eligibleQueryTokens = getEligibleExternalQueryTokens(
    preparedQuery.tokens,
    brandTokens,
    queryBrandTokens
  );
  const modelTokens = getTokens(family.model);
  const variantTokens = getVariantTokens(family.variants);
  const asinTokens = new Set(
    family.variants.map((variant) => variant.asin.toLowerCase())
  );
  const allTokens = new Set<string>();

  addTokens(allTokens, titleTokens);
  addTokens(allTokens, brandTokens);
  addTokens(allTokens, modelTokens);
  addTokens(allTokens, variantTokens);
  addTokens(allTokens, asinTokens);

  const matchedTokens = countAffarioSearchTokenMatches(
    eligibleQueryTokens,
    allTokens
  );
  const significantQueryTokens = getSignificantQueryTokens(
    preparedQuery.tokens
  );
  const allSignificantTokensMatch =
    countAffarioSearchTokenMatches(significantQueryTokens, allTokens) ===
    significantQueryTokens.length;
  const completeIdentityMatch = hasCompleteAffarioIdentityMatch(
    preparedQuery,
    family
  );
  const exactAsin =
    findSearchVariant(preparedQuery.normalizedQuery, family.variants) !== null;

  if (matchedTokens === 0 && !exactAsin && !completeIdentityMatch) {
    return null;
  }

  const titleMatches = countAffarioSearchTokenMatches(
    eligibleQueryTokens,
    titleTokens
  );
  const brandMatches = countAffarioSearchTokenMatches(
    eligibleQueryTokens,
    brandTokens
  );
  const additionalModelMatches = countAffarioSearchTokenMatches(
    getAffarioSearchTokensNotMatchedByFields(eligibleQueryTokens, [
      titleTokens,
      brandTokens,
    ]),
    modelTokens
  );
  const additionalVariantMatches = countAffarioSearchTokenMatches(
    getAffarioSearchTokensNotMatchedByFields(eligibleQueryTokens, [
      titleTokens,
      brandTokens,
      modelTokens,
    ]),
    variantTokens
  );
  const exactBrandMatches = preparedQuery.tokens.filter(
    (queryToken) =>
      queryBrandTokens.has(queryToken) && brandTokens.has(queryToken)
  ).length;
  const titleIdentityPlacementScore = getTitleIdentityPlacementScore(
    title,
    eligibleQueryTokens
  );
  let score = matchedTokens * EXTERNAL_SCORE.matchedToken;

  score += titleMatches * EXTERNAL_SCORE.titleToken;
  score += brandMatches * EXTERNAL_SCORE.brandToken;
  score += additionalModelMatches * EXTERNAL_SCORE.modelToken;
  score += additionalVariantMatches * EXTERNAL_SCORE.variantToken;
  score += exactBrandMatches * EXTERNAL_SCORE.exactBrandToken;
  score += titleIdentityPlacementScore;

  if (exactAsin) {
    score += EXTERNAL_SCORE.exactAsin;
  }

  if (model && model === preparedQuery.normalizedQuery) {
    score += EXTERNAL_SCORE.exactModel;
  }

  if (matchedTokens === preparedQuery.tokens.length) {
    score += EXTERNAL_SCORE.allTokens;
  }

  if (title === preparedQuery.normalizedQuery) {
    score += EXTERNAL_SCORE.exactTitle;
  } else if (title.includes(preparedQuery.normalizedQuery)) {
    score += EXTERNAL_SCORE.titlePhrase;
  }

  return {
    family,
    score,
    providerIndex,
    consumerVariantRichness: getConsumerVariantRichness(family.variants),
    consumerIdentityAnchorStrength:
      (title === preparedQuery.normalizedQuery ? 2 : 0) +
      (model === preparedQuery.normalizedQuery ? 2 : 0) +
      (exactBrandMatches > 0 &&
        titleIdentityPlacementScore >=
          EXTERNAL_SCORE.titleIdentityPlacement -
            EXTERNAL_SCORE.titleIdentityLeadingTokenPenalty
        ? 1
        : 0),
    allSignificantTokensMatch,
    completeIdentityMatch,
    exactAsin,
  };
}

export function rankAffarioExternalProductFamilies(
  preparedQuery: PreparedAffarioProductSearchQuery,
  families: readonly AffarioProductSearchFamily[],
  maxResults: number | null = AFFARIO_PRODUCT_SEARCH_MAX_RESULTS
): AffarioProductSearchFamily[] {
  const queryBrandTokens = getExactQueryBrandTokens(
    preparedQuery,
    families
  );

  const scoredFamilies = families
    .flatMap((family, providerIndex) => {
      const scoredFamily = scoreExternalFamily(
        preparedQuery,
        family,
        providerIndex,
        queryBrandTokens
      );
      return scoredFamily ? [scoredFamily] : [];
    });
  const relevantFamilies = keepExactAsinMatchesWhenAvailable(scoredFamilies);
  const variantSpecificQuery = hasVariantSpecificQuerySignal(
    preparedQuery,
    families
  );

  const rankedFamilies = relevantFamilies
    .sort(
      (left, right) => {
        const canCompareConsumerRichness =
          !variantSpecificQuery &&
          !left.exactAsin &&
          !right.exactAsin &&
          left.completeIdentityMatch &&
          right.completeIdentityMatch &&
          left.consumerIdentityAnchorStrength > 0 &&
          right.consumerIdentityAnchorStrength > 0 &&
          Math.abs(
            left.consumerIdentityAnchorStrength -
              right.consumerIdentityAnchorStrength
          ) <= AFFARIO_CONSUMER_IDENTITY_NEAR_DISTANCE;
        const consumerRichnessDifference = canCompareConsumerRichness
          ? right.consumerVariantRichness - left.consumerVariantRichness
          : 0;

        return (
          consumerRichnessDifference ||
          right.score - left.score ||
          left.providerIndex - right.providerIndex ||
          left.family.familyId.localeCompare(right.family.familyId)
        );
      }
    )
    .map(({ family }) => family);

  return maxResults === null
    ? rankedFamilies
    : rankedFamilies.slice(0, maxResults);
}

export function getAffarioExternalProductFamilyRelevanceScores(
  preparedQuery: PreparedAffarioProductSearchQuery,
  families: readonly AffarioProductSearchFamily[]
): ReadonlyMap<string, number> {
  const queryBrandTokens = getExactQueryBrandTokens(
    preparedQuery,
    families
  );
  const scoredFamilies = families.flatMap((family, providerIndex) => {
    const scoredFamily = scoreExternalFamily(
      preparedQuery,
      family,
      providerIndex,
      queryBrandTokens
    );

    return scoredFamily ? [scoredFamily] : [];
  });

  return new Map(
    keepExactAsinMatchesWhenAvailable(scoredFamilies).map(
      ({ family, score }) => [family.familyId, score] as const
    )
  );
}
