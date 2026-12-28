import "server-only";

import {
  AFFARIO_PRODUCT_SEARCH_MAX_RESULTS,
  findSearchVariant,
  getAffarioExternalProductFamilyRelevanceScores,
  getRequiredAsin,
  groupAffarioExternalProductCandidates,
  prepareAffarioProductSearchQuery,
  rankAffarioExternalProductFamilies,
} from "@/lib/affarioProductSearch";
import { searchAffarioProducts } from "@/services/affarioProductSearch";
import {
  type KeepaProductSearchProviderResult,
} from "@/services/providers/keepaProductSearchProvider";
import {
  ProductSearchQueryCacheError,
  searchKeepaProductCandidatesWithCache,
} from "@/services/productSearchQueryCache";
import {
  getEmptyProductSearchAvailabilityPrecheckReport,
  markProductSearchAvailabilityUnknown,
  rankProductSearchFamiliesByAvailability,
  type ProductSearchAvailabilityRankingResult,
  type ProductSearchAvailabilityRanker,
} from "@/services/productSearchAvailability";
import type {
  AffarioProductSearchFamily,
  AffarioProductSearchResult,
  AffarioProductSearchWithFallbackResult,
} from "@/types/productSearch";

export type AffarioProductSearchFallbackServerReport = {
  localFamiliesFound: number;
  externalRequests: 0 | 1;
  availabilityPrecheckRequests: 0 | 1;
  availabilityPrecheckAsins: number;
  availabilityPrecheckTokensConsumed: number;
  tokensConsumed: number;
  providerCandidatesReceived: number;
  providerCandidatesConsidered: number;
  externalFamiliesReturned: number;
  tokensRemaining?: number;
};

export type AffarioProductSearchWithFallbackResponse = {
  data: AffarioProductSearchWithFallbackResult;
  serverReport: AffarioProductSearchFallbackServerReport;
};

export type AffarioProductSearchWithFallbackDependencies = {
  searchLocal: (query: string) => Promise<AffarioProductSearchResult>;
  searchProvider: (
    query: string
  ) => Promise<KeepaProductSearchProviderResult>;
  rankByAvailability?: ProductSearchAvailabilityRanker;
};

function getFamilyAsins(
  family: AffarioProductSearchFamily
): ReadonlySet<string> {
  return new Set([
    family.representativeAsin,
    ...family.variants.map(({ asin }) => asin),
  ].map((asin) => asin.trim().toUpperCase()));
}

export function mergeAffarioProductSearchFamilies(
  localFamilies: readonly AffarioProductSearchFamily[],
  providerFamilies: readonly AffarioProductSearchFamily[]
): AffarioProductSearchFamily[] {
  const merged = [...localFamilies];
  const familyIds = new Set(localFamilies.map(({ familyId }) => familyId));
  const exactAsins = new Set(
    localFamilies.flatMap((family) => [...getFamilyAsins(family)])
  );

  for (const providerFamily of providerFamilies) {
    const providerAsins = getFamilyAsins(providerFamily);
    const hasAsinOverlap = [...providerAsins].some((asin) =>
      exactAsins.has(asin)
    );

    if (familyIds.has(providerFamily.familyId) || hasAsinOverlap) {
      continue;
    }

    merged.push(providerFamily);
    familyIds.add(providerFamily.familyId);

    for (const asin of providerAsins) {
      exactAsins.add(asin);
    }
  }

  return merged;
}

function getPublicSource(
  families: readonly AffarioProductSearchFamily[],
  localFamilyIds: ReadonlySet<string>
): AffarioProductSearchWithFallbackResult["source"] {
  const hasLocalFamilies = families.some(({ familyId }) =>
    localFamilyIds.has(familyId)
  );
  const hasProviderFamilies = families.some(
    ({ familyId }) => !localFamilyIds.has(familyId)
  );

  if (hasLocalFamilies && hasProviderFamilies) {
    return "HYBRID";
  }

  return hasLocalFamilies ? "AFFARIO_CATALOG" : "KEEPA";
}

function localOnlyResponse(
  localResult: AffarioProductSearchResult,
  externalRequests: 0 | 1,
  availability: ProductSearchAvailabilityRankingResult
): AffarioProductSearchWithFallbackResponse {
  return {
    data: {
      query: localResult.query,
      source: "AFFARIO_CATALOG",
      status: "MATCHES_FOUND",
      families: availability.families,
    },
    serverReport: {
      localFamiliesFound: localResult.results.length,
      externalRequests,
      availabilityPrecheckRequests:
        availability.report.availabilityPrecheckRequests,
      availabilityPrecheckAsins:
        availability.report.availabilityPrecheckAsins,
      availabilityPrecheckTokensConsumed:
        availability.report.availabilityPrecheckTokensConsumed,
      tokensConsumed:
        availability.report.availabilityPrecheckTokensConsumed,
      providerCandidatesReceived: 0,
      providerCandidatesConsidered: 0,
      externalFamiliesReturned: 0,
      tokensRemaining: availability.report.tokensRemaining,
    },
  };
}

async function addProductSearchAvailability(
  dependencies: AffarioProductSearchWithFallbackDependencies,
  families: readonly AffarioProductSearchFamily[],
  preserveUnavailable: boolean,
  relevanceScoreByFamilyId?: ReadonlyMap<string, number>
): Promise<ProductSearchAvailabilityRankingResult> {
  if (!dependencies.rankByAvailability) {
    return {
      families: markProductSearchAvailabilityUnknown(
        families,
        AFFARIO_PRODUCT_SEARCH_MAX_RESULTS
      ),
      report: getEmptyProductSearchAvailabilityPrecheckReport(),
    };
  }

  try {
    return await dependencies.rankByAvailability(families, {
      preserveUnavailable,
      maxResults: AFFARIO_PRODUCT_SEARCH_MAX_RESULTS,
      relevanceScoreByFamilyId,
    });
  } catch {
    return {
      families: markProductSearchAvailabilityUnknown(
        families,
        AFFARIO_PRODUCT_SEARCH_MAX_RESULTS
      ),
      report: getEmptyProductSearchAvailabilityPrecheckReport(),
    };
  }
}

export function createAffarioProductSearchWithFallback(
  dependencies: AffarioProductSearchWithFallbackDependencies
) {
  return async function searchWithFallback(
    query: string
  ): Promise<AffarioProductSearchWithFallbackResponse> {
    const localResult = await dependencies.searchLocal(query);
    const preparedQuery = prepareAffarioProductSearchQuery(localResult.query);
    // Keep the original availability policy even for ten-character text queries.
    const preserveUnavailable = /^[a-z0-9]{10}$/u.test(preparedQuery.normalizedQuery);
    const strictAsin = getRequiredAsin(preparedQuery.normalizedQuery) !== null;
    const matchesAsin = (family: AffarioProductSearchFamily) =>
      findSearchVariant(preparedQuery.normalizedQuery, family.variants) !== null;
    const exactLocalFamilies = localResult.results.filter(matchesAsin);

    if (exactLocalFamilies.length > 0) {
      const availability = await addProductSearchAvailability(
        dependencies,
        exactLocalFamilies,
        preserveUnavailable,
        getAffarioExternalProductFamilyRelevanceScores(
          preparedQuery,
          exactLocalFamilies
        )
      );

      return localOnlyResponse(localResult, 0, availability);
    }

    let providerResult: KeepaProductSearchProviderResult;

    try {
      providerResult = await dependencies.searchProvider(query);
    } catch (error) {
      if (!strictAsin && localResult.results.length > 0) {
        const availability = await addProductSearchAvailability(
          dependencies,
          localResult.results,
          preserveUnavailable,
          getAffarioExternalProductFamilyRelevanceScores(
            preparedQuery,
            localResult.results
          )
        );

        return localOnlyResponse(
          localResult,
          error instanceof ProductSearchQueryCacheError
            ? error.externalRequests
            : 1,
          availability
        );
      }

      throw error;
    }

    const providerFamilies = groupAffarioExternalProductCandidates(
      providerResult.data.candidates
    );
    // A partial local family must not shadow the requested provider variant.
    const exactProviderFamilies = providerFamilies.filter(matchesAsin);
    const exactAsinQuery = strictAsin || exactProviderFamilies.length > 0;
    const localFamilies = exactAsinQuery ? [] : localResult.results;
    const mergedFamilies = mergeAffarioProductSearchFamilies(
      localFamilies,
      exactAsinQuery ? exactProviderFamilies : providerFamilies
    );
    const rankedFamilies = rankAffarioExternalProductFamilies(
      preparedQuery,
      mergedFamilies,
      null
    );
    const relevanceScoreByFamilyId =
      getAffarioExternalProductFamilyRelevanceScores(
        preparedQuery,
        mergedFamilies
      );
    const availability = await addProductSearchAvailability(
      dependencies,
      rankedFamilies,
      preserveUnavailable,
      relevanceScoreByFamilyId
    );
    const families = availability.families;
    const localFamilyIds = new Set(
      localFamilies.map(({ familyId }) => familyId)
    );
    const source = getPublicSource(families, localFamilyIds);
    const externalFamiliesReturned = families.filter(
      ({ familyId }) => !localFamilyIds.has(familyId)
    ).length;

    return {
      data: {
        query: providerResult.data.query,
        source,
        status: families.length > 0 ? "MATCHES_FOUND" : "NO_MATCHES",
        families,
      },
      serverReport: {
        localFamiliesFound: localResult.results.length,
        externalRequests: providerResult.serverReport.externalRequests,
        availabilityPrecheckRequests:
          availability.report.availabilityPrecheckRequests,
        availabilityPrecheckAsins:
          availability.report.availabilityPrecheckAsins,
        availabilityPrecheckTokensConsumed:
          availability.report.availabilityPrecheckTokensConsumed,
        tokensConsumed:
          providerResult.serverReport.tokensConsumed +
          availability.report.availabilityPrecheckTokensConsumed,
        providerCandidatesReceived:
          providerResult.serverReport.providerCandidatesReceived,
        providerCandidatesConsidered: providerResult.data.candidates.length,
        externalFamiliesReturned,
        tokensRemaining:
          availability.report.tokensRemaining ??
          providerResult.serverReport.tokensRemaining,
      },
    };
  };
}

export const searchAffarioProductsWithFallback =
  createAffarioProductSearchWithFallback({
    searchLocal: searchAffarioProducts,
    searchProvider: searchKeepaProductCandidatesWithCache,
    rankByAvailability: rankProductSearchFamiliesByAvailability,
  });
