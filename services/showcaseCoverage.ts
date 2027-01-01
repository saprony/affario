import { adaptKeepaProductCandidate } from "./keepaProductAdapter";
import type { RecheckAcquisition } from "./showcaseKeepaTransport";
import type { ShowcaseCoverage } from "./showcaseEconomics";

export type CoverageAttestation = {
  acquisitionKey: string; asin: string; domain: 8;
  kind: "bounded-window" | "since-availability";
  window: ShowcaseCoverage;
};

// The trusted acquisition source explicitly attests the window. Price points
// alone never prove an uninterrupted history or a start of availability.
export function bindShowcaseCoverage(
  acquisition: Omit<RecheckAcquisition, "coverage">,
  attestation: CoverageAttestation | null,
): RecheckAcquisition {
  const unknown: ShowcaseCoverage = {
    from: acquisition.observedAt, through: acquisition.observedAt, qualifiedStart: false, truncated: true, gaps: [],
  };
  if (!attestation || !acquisition.acquisitionKey || attestation.acquisitionKey !== acquisition.acquisitionKey ||
      acquisition.response.rawProduct.asin !== attestation.asin || acquisition.response.rawProduct.domainId !== attestation.domain ||
      attestation.domain !== 8) return { ...acquisition, coverage: unknown };
  const window = attestation.window;
  const from = Date.parse(window.from), through = Date.parse(window.through);
  const observed = Date.parse(acquisition.observedAt), acquired = Date.parse(acquisition.acquiredAt);
  const history = adaptKeepaProductCandidate(acquisition.response).internalKeepaData.buyBox?.fullHistory?.points;
  if (window.truncated !== false || !(from < through && through === observed && observed <= acquired) ||
      !history?.length || !history.some((point) => Date.parse(point.observedAt) <= from) ||
      window.gaps.some((gap) => !(from <= Date.parse(gap.from) && Date.parse(gap.from) < Date.parse(gap.through) &&
        Date.parse(gap.through) <= through))) return { ...acquisition, coverage: unknown };
  return { ...acquisition, coverage: { ...window,
    qualifiedStart: attestation.kind === "since-availability" && window.qualifiedStart &&
      Date.parse(history[0].observedAt) === from,
  } };
}
