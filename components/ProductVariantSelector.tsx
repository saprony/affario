"use client";

import { useMemo, useState } from "react";
import ProductPriceAnalysis from "@/components/ProductPriceAnalysis";
import {
  createInitialVariantSelection,
  findVariantForSelection,
  getDetectedVariantCountLabel,
  getDisplayFamilyTitle,
  getInitialVariantAsin,
  getVariantCandidates,
  getVariantDescription,
  getVariantDimensionLabel,
  getVariantDimensions,
  getVariantSelectorSteps,
  shouldShowIndicativeImageNote,
  type VariantSelection,
} from "@/lib/productVariantSelection";
import { getProductCardPresentation } from "@/lib/productAnalysis";
import type { ProductAnalysisState } from "@/types/productAnalysis";
import type {
  AffarioProductSearchAvailabilityStatus,
  AffarioPublicProductSearchFamily,
} from "@/types/productSearch";

type ProductVariantSelectorProps = {
  family: AffarioPublicProductSearchFamily;
  query: string;
  analysisState: ProductAnalysisState;
  onVariantChange: (familyId: string) => void;
  onAnalyzeVariant: (familyId: string, asin: string) => void;
};

const AVAILABILITY_LABELS: Record<
  AffarioProductSearchAvailabilityStatus,
  string
> = {
  AVAILABLE: "Prezzo disponibile",
  UNKNOWN: "Prezzo da verificare",
  UNAVAILABLE: "Prezzo corrente non disponibile",
};

function getSelectionPrompt(label?: string) {
  switch (label) {
    case "Colore":
      return "Seleziona il colore";
    case "Capacità":
      return "Seleziona la capacità";
    case "Taglia":
      return "Seleziona la taglia";
    default:
      return "Completa la selezione";
  }
}

export default function ProductVariantSelector({
  family,
  query,
  analysisState,
  onVariantChange,
  onAnalyzeVariant,
}: ProductVariantSelectorProps) {
  const dimensions = useMemo(
    () => getVariantDimensions(family.variants),
    [family.variants]
  );
  const displayTitle = useMemo(
    () => getDisplayFamilyTitle(family.title, family.variants),
    [family.title, family.variants]
  );
  const [selection, setSelection] = useState<VariantSelection>(() =>
    createInitialVariantSelection(query, family.variants, dimensions)
  );
  const initialAsin = getInitialVariantAsin(query, family.variants);
  const [explicitAsin, setExplicitAsin] = useState(initialAsin);
  const selectorSteps = getVariantSelectorSteps(
    family.variants,
    dimensions,
    selection
  );
  const candidateVariants = getVariantCandidates(
    family.variants,
    selection
  );
  const selectedVariant = findVariantForSelection(
    family.variants,
    selection,
    explicitAsin
  );
  const isAnalysisLoading = analysisState.status === "loading";
  const { analysis, imageUrl, availability, price } =
    getProductCardPresentation(family, selectedVariant, analysisState, selection);
  const adviceLabel = analysis?.status === "success" ? analysis.data.advice.label : null;
  const adviceExplainsMissingPrice =
    adviceLabel === "Prezzo attualmente non disponibile" ||
    adviceLabel === "Prezzo e storico insufficienti per l'analisi";
  const pendingSelector = selectorSteps.find(
    ({ dimension }) => !selection[dimension]
  );
  const hasUnresolvedVariantsWithoutSelector =
    dimensions.length > 0 &&
    candidateVariants.length > 1 &&
    !pendingSelector;
  const showVariantChoices =
    (dimensions.length === 0 && candidateVariants.length > 1) ||
    (initialAsin !== null && hasUnresolvedVariantsWithoutSelector);

  function handleAttributeSelect(
    dimension: string,
    value: string,
    dimensionIndex: number
  ) {
    setExplicitAsin(null);
    setSelection((current) => {
      const nextSelection: Record<string, string> = {};

      for (let index = 0; index < dimensionIndex; index += 1) {
        const previousDimension = dimensions[index];
        const previousValue = current[previousDimension];

        if (previousValue) {
          nextSelection[previousDimension] = previousValue;
        }
      }

      nextSelection[dimension] = value;
      return nextSelection;
    });
    onVariantChange(family.familyId);
  }

  function handleVariantSelect(asin: string) {
    setExplicitAsin(asin);
    onVariantChange(family.familyId);
  }

  return (
    <article className="rounded-2xl border border-gray-200 bg-white p-5 shadow-md sm:p-6">
      <div className="grid gap-5 sm:grid-cols-[8rem_1fr] sm:items-start">
        <div>
          <div className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl bg-slate-50 p-3">
            {imageUrl ? (
              // The public DTO can contain different provider image hosts.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={imageUrl}
                src={imageUrl}
                alt={displayTitle}
                className="h-full w-full object-contain"
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="text-center text-sm font-bold text-gray-400">
                Immagine non disponibile
              </span>
            )}
          </div>
          {shouldShowIndicativeImageNote(imageUrl, family.variants) && (
            <p className="mt-2 text-center text-xs text-gray-600">
              Immagine indicativa. Il colore può variare.
            </p>
          )}
        </div>

        <div>
          <h3 className="text-xl font-black text-gray-900">{displayTitle}</h3>

          {family.brand && <p className="mt-2 text-gray-600">{family.brand}</p>}

          <p className="mt-2 text-sm font-bold text-gray-500">
            {getDetectedVariantCountLabel(family.variants.length)}
          </p>

          {!adviceExplainsMissingPrice && <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
              {availability === null
                ? getSelectionPrompt(
                    pendingSelector &&
                      getVariantDimensionLabel(pendingSelector.dimension, family.variants)
                  )
                : AVAILABILITY_LABELS[availability]}
            </p>
            {price && (
              <p className="font-extrabold text-gray-900">
                {price}
              </p>
            )}
          </div>}
        </div>
      </div>

      {selectorSteps.map(({ dimension, dimensionIndex, values }) => {
        return (
          <fieldset className="mt-5" key={dimension}>
            <legend className="font-bold text-gray-700">
              {getVariantDimensionLabel(dimension, family.variants)}
            </legend>
            <div className="mt-3 flex flex-wrap gap-2">
              {values.map((value) => {
                const isSelected = selection[dimension] === value;

                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() =>
                      handleAttributeSelect(dimension, value, dimensionIndex)
                    }
                    className={`min-h-11 rounded-xl border px-4 py-2 font-bold transition disabled:cursor-wait disabled:opacity-60 ${
                      isSelected
                        ? "border-green-600 bg-green-600 text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-green-800 focus-visible:ring-offset-2"
                        : "border-gray-300 bg-white text-gray-700 hover:border-green-600"
                    }`}
                  >
                    {value}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}

      {showVariantChoices && (
        <fieldset className="mt-5">
          <legend className="font-bold text-gray-700">
            Varianti rilevate
          </legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {candidateVariants.map((variant, index) => {
              const isSelected = explicitAsin === variant.asin;
              const label =
                initialAsin === null ? `Variante ${index + 1}` : variant.asin;

              return (
                <button
                  key={variant.asin}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleVariantSelect(variant.asin)}
                  className={`min-h-11 rounded-xl border px-4 py-2 font-bold transition disabled:cursor-wait disabled:opacity-60 ${
                    isSelected
                      ? "border-green-600 bg-green-600 text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-green-800 focus-visible:ring-offset-2"
                      : "border-gray-300 bg-white text-gray-700 hover:border-green-600"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {candidateVariants.length === 0 && (
        <p className="mt-5 rounded-xl bg-amber-50 p-4 font-bold text-amber-900">
          La combinazione selezionata non identifica una variante rilevata.
        </p>
      )}

      {hasUnresolvedVariantsWithoutSelector && !selectedVariant && (
        <p className="mt-5 rounded-xl bg-amber-50 p-4 font-bold text-amber-900">
          Gli attributi rilevati non distinguono queste varianti in modo
          sicuro.
        </p>
      )}

      {selectedVariant && (
        <div className="mt-6 rounded-2xl bg-slate-50 p-4 sm:flex sm:items-end sm:justify-between sm:gap-5">
          <div>
            <p className="text-sm font-bold text-gray-500">
              Variante individuata
            </p>
            <p className="mt-1 font-bold text-gray-900">
              {getVariantDescription(selectedVariant)}
            </p>
            {analysis?.status === "success" && (
              <p className="mt-2 font-bold text-green-700">
                Variante selezionata correttamente.
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={isAnalysisLoading}
            onClick={() =>
              onAnalyzeVariant(family.familyId, selectedVariant.asin)
            }
            className="mt-4 w-full rounded-xl bg-green-600 px-5 py-3 font-extrabold text-white disabled:cursor-wait disabled:bg-green-400 sm:mt-0 sm:w-auto"
          >
            {analysis?.status === "loading"
              ? "Analisi in corso..."
              : "Analizza il prezzo"}
          </button>
        </div>
      )}

      {analysis && <ProductPriceAnalysis state={analysis} />}
    </article>
  );
}
