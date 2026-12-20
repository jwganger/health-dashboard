// Standard panels shipped pre-loaded as DEFINITIONs (BUILD_SPEC §3). Default
// ranges here are INFORMATIONAL ONLY — the authoritative range is entered per
// draw and stored on the reading (§2.2).
export interface PanelMarker {
  key: string; name: string; unit: string;
  category: "lipid" | "metabolic" | "cbc" | "thyroid" | "vitamin" | "other";
  default_low: number | null; default_high: number | null;
}
export const STANDARD_PANELS: PanelMarker[] = [
  // Lipid panel
  { key: "total_cholesterol", name: "Total Cholesterol", unit: "mg/dL", category: "lipid", default_low: 0, default_high: 200 },
  { key: "ldl", name: "LDL Cholesterol", unit: "mg/dL", category: "lipid", default_low: 0, default_high: 100 },
  { key: "hdl", name: "HDL Cholesterol", unit: "mg/dL", category: "lipid", default_low: 40, default_high: 200 },
  { key: "triglycerides", name: "Triglycerides", unit: "mg/dL", category: "lipid", default_low: 0, default_high: 150 },
  { key: "non_hdl", name: "Non-HDL Cholesterol", unit: "mg/dL", category: "lipid", default_low: 0, default_high: 130 },
  // Comprehensive metabolic panel
  { key: "glucose", name: "Glucose", unit: "mg/dL", category: "metabolic", default_low: 70, default_high: 99 },
  { key: "bun", name: "BUN", unit: "mg/dL", category: "metabolic", default_low: 7, default_high: 20 },
  { key: "creatinine", name: "Creatinine", unit: "mg/dL", category: "metabolic", default_low: 0.6, default_high: 1.3 },
  { key: "egfr", name: "eGFR", unit: "mL/min/1.73m2", category: "metabolic", default_low: 60, default_high: null },
  { key: "sodium", name: "Sodium", unit: "mmol/L", category: "metabolic", default_low: 135, default_high: 145 },
  { key: "potassium", name: "Potassium", unit: "mmol/L", category: "metabolic", default_low: 3.5, default_high: 5.1 },
  { key: "chloride", name: "Chloride", unit: "mmol/L", category: "metabolic", default_low: 98, default_high: 107 },
  { key: "co2", name: "CO2 (Bicarbonate)", unit: "mmol/L", category: "metabolic", default_low: 22, default_high: 29 },
  { key: "calcium", name: "Calcium", unit: "mg/dL", category: "metabolic", default_low: 8.6, default_high: 10.2 },
  { key: "albumin", name: "Albumin", unit: "g/dL", category: "metabolic", default_low: 3.5, default_high: 5.0 },
  { key: "total_protein", name: "Total Protein", unit: "g/dL", category: "metabolic", default_low: 6.0, default_high: 8.3 },
  { key: "alp", name: "Alkaline Phosphatase", unit: "U/L", category: "metabolic", default_low: 44, default_high: 147 },
  { key: "alt", name: "ALT", unit: "U/L", category: "metabolic", default_low: 7, default_high: 56 },
  { key: "ast", name: "AST", unit: "U/L", category: "metabolic", default_low: 10, default_high: 40 },
  { key: "bilirubin_total", name: "Total Bilirubin", unit: "mg/dL", category: "metabolic", default_low: 0.1, default_high: 1.2 },
  // CBC
  { key: "wbc", name: "WBC", unit: "10^3/uL", category: "cbc", default_low: 4.0, default_high: 11.0 },
  { key: "rbc", name: "RBC", unit: "10^6/uL", category: "cbc", default_low: 4.5, default_high: 5.9 },
  { key: "hemoglobin", name: "Hemoglobin", unit: "g/dL", category: "cbc", default_low: 13.5, default_high: 17.5 },
  { key: "hematocrit", name: "Hematocrit", unit: "%", category: "cbc", default_low: 41, default_high: 53 },
  { key: "platelets", name: "Platelets", unit: "10^3/uL", category: "cbc", default_low: 150, default_high: 400 },
  // Common extras
  { key: "hba1c", name: "Hemoglobin A1c", unit: "%", category: "metabolic", default_low: 0, default_high: 5.7 },
  { key: "tsh", name: "TSH", unit: "uIU/mL", category: "thyroid", default_low: 0.4, default_high: 4.0 },
  { key: "vitamin_d", name: "Vitamin D, 25-OH", unit: "ng/mL", category: "vitamin", default_low: 30, default_high: 100 },
];
