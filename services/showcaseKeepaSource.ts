import type { KeepaProductSearchResult, KeepaProductSummary } from "./keepaClient";
import type { DiscoveryCandidate, SimulatedShowcaseSource } from "./showcaseSelection";

type KeepaSimulation = {
  searches: readonly KeepaProductSearchResult[];
  classify(product: KeepaProductSummary): Omit<DiscoveryCandidate, "product"> | null;
  acquire: SimulatedShowcaseSource["acquire"];
};

// Keepa discovery replies retain their existing contract. Classification of
// consumer lines and families requires a separate, trusted attestation.
export function createSimulatedKeepaSource(simulation: KeepaSimulation): SimulatedShowcaseSource {
  return {
    mode: "simulated",
    async discover() {
      return simulation.searches.flatMap((page) => page.products.flatMap((product) => {
        const classification = simulation.classify(product);
        return classification === null ? [] : [{ product, ...classification }];
      }));
    },
    acquire: simulation.acquire,
  };
}
