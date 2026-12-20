// Lab-triggered supplement suggestions (BUILD_SPEC §6.2). Anchored on NIH Office
// of Dietary Supplements. ALLOWED: compound + form + typical dose RANGE + quality
// markers. NOT ALLOWED: an exact personal dose, or a specific brand. Every
// suggestion carries its source and a "confirm with your doctor" disclaimer.

export const DISCLAIMER =
  "Informational only, sourced from NIH ODS. This is not a personal dose or a " +
  "brand recommendation — confirm the exact product and dose with your physician " +
  "before starting.";

export interface KBEntry {
  trigger_marker: string;          // definition key
  condition: "low" | "high";
  compound: string;                // exact compound + form
  form_note: string;               // why this form
  typical_dose_range: string;      // NIH typical range — NOT a personal dose
  quality_markers: string[];
  rationale: string;
  source: string;                  // NIH ODS fact sheet URL
  taken_keywords: string[];        // to detect it's already supplemented
}

export const SUPPLEMENT_KB: KBEntry[] = [
  {
    trigger_marker: "vitamin_d", condition: "low",
    compound: "Vitamin D3 (cholecalciferol)", form_note: "D3, not D2 — raises serum 25-OH-D more effectively",
    typical_dose_range: "RDA 600–800 IU/day; deficiency correction is often higher and clinician-guided",
    quality_markers: ["USP-verified", "third-party tested (NSF/USP)"],
    rationale: "25-OH vitamin D below the reference range",
    source: "https://ods.od.nih.gov/factsheets/VitaminD-HealthProfessional/",
    taken_keywords: ["vitamin d", "cholecalciferol", "d3"],
  },
  {
    trigger_marker: "b12", condition: "low",
    compound: "Vitamin B12 (methylcobalamin or cyanocobalamin)", form_note: "both forms are effective; methylcobalamin is a common active form",
    typical_dose_range: "RDA 2.4 mcg/day; deficiency repletion is much higher and clinician-guided",
    quality_markers: ["USP-verified", "third-party tested"],
    rationale: "Vitamin B12 below the reference range",
    source: "https://ods.od.nih.gov/factsheets/VitaminB12-HealthProfessional/",
    taken_keywords: ["b12", "cobalamin"],
  },
  {
    trigger_marker: "ferritin", condition: "low",
    compound: "Iron (ferrous bisglycinate)", form_note: "bisglycinate is gentler on the gut than ferrous sulfate",
    typical_dose_range: "RDA 8 mg/day (men); repletion dosing is clinician-guided",
    quality_markers: ["USP-verified", "third-party tested"],
    rationale: "Ferritin below the reference range (low iron stores)",
    source: "https://ods.od.nih.gov/factsheets/Iron-HealthProfessional/",
    taken_keywords: ["iron", "ferrous", "bisglycinate"],
  },
  {
    trigger_marker: "magnesium", condition: "low",
    compound: "Magnesium glycinate", form_note: "glycinate, not oxide — better absorbed, less GI upset",
    typical_dose_range: "RDA ~400–420 mg/day (men); supplemental amounts are clinician-guided",
    quality_markers: ["USP-verified", "third-party tested"],
    rationale: "Magnesium below the reference range",
    source: "https://ods.od.nih.gov/factsheets/Magnesium-HealthProfessional/",
    taken_keywords: ["magnesium", "glycinate"],
  },
  {
    trigger_marker: "folate", condition: "low",
    compound: "Folate (L-methylfolate or folic acid)", form_note: "either form works; L-methylfolate is the active form",
    typical_dose_range: "RDA 400 mcg DFE/day; repletion is clinician-guided",
    quality_markers: ["USP-verified", "third-party tested"],
    rationale: "Folate below the reference range",
    source: "https://ods.od.nih.gov/factsheets/Folate-HealthProfessional/",
    taken_keywords: ["folate", "folic", "methylfolate"],
  },
];

export interface Suggestion extends KBEntry { disclaimer: string; }
export function decorate(e: KBEntry): Suggestion { return { ...e, disclaimer: DISCLAIMER }; }
