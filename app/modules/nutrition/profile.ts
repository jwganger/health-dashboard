// Food/cuisine profile (BUILD_SPEC §5.5) + planner settings (§5.3) + the offline
// meal library that is the durable backbone (§5.2).
//
// PER-PERSON DATA — read this before reusing for a second person (the wife):
//   The ACTIVE planner profile is loaded at boot from config/profile.json (see
//   server.ts → profileFromConfig → setActiveProfile). OWNER_PROFILE below is only
//   the FALLBACK used when no config/profile.json is present (which is the owner's
//   live Pi today). For the wife's install, drop in her config/profile.json — the
//   app then uses HERS with zero code edits. Do NOT edit OWNER_PROFILE for her.
//   The meal library (BREAKFASTS/MAINS) is a generic shared starting set; each
//   person's own meals (user_meals) take priority over it in the planner.

export interface Profile {
  cuisines: { yes: string[]; lightOnly: string[]; no: string[] };
  anchorProteins: string[];
  mealsPerDay: number;
  cookDaysPerWeek: number;
  wasteDial: "minimize-waste";
}

// Fallback profile when config/profile.json is absent. (Owner's live Pi has no
// profile.json yet, so the owner install keeps using exactly this.)
export const OWNER_PROFILE: Profile = {
  cuisines: {
    yes: ["Mexican", "Italian", "Chinese", "Japanese", "Greek", "American"],
    lightOnly: ["Indian", "Thai"],
    no: [],
  },
  anchorProteins: ["chicken tenders", "pork chops"],
  mealsPerDay: 3,
  cookDaysPerWeek: 2,
  wasteDial: "minimize-waste",
};

// Map a config/profile.json (the per-person worksheet shape in
// config/profile.example.json) into the planner Profile. Any missing piece falls
// back to OWNER_PROFILE's value, so a partial profile is safe. Returns null only
// when given nothing.
export function profileFromConfig(json: any): Profile | null {
  if (!json || typeof json !== "object") return null;
  const cp = json.cuisineProfile ?? {};
  const ps = json.plannerSettings ?? {};
  return {
    cuisines: {
      yes: Array.isArray(cp.yes) ? cp.yes : OWNER_PROFILE.cuisines.yes,
      lightOnly: Array.isArray(cp.lightOnly) ? cp.lightOnly : OWNER_PROFILE.cuisines.lightOnly,
      no: Array.isArray(cp.no) ? cp.no : OWNER_PROFILE.cuisines.no,
    },
    anchorProteins: Array.isArray(ps.anchorProteins) && ps.anchorProteins.length ? ps.anchorProteins : OWNER_PROFILE.anchorProteins,
    mealsPerDay: typeof ps.mealsPerDay === "number" ? ps.mealsPerDay : OWNER_PROFILE.mealsPerDay,
    cookDaysPerWeek: typeof ps.cookDaysPerWeek === "number" ? ps.cookDaysPerWeek : OWNER_PROFILE.cookDaysPerWeek,
    wasteDial: "minimize-waste",
  };
}

export interface Ingredient { name: string; noticeable: boolean }
export interface Meal {
  name: string; cuisine: string; protein: string;
  lean: boolean; hasCheese: boolean; highSodium: boolean;
  kcal: number; protein_g: number; ingredients: Ingredient[];
}

// Breakfast on autopilot — a few rotating options (§5.3), all profile-approved.
export const BREAKFASTS: Meal[] = [
  { name: "Scrambled eggs & toast", cuisine: "American", protein: "egg", lean: true, hasCheese: false, highSodium: false, kcal: 420, protein_g: 24, ingredients: [{ name: "eggs", noticeable: true }, { name: "bread", noticeable: true }, { name: "butter", noticeable: false }] },
  { name: "Oatmeal with strawberries & peanut butter", cuisine: "American", protein: "egg", lean: true, hasCheese: false, highSodium: false, kcal: 450, protein_g: 16, ingredients: [{ name: "oats", noticeable: true }, { name: "strawberries", noticeable: true }, { name: "peanut butter", noticeable: true }] },
  { name: "Banana-oat cookies & eggs", cuisine: "American", protein: "egg", lean: true, hasCheese: false, highSodium: false, kcal: 430, protein_g: 20, ingredients: [{ name: "banana", noticeable: true }, { name: "oats", noticeable: true }, { name: "eggs", noticeable: true }] },
];

// Lunch/dinner mains built around the batch-cooked anchor proteins, across
// approved cuisines. lean/hasCheese/highSodium tags drive lab-steering (§5.4).
export const MAINS: Meal[] = [
  { name: "Chicken tenders, rice & broccoli", cuisine: "American", protein: "chicken tenders", lean: true, hasCheese: false, highSodium: false, kcal: 620, protein_g: 48, ingredients: [{ name: "chicken tenders", noticeable: true }, { name: "rice", noticeable: true }, { name: "broccoli", noticeable: true }] },
  { name: "Chicken fajita bowl", cuisine: "Mexican", protein: "chicken tenders", lean: true, hasCheese: false, highSodium: true, kcal: 650, protein_g: 46, ingredients: [{ name: "chicken tenders", noticeable: true }, { name: "bell peppers", noticeable: true }, { name: "onions", noticeable: true }, { name: "rice", noticeable: true }, { name: "corn", noticeable: false }] },
  { name: "Chicken parmesan with pasta", cuisine: "Italian", protein: "chicken tenders", lean: false, hasCheese: true, highSodium: true, kcal: 820, protein_g: 50, ingredients: [{ name: "chicken tenders", noticeable: true }, { name: "pasta", noticeable: true }, { name: "tomatoes", noticeable: true }, { name: "cheese", noticeable: true }] },
  { name: "Greek chicken with rice & tomatoes", cuisine: "Greek", protein: "chicken tenders", lean: true, hasCheese: false, highSodium: false, kcal: 600, protein_g: 47, ingredients: [{ name: "chicken tenders", noticeable: true }, { name: "rice", noticeable: true }, { name: "tomatoes", noticeable: true }, { name: "spinach", noticeable: true }] },
  { name: "Pork chop with potatoes & green beans", cuisine: "American", protein: "pork chops", lean: true, hasCheese: false, highSodium: false, kcal: 640, protein_g: 44, ingredients: [{ name: "pork chops", noticeable: true }, { name: "potatoes", noticeable: true }, { name: "green beans", noticeable: true }] },
  { name: "Pork fried rice", cuisine: "Chinese", protein: "pork chops", lean: false, hasCheese: false, highSodium: true, kcal: 700, protein_g: 38, ingredients: [{ name: "pork chops", noticeable: true }, { name: "rice", noticeable: true }, { name: "eggs", noticeable: true }, { name: "green peas", noticeable: true }, { name: "carrots", noticeable: false }] },
  { name: "Pork stir-fry with broccoli", cuisine: "Chinese", protein: "pork chops", lean: true, hasCheese: false, highSodium: false, kcal: 610, protein_g: 42, ingredients: [{ name: "pork chops", noticeable: true }, { name: "broccoli", noticeable: true }, { name: "garlic", noticeable: false }, { name: "rice", noticeable: true }] },
];
