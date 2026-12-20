# module: nutrition (largest module)

**Spec:** BUILD_SPEC §5. **Build slice:** §8.4 #7. **Status:** stub (not built).

Build in this sub-order, gate per sub-piece:

1. **Logging** (§5.1) — food logging built in (no external app). Food data from
   **USDA FoodData Central** (generic) + **Open Food Facts** (branded/barcode),
   both free. A meal = **EVENT**; each food = an item under it.
2. **Recipes** (§5.2) — first-class, user-created: ingredients → nutrition pulled
   from the DBs → recipe inherits computed total → reusable as a one-tap log item
   and in the planner. The offline library is load-bearing; AI generation enriches
   it (saves liked recipes) but never blocks.
3. **Planner** (§5.3) — full week on ≈Sunday + consolidated grocery list; 3
   meals/day, owner only; breakfast autopilot; lunch/dinner around batch-cooked
   chicken tenders / pork chops ("cook days" + "assembly days"); planned leftovers
   OK. Optimize for **low waste / low cost**, deliberately low variance. Single-meal
   rejection re-suggests only that slot. Permanent meal/ingredient **blocklist**
   (a small table checked before any suggestion; supports "absolute" and "not as a
   noticeable component" block types).
4. **Health-link** (§5.4) — calorie/protein **TARGET**s feed the week; labs steer
   choices (LDL up → leaner cuts; low vit D → helpful foods; high sodium → tighter
   salt). Mode = **adjust AND explain**; user stays decision-maker. Boundary:
   steers food only, never doses or diagnoses → out-of-range = general guidance +
   "see your physician."

**Driven by:** `config/profile.json` (food/cuisine profile, §5.5 for owner; wife's
collected fresh per §9 — never reuse the owner's).

**Data-model mapping (§2.2):** meal = EVENT, foods = READINGs/items; recipes =
reusable composed items; targets = TARGET.
