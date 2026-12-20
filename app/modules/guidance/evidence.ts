// The evidence library (docs/GUIDANCE_SPEC.md §2).
//
// This file is DATA, not logic, and it is the most important file in the
// guidance system. Every recommendation the dashboard makes comes from here,
// carries its citation, and can be argued with.
//
// Method: evidence tiers and star ratings follow the publicly documented
// InsideTracker 7-factor approach (study count, journal, recency, sample size,
// design, outcome type, effect size) — https://blog.insidetracker.com/star-rating-system
// Stars are COMPUTED from the recorded facts by `stars()` below, not typed in
// by hand, so the rating cannot drift from the evidence behind it.
//
// Liver safety uses NIH LiverTox likelihood categories:
//   A = >50 published cases   B = 12–50   C = <12   D = <3, unconvincing
//   E = no evidence of injury despite extensive use   [HD] = high dose only
// NOTE: the category measures how WELL-DOCUMENTED the signal is, not personal
// risk. Turmeric is category A at an estimated 1:10,000–1:100,000 incidence.
//   https://www.ncbi.nlm.nih.gov/books/NBK548392/
//
// Curated 2026-08-08. Sources are in each entry. Nothing here is a prescription.

export type Tier = "A" | "B" | "C" | "D" | "F";
export type Kind = "supplement" | "lifestyle" | "rx" | "diagnostic";
export type Verdict = "top" | "reasonable" | "weak" | "skip" | "avoid";
export type Design = "meta_of_metas" | "meta" | "rct" | "cohort" | "uncontrolled" | "animal" | "none";
export type Outcome = "disease" | "histology" | "biomarker" | "none";

export interface Study {
  cite: string; year: number; journal?: string; n?: number;
  design: Design; outcome: Outcome; effect: string; url: string;
  /** Set when the trial/meta was authored or funded by a party selling the thing. */
  industry?: boolean;
  /** Set when the headline result was NULL — negative evidence is still evidence. */
  negative?: boolean;
}

export interface Contra {
  /** A lab-state flag produced by safety.ts, e.g. "alt_elevated". */
  when: string;
  severity: "avoid" | "caution";
  why: string;
}

/**
 * What to actually buy. Added 2026-09-24 after the owner's feedback that
 * "take taurine 1.5–3 g/day" doesn't help: "I need to know what brand, where to
 * get it, how much does it cost per month, and whatever else I need to know."
 *
 * Prices were read off live walmart.com product pages on 2026-09-06 and WILL
 * drift; `checked` is shown next to every price so it never looks current when
 * it isn't. Products are single-ingredient on purpose — combination products are
 * where the liver-toxic additives (turmeric, green tea extract, ashwagandha) hide.
 */
export interface Buy {
  product: string;
  where: string;
  url: string;
  price: number;           // bottle price, USD
  perMonth: number;        // at the dose below
  howMuch: string;         // what a day looks like, in plain words
  lasts: string;
  certified: string | null; // independent testing (USP / NSF / Informed Choice) or null
  tips: string[];
  checked: string;          // date the price was read
}

export interface Intervention {
  id: string;
  name: string;
  kind: Kind;
  /** Marker keys this plausibly moves — matched against the bloodwork module. */
  targets: string[];
  tier: Tier;
  dose: string;
  /** Weeks before a retest could show anything. Drives the review date. */
  weeksToEffect: number | null;
  best: Study;
  /** LiverTox likelihood category, or null when the compound has no entry. */
  livertox: string | null;
  liverNote?: string;
  cautions: string[];
  contraindications: Contra[];
  verdict: Verdict;
  /** True when this is a physician's decision, not something to self-start. */
  physicianOnly?: boolean;
  note?: string;
  buy?: Buy;
}

const PRICED = "2026-09-06";

/** Shopping details, kept apart from the evidence so each can be updated alone. */
export const BUY: Record<string, Buy> = {
  omega3: {
    product: 'Nature Made Omega-3 Fish Oil 1200 mg "One Per Day", 290 count',
    where: "Walmart", url: "https://www.walmart.com/ip/846686124",
    price: 36.98, perMonth: 19.13, howMuch: "5 softgels a day, with a meal", lasts: "about 2 months",
    certified: "USP Verified",
    tips: [
      'The bottle MUST say "One Per Day". Plain Nature Made 1200 mg has about half the omega-3 — you\'d need ten a day.',
      "Never buy a fish oil with turmeric added — Walmart sells several, and turmeric is hard on the liver.",
      "5 a day is more than the label's own limit. It's the dose used for triglycerides at your level — check it with your doctor first; there's a prescription version insurance may cover.",
    ],
    checked: PRICED,
  },
  creatine: {
    product: "Optimum Nutrition Micronized Creatine Powder, Unflavored, 120 servings",
    where: "Walmart", url: "https://www.walmart.com/ip/17235784",
    price: 27.99, perMonth: 7.0, howMuch: "1 scoop (5 g) stirred into your coffee", lasts: "about 4 months",
    certified: "Informed Choice tested",
    tips: [
      "Unflavored has no real taste. Drink it soon after stirring rather than letting it sit in a hot mug.",
      "Expect 2–4 lb of water weight in the first two weeks. It is not fat.",
      "It raises creatinine on blood tests, which can look like a kidney problem. Tell whoever orders your labs you take it.",
    ],
    checked: PRICED,
  },
  taurine: {
    product: "Nutricost Taurine Powder, 250 g (comes with a 2 g scoop)",
    where: "Walmart", url: "https://www.walmart.com/ip/5158161688",
    price: 12.95, perMonth: 4.66, howMuch: "1½ scoops (3 g) in your coffee", lasts: "about 3 months",
    certified: null,
    tips: [
      "Faintly salty on its own; disappears in coffee.",
      "Cheaper option: Vitamatic Taurine Powder 250 g, $9.99 — but no third-party testing claim.",
    ],
    checked: PRICED,
  },
  magnesium: {
    product: "Spring Valley Magnesium Glycinate, 120 count",
    where: "Walmart", url: "https://www.walmart.com/ip/17115360229",
    price: 9.88, perMonth: 7.41, howMuch: "3 capsules at night", lasts: "about 40 days",
    certified: null,
    tips: [
      "Each capsule is 100 mg — the '200 mg' on the label is per TWO capsules.",
      "Glycinate, not oxide. The cheap 400 mg oxide tablets are barely absorbed.",
      "If Nature Made Magnesium Glycinate is on sale (it was $9.86, normally $21.99), buy that instead — it's USP Verified.",
      "It's here for A1c. Don't expect much for sleep.",
    ],
    checked: PRICED,
  },
  probiotics: {
    product: "Physician's Choice 60 Billion Probiotic, 60 count",
    where: "Walmart", url: "https://www.walmart.com/ip/160197969",
    price: 38.97, perMonth: 19.49, howMuch: "1 capsule a day with food", lasts: "2 months",
    certified: null,
    tips: [
      "Most expensive and weakest-evidence of the set. If you cut one thing, cut this.",
      "Gas and bloating for the first week is normal.",
    ],
    checked: PRICED,
  },
};

// Attach shopping details to their library entries.
export function withBuy(iv: Intervention): Intervention {
  return BUY[iv.id] ? { ...iv, buy: BUY[iv.id] } : iv;
}

/**
 * The stack agreed with the owner on 2026-09-06: creatine + taurine in coffee,
 * omega-3 softgels, magnesium at night. Probiotic deliberately left out.
 */
export const MY_STACK = ["omega3", "creatine", "taurine", "magnesium"];

export function stackCost(ids: string[] = MY_STACK): { perMonth: number; firstOrder: number; pillsPerDay: number } {
  const items = ids.map(id => BUY[id]).filter(Boolean);
  const pills = { omega3: 5, creatine: 0, taurine: 0, magnesium: 3, probiotics: 1 } as Record<string, number>;
  return {
    perMonth: Math.round(items.reduce((a, b) => a + b.perMonth, 0) * 100) / 100,
    firstOrder: Math.round(items.reduce((a, b) => a + b.price, 0) * 100) / 100,
    pillsPerDay: ids.reduce((a, id) => a + (pills[id] ?? 0), 0),
  };
}

/* ------------------------------------------------------------- star rating -- */

const DESIGN_PTS: Record<Design, number> = {
  meta_of_metas: 30, meta: 26, rct: 20, cohort: 10, uncontrolled: 3, animal: 1, none: 0,
};
const OUTCOME_PTS: Record<Outcome, number> = { disease: 20, histology: 16, biomarker: 10, none: 0 };
const TIER_PTS: Record<Tier, number> = { A: 30, B: 22, C: 12, D: 4, F: 0 };

/**
 * 1–5 stars from the recorded facts. Deliberately mechanical: change the study
 * and the rating changes; you cannot hand-wave a weak thing into 4 stars.
 * A study explicitly marked `negative` is capped at 1 star regardless of how
 * good the trial was — a well-run trial showing no effect is strong evidence
 * OF NO EFFECT, and must not be presented as a strong recommendation.
 */
export function stars(iv: Intervention, thisYear = new Date().getFullYear()): number {
  const s = iv.best;
  if (s.negative) return 1;
  let p = TIER_PTS[iv.tier] + DESIGN_PTS[s.design] + OUTCOME_PTS[s.outcome];
  if (s.n != null) p += s.n >= 5000 ? 12 : s.n >= 1000 ? 8 : s.n >= 300 ? 5 : s.n >= 100 ? 2 : 0;
  const age = thisYear - s.year;
  p += age <= 5 ? 6 : age <= 10 ? 4 : age <= 20 ? 2 : 0;
  if (s.industry) p -= 6;              // ceiling estimate, not a neutral one
  if (iv.verdict === "avoid") p -= 10;
  return Math.max(1, Math.min(5, Math.round(p / 20)));
}

export function tierLabel(t: Tier): string {
  return t === "A" ? "Strong — repeated human trials"
    : t === "B" ? "Good — at least one solid human trial"
    : t === "C" ? "Mixed or small human trials"
    : t === "D" ? "Animal or mechanism only"
    : "No credible human evidence";
}

/* ------------------------------------------------------------------ library -- */

export const LIBRARY: Intervention[] = [
  /* ---------------- lifestyle: the things that actually move the cluster ---- */
  {
    id: "weight_loss", name: "Keep losing weight", kind: "lifestyle",
    targets: ["triglycerides", "hba1c", "alt", "hs_crp", "testosterone"],
    tier: "A", dose: "Aim ≥10% of starting weight, then 15%", weeksToEffect: 8,
    best: {
      cite: "Diabetes Prevention Program (DPP)", year: 2002, journal: "NEJM", n: 3234,
      design: "rct", outcome: "disease",
      effect: "7% weight loss + 150 min/wk exercise cut progression to diabetes by 58% — better than metformin's 31%",
      url: "https://pubmed.ncbi.nlm.nih.gov/11832527/",
    },
    livertox: null,
    cautions: [
      "Protect protein (1.2–1.6 g/kg) on a steep deficit — you are on 1,800 kcal",
      "Rapid loss can transiently RAISE ALT; don't misread a mid-deficit liver panel",
    ],
    contraindications: [],
    verdict: "top",
    note: "The only intervention with direct evidence on all five of your flagged markers, and the mechanism most of the others work through. Vilar-Gomez (paired biopsies, n=293): ≥10% loss resolved fatty liver disease in 90% and reversed scarring in 45%. Look AHEAD: 8.5% loss → liver fat −50.8%, HbA1c −0.7%. Around 10% loss raises testosterone about +84 ng/dL. hs-CRP falls roughly 0.13 mg/L per kg.",
  },
  {
    id: "fib4_and_osa", name: "Get a fibrosis score and an OSA screen", kind: "diagnostic",
    targets: ["alt", "ast", "testosterone", "hba1c"],
    tier: "A", dose: "FIB-4 needs a platelet count; OSA needs a sleep study referral", weeksToEffect: null,
    best: {
      cite: "AASLD Practice Guidance on MASLD", year: 2023, journal: "Hepatology",
      design: "meta", outcome: "disease",
      effect: "Fibrosis stage gates every treatment decision, including drug eligibility",
      url: "https://www.aasld.org/practice-guidelines",
    },
    livertox: null,
    cautions: ["This is a conversation with your doctor, not something to self-order"],
    contraindications: [],
    verdict: "top",
    note: "Not a treatment, but worth more than anything below it. FIB-4 is computed from AST, ALT, platelets and age — you already have three of the four. Sleep apnea is likely given a large waist and low testosterone, and it hits testosterone, A1c and liver at the same time.",
  },
  {
    id: "aerobic", name: "Aerobic exercise, 150 min/week", kind: "lifestyle",
    targets: ["alt", "triglycerides", "hba1c"],
    tier: "A", dose: "≥750 MET-min/wk — 150 min moderate or 75 min vigorous", weeksToEffect: 8,
    best: {
      cite: "Stine et al., meta-analysis of exercise RCTs", year: 2023,
      journal: "Am J Gastroenterology", n: 551, design: "meta", outcome: "biomarker",
      effect: "Liver fat −26.4% relative with only 2.8% weight loss; OR 3.51 for ≥30% reduction",
      url: "https://pubmed.ncbi.nlm.nih.gov/36705333/",
    },
    livertox: null,
    cautions: [
      "The 750 MET-min threshold is real — below it the effect is not reliably shown",
      "Former smoker in your 40s: clear vigorous work with your doctor first",
      "No hard exercise in the 24 h before a lipid draw",
    ],
    contraindications: [],
    verdict: "top",
    note: "The only intervention proven to cut liver fat independently of weight loss.",
  },
  {
    id: "no_alcohol", name: "Cut alcohol out", kind: "lifestyle",
    targets: ["alt", "triglycerides"],
    tier: "B", dose: "Abstinence — no established safe individual dose", weeksToEffect: 2,
    best: {
      cite: "Ajmera et al., paired-biopsy analysis", year: 2018,
      journal: "Clin Gastroenterol Hepatol", n: 285, design: "cohort", outcome: "histology",
      effect: "Even ≤2 drinks/day → less steatosis improvement and lower odds of NASH resolution vs abstainers",
      url: "https://pubmed.ncbi.nlm.nih.gov/29378307/",
    },
    livertox: null,
    cautions: [],
    contraindications: [],
    verdict: "top",
    note: "If you drink at all, this is the fastest and cheapest mover of both ALT and triglycerides. Obesity and alcohol are synergistic for liver damage, so it counts double for you.",
  },
  {
    id: "cut_sugar", name: "Cut added sugar and fructose hard", kind: "lifestyle",
    targets: ["triglycerides", "alt", "hba1c"],
    tier: "B", dose: "<13–22 g added sugar/day at 1,800 kcal. Sugary drinks and juice first", weeksToEffect: 3,
    best: {
      cite: "Schwarz et al., isocaloric fructose restriction", year: 2017,
      journal: "Gastroenterology", design: "rct", outcome: "biomarker",
      effect: "Hepatic de novo lipogenesis AUC 68% → 26% with calories held constant",
      url: "https://pubmed.ncbi.nlm.nih.gov/28579536/",
    },
    livertox: null,
    cautions: ["The cleanest isocaloric trials were in adolescents — this is extrapolation", "Don't swap sugar for saturated fat"],
    contraindications: [],
    verdict: "top",
    note: "The best single dietary lever for triglycerides specifically, and it works even when calories don't change — which is why it's separate from the calorie target.",
  },
  {
    id: "mediterranean", name: "Mediterranean eating pattern", kind: "lifestyle",
    targets: ["alt", "triglycerides", "hs_crp"],
    tier: "B", dose: "Olive oil, ≥2 veg + 2 fruit/day, ≥3 legume + 3 seafood/week, 28 g walnuts", weeksToEffect: 6,
    best: {
      cite: "DIRECT PLUS trial", year: 2021, journal: "Gut", n: 294, design: "rct", outcome: "biomarker",
      effect: "Intrahepatic fat −38.9% (green-MED) / −19.6% (MED) vs −12.2% control, at similar weight loss",
      url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8515100/",
    },
    livertox: null,
    cautions: ["Calorie-dense — substitute, don't add (28 g walnuts is 185 kcal)", "Ignore the wine part"],
    contraindications: [],
    verdict: "reasonable",
  },
  {
    id: "soluble_fiber", name: "Viscous soluble fibre", kind: "lifestyle",
    targets: ["hba1c"],
    tier: "B", dose: "≥13 g/day viscous fibre; 25–35 g total. Ramp over 2–4 weeks", weeksToEffect: 12,
    best: {
      cite: "Jovanovski et al., meta-analysis", year: 2019, journal: "Diabetes Care", n: 1394,
      design: "meta", outcome: "biomarker", effect: "HbA1c −0.58% absolute at median 13.1 g/day",
      url: "https://diabetesjournals.org/care/article-abstract/42/5/755/40520/",
    },
    livertox: null,
    cautions: ["Effect sizes come from diabetic populations — expect meaningfully less at a moderately raised A1c", "Does not move triglycerides"],
    contraindications: [],
    verdict: "reasonable",
  },
  {
    id: "resistance", name: "Resistance training 2–3×/week", kind: "lifestyle",
    targets: ["hba1c"],
    tier: "B", dose: "6–10 compound lifts, 2–4 sets of 6–12, progressive", weeksToEffect: 8,
    best: {
      cite: "Network meta-analysis of exercise modalities in NAFLD", year: 2024,
      journal: "Scientific Reports", n: 2070, design: "meta", outcome: "biomarker",
      effect: "Comparable to aerobic for intrahepatic fat; aerobic favoured for liver fat specifically",
      url: "https://www.nature.com/articles/s41598-024-51470-4",
    },
    livertox: null,
    cautions: ["Low testosterone blunts muscle gain — slow progress isn't slacking", "The scale will under-report your progress"],
    contraindications: [],
    verdict: "reasonable",
    note: "The main reason to do this is protecting lean mass against an 1,800 kcal deficit in your 40s.",
  },
  {
    id: "sleep", name: "Sleep 7–9 hours, consistently", kind: "lifestyle",
    targets: ["hba1c", "testosterone"],
    tier: "B", dose: "7–9 h, regular schedule", weeksToEffect: 2,
    best: {
      cite: "Sleep restriction crossover RCT", year: 2023, design: "rct", outcome: "biomarker",
      effect: "Insulin-stimulated glucose infusion fell 20% under restriction",
      url: "https://pubmed.ncbi.nlm.nih.gov/36998155/",
    },
    livertox: null,
    cautions: ["The sleep→liver link is weak: a 2025 meta of 836,117 people found no difference in NAFLD by sleep duration"],
    contraindications: [],
    verdict: "reasonable",
  },
  {
    id: "coffee", name: "Black coffee, 3+ cups a day", kind: "lifestyle",
    targets: ["alt"],
    tier: "C", dose: "≥3 cups/day, black", weeksToEffect: null,
    best: {
      cite: "Hayat et al., meta-analysis of observational studies", year: 2021,
      journal: "Ann Hepatol", design: "meta", outcome: "disease",
      effect: "NAFLD RR 0.77, fibrosis RR 0.68 — but observational only",
      url: "https://www.sciencedirect.com/science/article/pii/S1665268120301691",
    },
    livertox: null,
    cautions: ["Mendelian randomisation finds NO causal relationship", "Conflicts with sleep if taken after noon"],
    contraindications: [],
    verdict: "weak",
    note: "Free and safe, so no reason not to. But don't credit it if your ALT falls while you're also losing weight — there are no trials with liver endpoints at all.",
  },
  {
    id: "trE", name: "Intermittent fasting / time-restricted eating", kind: "lifestyle",
    targets: ["hba1c", "triglycerides"],
    tier: "B", dose: "8-hour eating window", weeksToEffect: null,
    best: {
      cite: "TREATY-FLD randomised trial in NAFLD", year: 2023, journal: "JAMA Netw Open", n: 88,
      design: "rct", outcome: "biomarker", negative: true,
      effect: "Intrahepatic triglyceride −6.9% (TRE) vs −7.9% (plain calorie restriction) — no difference",
      url: "https://jamanetwork.com/journals/jamanetworkopen/fullarticle/2802553",
    },
    livertox: null,
    cautions: ["The TREAT trial found MORE lean mass lost on time-restricted eating"],
    contraindications: [],
    verdict: "skip",
    note: "Three head-to-head trials, all null. The calorie deficit is the active ingredient, and you're already succeeding at that. Adding this risks lean mass for no extra benefit.",
  },

  /* --------------------------------- supplements worth considering --------- */
  {
    id: "omega3", name: "Omega-3 (EPA+DHA)", kind: "supplement",
    targets: ["triglycerides", "hs_crp"],
    tier: "B", dose: "3–4 g/day of EPA+DHA — read the label, that's ~10 standard softgels", weeksToEffect: 10,
    best: {
      cite: "STRENGTH trial", year: 2020, journal: "JAMA", n: 13078, design: "rct", outcome: "biomarker",
      effect: "Triglycerides −19%, hs-CRP −20% — but cardiovascular events unchanged (HR 0.99)",
      url: "https://pubmed.ncbi.nlm.nih.gov/33190147/",
    },
    livertox: "E", liverNote: "No evidence of liver injury despite extensive use",
    cautions: ["Atrial fibrillation signal above 1 g/day", "Lowers the number, but has NOT been shown to prevent heart attacks"],
    contraindications: [],
    verdict: "reasonable",
    note: "The only supplement with a real, guideline-endorsed effect on your worst lipid number.",
  },
  {
    id: "probiotics", name: "Multi-strain probiotic", kind: "supplement",
    targets: ["alt"],
    tier: "B", dose: "Lactobacillus + Bifidobacterium blend, 10⁹–10¹¹ CFU/day", weeksToEffect: 10,
    best: {
      cite: "Musazadeh et al., umbrella review of 10 meta-analyses", year: 2022,
      journal: "Front Nutr", n: 5162, design: "meta_of_metas", outcome: "biomarker",
      effect: "ALT −10.54 IU/L",
      url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC9169800/",
    },
    livertox: null, liverNote: "No hepatotoxicity signal",
    cautions: ['"Probiotics" is not one intervention — strains differ enormously and results may not transfer'],
    contraindications: [],
    verdict: "reasonable",
    note: "The largest ALT effect among the liver-safe options.",
  },
  {
    id: "taurine", name: "Taurine", kind: "supplement",
    targets: ["triglycerides", "glucose"],
    tier: "B", dose: "1.5–3 g/day", weeksToEffect: 10,
    best: {
      cite: "Tzang et al., meta-analysis", year: 2024, journal: "Nutrition & Diabetes", n: 1024,
      design: "meta", outcome: "biomarker",
      effect: "Triglycerides −18.3 mg/dL, fasting glucose −5.9 mg/dL, no significant adverse events",
      url: "https://www.nature.com/articles/s41387-024-00289-z",
    },
    livertox: null,
    cautions: ["The anti-ageing claims you'll hear are mouse studies — ignore those; the triglyceride data is human"],
    contraindications: [],
    verdict: "reasonable",
  },
  {
    id: "magnesium", name: "Magnesium", kind: "supplement",
    targets: ["hba1c"],
    tier: "B", dose: "250–500 mg elemental — glycinate or citrate, not oxide", weeksToEffect: 16,
    best: {
      cite: "Asbaghi et al., dose-response meta-analysis", year: 2022, journal: "Br J Nutr",
      design: "meta", outcome: "biomarker", effect: "HbA1c −0.73% at 500 mg/day",
      url: "https://www.cambridge.org/core/journals/british-journal-of-nutrition/article/85EA84650EECED4F6C4677A98CB53890",
    },
    livertox: null,
    cautions: ["Takes at least 16 weeks", "The testosterone claim traces to one unblinded study of 30 athletes — ignore it"],
    contraindications: [],
    verdict: "reasonable",
  },
  {
    id: "creatine", name: "Creatine monohydrate", kind: "supplement",
    targets: [],
    tier: "A", dose: "3–5 g/day monohydrate, no loading phase", weeksToEffect: 4,
    best: {
      cite: "ISSN Position Stand on creatine", year: 2017, journal: "JISSN",
      design: "meta", outcome: "biomarker", effect: "Reliable gains in lean mass and strength",
      url: "https://jissn.biomedcentral.com/articles/10.1186/s12970-017-0173-z",
    },
    livertox: null, liverNote: "No liver signal; 21-month data show no enzyme change",
    cautions: [
      "IMPORTANT: creatine raises serum creatinine, which mechanically lowers your calculated eGFR with no actual kidney damage — tell your doctor before any kidney panel or you may get a false CKD workup",
      "Does not raise testosterone",
    ],
    contraindications: [],
    verdict: "reasonable",
    note: "Not a marker mover. It's here to protect lean mass while you're in a deficit in your 40s with low testosterone.",
  },
  {
    id: "ala", name: "Alpha-lipoic acid", kind: "supplement",
    targets: ["hs_crp", "hba1c", "triglycerides"],
    tier: "B", dose: "600 mg/day fasted", weeksToEffect: 10,
    best: {
      cite: "Dose-response meta-analysis", year: 2022, design: "meta", outcome: "biomarker",
      effect: "HbA1c −0.32% per 500 mg/day — the authors themselves call it 'not clinically important'",
      url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC9578061/",
    },
    livertox: "E",
    cautions: ["Lowers glucose — stacking with other glucose-lowering things needs care"],
    contraindications: [],
    verdict: "weak",
  },
  {
    id: "vitamin_d", name: "Vitamin D3", kind: "supplement",
    targets: [],
    tier: "A", dose: "2,000–4,000 IU/day — but only if a test shows you're low", weeksToEffect: 10,
    best: {
      cite: "Lerchbaum et al., RCT in men with low testosterone and low vitamin D", year: 2019,
      journal: "Eur J Nutr", n: 100, design: "rct", outcome: "biomarker", negative: true,
      effect: "No effect on total testosterone, free testosterone, SHBG, LH or FSH",
      url: "https://doi.org/10.1007/s00394-018-1858-z",
    },
    livertox: "E",
    cautions: ["The D2d trial (n=2,423) found no reduction in progression to diabetes", "No ALT effect in NAFLD trials"],
    contraindications: [],
    verdict: "weak",
    note: "Correct a genuine deficiency, but expect nothing for your testosterone, A1c or liver. This is on the ask-next list to be measured first.",
  },
  {
    id: "berberine", name: "Berberine", kind: "supplement",
    targets: ["hba1c", "triglycerides"],
    tier: "C", dose: "500 mg two or three times daily with meals", weeksToEffect: 12,
    best: {
      cite: "Meta-analysis of berberine trials", year: 2025, design: "meta", outcome: "biomarker",
      effect: "Triglycerides −32.5 mg/dL, LDL −19 mg/dL",
      url: "https://pubmed.ncbi.nlm.nih.gov/40740996/",
    },
    livertox: "E",
    cautions: [
      "The evidence base is compromised: the trials are almost all from one region, methodological quality is rated low, and there is no Western registered trial",
      "Meaningful drug interactions — check anything else you take",
    ],
    contraindications: [],
    verdict: "weak",
  },
  {
    id: "milk_thistle", name: "Milk thistle (silymarin)", kind: "supplement",
    targets: ["alt"],
    tier: "C", dose: "140 mg three times daily", weeksToEffect: 12,
    best: {
      cite: "Zhong et al., meta-analysis", year: 2017, journal: "Medicine", n: 587,
      design: "meta", outcome: "biomarker", effect: "ALT −9.16 IU/L",
      url: "https://pubmed.ncbi.nlm.nih.gov/29245314/",
    },
    livertox: "E",
    cautions: ["The one trial that looked at actual liver tissue rather than enzymes FAILED — this may lower the number without changing the liver"],
    contraindications: [],
    verdict: "weak",
  },

  /* ------------------------------------- avoid, given raised ALT --------------- */
  {
    id: "ashwagandha", name: "Ashwagandha", kind: "supplement",
    targets: ["testosterone"],
    tier: "C", dose: "300–600 mg/day", weeksToEffect: 8,
    best: {
      cite: "Lopresti et al., crossover RCT in overweight men 40–70", year: 2019, n: 57,
      design: "rct", outcome: "biomarker", industry: true,
      effect: "Testosterone +14.7% vs placebo — but no improvement in fatigue, vigour or sexual wellbeing",
      url: "https://journals.sagepub.com/doi/full/10.1177/1557988319835985",
    },
    livertox: "B",
    liverNote: "LiverTox category B — a likely cause of clinically apparent liver injury. Injury typically appears 2–12 weeks in, with jaundice and itching. Fatal cases and emergency transplants have been reported, particularly in people with pre-existing liver disease.",
    cautions: ["The supportive literature is dominated by extract manufacturers"],
    contraindications: [{
      when: "alt_elevated", severity: "avoid",
      why: "Your ALT is already high. The reported deaths cluster in exactly this group, and the offered upside is a manufacturer-funded 15% testosterone bump that produced no symptom improvement even in the sponsor's own trial.",
    }],
    verdict: "avoid",
  },
  {
    id: "niacin", name: "Niacin at lipid doses", kind: "supplement",
    targets: ["triglycerides"],
    tier: "A", dose: "1–2 g/day (this is the dose that causes the problem)", weeksToEffect: 6,
    best: {
      cite: "HPS2-THRIVE", year: 2014, journal: "NEJM", n: 25673, design: "rct", outcome: "disease", negative: true,
      effect: "No reduction in cardiovascular events; 13 extra new diabetes cases per 1,000",
      url: "https://www.nejm.org/doi/full/10.1056/NEJMoa1300955",
    },
    livertox: "A",
    liverNote: "LiverTox category A at high dose. Above 500 mg/day it raises liver enzymes in up to 20% of people, and in some cases causes acute liver failure requiring transplant. In one head-to-head trial, 12 of 23 people on sustained-release niacin exceeded 3× the upper limit; 0 of 23 on immediate-release did.",
    cautions: ["Sustained-release OTC niacin is the most dangerous form and is not approved for treating cholesterol"],
    contraindications: [
      { when: "alt_elevated", severity: "avoid", why: "Category A liver toxin at the doses used for triglycerides, and your ALT is already high." },
      { when: "prediabetes", severity: "avoid", why: "It raises blood sugar. HPS2-THRIVE found 13 extra diabetes cases per 1,000 — a direct hit when A1c is already in the prediabetes range." },
    ],
    verdict: "avoid",
    note: "Two huge trials showed it moves the number and prevents nothing.",
  },
  {
    id: "red_yeast_rice", name: "Red yeast rice", kind: "supplement",
    targets: ["ldl"],
    tier: "B", dose: "1,200–4,800 mg/day", weeksToEffect: 7,
    best: {
      cite: "Gerards et al., meta-analysis", year: 2015, journal: "Atherosclerosis", n: 6663,
      design: "meta", outcome: "biomarker", effect: "LDL −39.4 mg/dL — the paper's own title says safety is uncertain",
      url: "https://pubmed.ncbi.nlm.nih.gov/25897793/",
    },
    livertox: "C",
    liverNote: "LiverTox category C. The indexed case is a patient starting at ALT 47 who reached ALT 1,185 with jaundice at seven weeks — a close parallel to your baseline.",
    cautions: ["Dose is unknowable: US products tested between 0.1 and 10.1 mg of active per capsule, and 4 of 12 contained a kidney toxin"],
    contraindications: [
      { when: "alt_elevated", severity: "avoid", why: "Documented liver injury, and the case report starts from a baseline close to yours." },
      { when: "ldl_optimal", severity: "avoid", why: "Your LDL is already optimal. There is nothing to gain here." },
    ],
    verdict: "avoid",
  },
  {
    id: "green_tea_extract", name: "Green tea extract (EGCG)", kind: "supplement",
    targets: ["alt"],
    tier: "C", dose: "n/a", weeksToEffect: 12,
    best: {
      cite: "Mahmoodi et al., meta-analysis of 15 RCTs", year: 2020, journal: "Phytother Res",
      design: "meta", outcome: "biomarker", negative: true,
      effect: "ALT effect null (p=0.19); enzymes rose slightly in healthy subjects",
      url: "https://pubmed.ncbi.nlm.nih.gov/32067271/",
    },
    livertox: "A",
    liverNote: "LiverTox category A, over 100 published cases including acute liver failure, transplant and death. The injury is idiosyncratic — there is no dose known to be safe.",
    cautions: [
      "WATCH THE LABEL: EGCG is concentrated in over-the-counter fat-burner and weight-loss products. You are actively losing weight and likely to run into these.",
      "Brewed green tea is NOT the problem — LiverTox notes drinking tea is not associated with injury.",
    ],
    contraindications: [{ when: "alt_elevated", severity: "avoid", why: "Category A liver toxin with no safe dose identified, and the meta-analysis says it doesn't even work." }],
    verdict: "avoid",
  },
  {
    id: "curcumin", name: "Curcumin / turmeric supplements", kind: "supplement",
    targets: ["alt", "hs_crp"],
    tier: "B", dose: "500 mg with piperine, or phytosomal", weeksToEffect: 10,
    best: {
      cite: "Meta-analysis of 14 studies", year: 2025, design: "meta", outcome: "biomarker",
      effect: "ALT −8.72 IU/L, but I²=94% — the trials badly disagree with each other",
      url: "https://pubmed.ncbi.nlm.nih.gov/39803230/",
    },
    livertox: "A",
    liverNote: "LiverTox category A. Turmeric is now the most common cause of clearly identified herbal liver injury in the United States. Injury is idiosyncratic and not dose-predictable; a genetic marker (HLA-B*35:01) is found in over 70% of cases.",
    cautions: [
      "Absolute risk is low (roughly 1 in 10,000 to 1 in 100,000)",
      "Turmeric as a cooking spice is not the issue — concentrated, high-absorption supplements are",
    ],
    contraindications: [{ when: "alt_elevated", severity: "caution", why: "The formulations that work are the ones implicated in injury, and the expected gain is ~9 IU/L from trials that disagree wildly. Not worth the monitoring confusion while your ALT is being watched." }],
    verdict: "avoid",
  },

  /* ------------------------------------------- tested and failed ----------- */
  {
    id: "nmn", name: "NMN / NR (nicotinamide riboside)", kind: "supplement",
    targets: [],
    tier: "D", dose: "250–2,000 mg/day", weeksToEffect: null,
    best: {
      cite: "Dollerup et al., RCT in obese insulin-resistant men", year: 2018, journal: "AJCN",
      design: "rct", outcome: "biomarker", negative: true,
      effect: "2,000 mg/day for 12 weeks — no improvement in insulin sensitivity, glucose metabolism or body composition",
      url: "https://pubmed.ncbi.nlm.nih.gov/29992272/",
    },
    livertox: null,
    cautions: ["A 2024 meta-analysis of 8 NMN trials was null on glucose, insulin, HbA1c and lipids"],
    contraindications: [],
    verdict: "skip",
    note: "This is the one from the Sinclair podcast. It has been tested in men with almost exactly your metabolic picture and did nothing. The impressive results are in mice.",
  },
  {
    id: "resveratrol", name: "Resveratrol", kind: "supplement",
    targets: ["alt"],
    tier: "C", dose: "150–3,000 mg/day", weeksToEffect: null,
    best: {
      cite: "Meta-analysis of 5 NAFLD RCTs", year: 2021, n: 216, design: "meta", outcome: "biomarker", negative: true,
      effect: "ALT −2.48 IU/L, p=0.62 — no effect. Higher doses were no better.",
      url: "https://pubmed.ncbi.nlm.nih.gov/33271299/",
    },
    livertox: "E",
    cautions: [],
    contraindications: [],
    verdict: "skip",
    note: "Properly tested and failed. That's negative evidence, not missing evidence — a meaningful difference.",
  },
  {
    id: "chromium", name: "Chromium picolinate", kind: "supplement",
    targets: ["hba1c"],
    tier: "F", dose: "200–1,000 mcg/day", weeksToEffect: null,
    best: {
      cite: "RCT in metabolic syndrome with impaired glucose tolerance", year: 2018,
      design: "rct", outcome: "biomarker", negative: true,
      effect: "Null on glucose, HbA1c, waist, blood pressure and lipids — in exactly your phenotype",
      url: "https://ods.od.nih.gov/factsheets/Chromium-HealthProfessional/",
    },
    livertox: null,
    liverNote: "Case reports of kidney injury, one with transient liver necrosis",
    cautions: ["The American Diabetes Association cannot recommend it"],
    contraindications: [],
    verdict: "skip",
  },
  {
    id: "boron", name: "Boron", kind: "supplement",
    targets: ["testosterone"],
    tier: "D", dose: "10 mg/day", weeksToEffect: null,
    best: {
      cite: "Naghii et al., uncontrolled pilot", year: 2011, n: 8, design: "uncontrolled", outcome: "biomarker",
      effect: "Free testosterone +28% — 8 men, no control group, no blinding, one week",
      url: "https://www.sciencedirect.com/science/article/abs/pii/S0946672X10001148",
    },
    livertox: null,
    cautions: ["The only controlled trial (n=19, 7 weeks) was null"],
    contraindications: [],
    verdict: "skip",
    note: "Every claim you'll read online traces back to that one 8-person study. Harmless, but unsupported.",
  },
  {
    id: "zinc", name: "Zinc", kind: "supplement",
    targets: ["hba1c", "testosterone"],
    tier: "C", dose: "20–40 mg/day elemental", weeksToEffect: 10,
    best: {
      cite: "Meta-analyses in type 2 diabetes", year: 2019, design: "meta", outcome: "biomarker",
      effect: "HbA1c −0.43 to −0.52% — but mostly in zinc-deficient populations",
      url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6456233/",
    },
    livertox: "E",
    cautions: ["Raises testosterone only if you're actually deficient", "Above 25 mg/day long term causes copper deficiency"],
    contraindications: [],
    verdict: "weak",
  },
  {
    id: "myo_inositol", name: "Myo-inositol", kind: "supplement",
    targets: ["hba1c", "alt"],
    tier: "D", dose: "2–4 g/day", weeksToEffect: null,
    best: {
      cite: "NAFLD RCT", year: 2023, journal: "Front Nutr", n: 48, design: "rct", outcome: "biomarker", negative: true,
      effect: "No significant difference in liver enzymes",
      url: "https://www.frontiersin.org/journals/nutrition/articles/10.3389/fnut.2023.1092544/full",
    },
    livertox: null,
    cautions: ["Essentially all the positive evidence is in women with PCOS — there is no adequate trial in men"],
    contraindications: [],
    verdict: "skip",
  },

  /* -------------------------------------------------- physician territory -- */
  {
    id: "icosapent", name: "Icosapent ethyl (prescription)", kind: "rx",
    targets: ["triglycerides"],
    tier: "A", dose: "2 g twice daily — prescription only", weeksToEffect: 12,
    best: {
      cite: "REDUCE-IT", year: 2019, journal: "NEJM", n: 8179, design: "rct", outcome: "disease",
      effect: "Cardiovascular events 17.2% vs 22.0% (HR 0.75); triglycerides −33.5 mg/dL",
      url: "https://www.nejm.org/doi/full/10.1056/NEJMoa1812792",
    },
    livertox: "E",
    cautions: ["You may not meet the label — it requires diabetes or known heart disease, and you have neither", "The mineral-oil placebo controversy is unresolved"],
    contraindications: [],
    verdict: "reasonable", physicianOnly: true,
  },
  {
    id: "glp1", name: "GLP-1 medication (semaglutide etc.)", kind: "rx",
    targets: ["triglycerides", "hba1c", "alt", "hs_crp", "testosterone"],
    tier: "A", dose: "Prescription only — dosing is your doctor's decision", weeksToEffect: 24,
    best: {
      cite: "ESSENCE trial, biopsy-defined MASH", year: 2025, journal: "NEJM", n: 1197,
      design: "rct", outcome: "histology",
      effect: "MASH resolution 62.9% vs 34.3%; fibrosis improvement 37% vs 22%; weight −10.5%",
      url: "https://pubmed.ncbi.nlm.nih.gov/40305708/",
    },
    livertox: null,
    cautions: [
      "FDA-approved for fatty liver disease with moderate-to-advanced scarring as of August 2025 — eligibility depends on a fibrosis stage you don't have yet",
      "Rare sudden-vision-loss signal (NAION) has been raised; absolute risk appears low",
    ],
    contraindications: [],
    verdict: "reasonable", physicianOnly: true,
    note: "Listed so you know it exists and what the evidence actually is. Whether it's right for you depends on the fibrosis score, which is why that's near the top of the list.",
  },
];

export const byId = (id: string): Intervention | undefined => LIBRARY.find(i => i.id === id);

/** Everything that plausibly targets a given marker, best evidence first. */
export function forMarker(marker: string): Intervention[] {
  return LIBRARY.filter(i => i.targets.includes(marker)).sort((a, b) => stars(b) - stars(a));
}

/** Loose text match for the "I heard this on a podcast" box. */
export function search(q: string): Intervention[] {
  const s = q.toLowerCase().trim();
  if (!s) return [];
  const words = s.split(/[^a-z0-9]+/).filter(w => w.length > 2);
  return LIBRARY.filter(i => {
    const hay = `${i.id} ${i.name} ${i.note ?? ""}`.toLowerCase();
    return hay.includes(s) || words.some(w => hay.includes(w));
  }).sort((a, b) => stars(b) - stars(a));
}
