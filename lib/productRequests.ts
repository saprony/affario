import type { ProductAnalysisState } from "../types/productAnalysis";
import type { AffarioProductSearchWithFallbackResult } from "../types/productSearch";
import {
  ProductAnalysisRequestError,
  requestProductAnalysisOnce,
  type ProductAnalysisRequester,
} from "./productAnalysis";

export function createProductRequests(
  setAnalysis: (state: ProductAnalysisState) => void
) {
  let pendingSearch: { query: string } | null = null;
  let activeAnalysis: { familyId: string; inFlight: boolean } | null = null;

  function invalidate() {
    pendingSearch = null;
    activeAnalysis = null;
    setAnalysis({ status: "idle" });
  }

  function changeVariant(familyId: string) {
    if (activeAnalysis?.familyId === familyId) {
      invalidate();
    }
  }

  async function search(
    query: string,
    load: (query: string) => Promise<AffarioProductSearchWithFallbackResult>,
    accept: (result: AffarioProductSearchWithFallbackResult) => void,
    reject: (error: unknown) => void
  ) {
    if (pendingSearch?.query === query) {
      return;
    }
    invalidate();
    const request = { query };
    pendingSearch = request;
    try {
      const result = await load(query);
      if (pendingSearch === request) {
        accept(result);
      }
    } catch (error) {
      if (pendingSearch === request) {
        reject(error);
      }
    } finally {
      if (pendingSearch === request) {
        pendingSearch = null;
      }
    }
  }

  async function analyze(familyId: string, asin: string, requester?: ProductAnalysisRequester) {
    if (pendingSearch || activeAnalysis?.inFlight) {
      return;
    }
    // Each selection owns its gate, including a return to the same ASIN.
    const request = { familyId, inFlight: false };
    activeAnalysis = request;
    setAnalysis({ status: "loading", familyId, asin });
    try {
      const data = await requestProductAnalysisOnce(asin, request, requester);
      if (activeAnalysis === request && data) {
        setAnalysis({ status: "success", familyId, asin, data });
      }
    } catch (error) {
      if (activeAnalysis === request) {
        setAnalysis({
          status: "error",
          familyId,
          asin,
          message: error instanceof ProductAnalysisRequestError
            ? error.message
            : "Non è stato possibile recuperare i dati del prezzo.",
        });
      }
    }
  }

  return { search, analyze, changeVariant, invalidate };
}
