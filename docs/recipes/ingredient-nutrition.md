# Ingredient nutrition catalog

`DataBase/migrations/20261207_ingredient_nutrition.sql` creates a shared catalog
and a separate link from each existing recipe ingredient. It does not alter recipe
content or pantry ingredients. Names retain food varieties, cooking state and
preparation details; formatting duplicates share a catalog row.

Nutrition comes from USDA FoodData Central SR Legacy (April 2018), FNDDS
2021–2023 and selected branded API records, CC0/public domain.
Each matched row stores the FDC ID, source URL, all available nutrient amounts
with their original units per 100 grams, and USDA portion weights. Missing
nutrients remain missing, not zero. Portions are reference conversions, not yet
applied to recipe quantities.

Unique exact names (including USDA's unambiguous `food, raw` inversion)
and explicit mappings in `backend/scripts/ingredient_usda_aliases.json` receive
automatic matches. Explicit mappings are generic food estimates, identified by
`match_method`; branded products and varieties may differ. Recognized trailing
preparation terms such as minced or chopped do not change these mappings. Similar names are review suggestions, never nutrition
facts. `needs_review` and `unmatched` rows must not be counted as zero nutrition.

Run with Python and `psycopg[binary]`:

```sh
python backend/scripts/populate_ingredient_nutrition.py \
  --usda-zip /path/to/FoodData_Central_sr_legacy_food_json_2018-04.zip \
  --fndds-zip /path/to/FoodData_Central_survey_food_json_2024-10-31.zip \
  --report /tmp/ingredient-nutrition-review.json
```

Add `--apply` to create/populate the tables in one transaction. Connection settings
use the backend's SUPABASE_DATABASE_* environment overrides and existing config.
The operation refreshes importer-owned matches from the checked-in mapping
files, adds new ingredients, and refreshes recipe links. Matches explicitly marked
with a manual method outside the importer method list are preserved.

The report contains each source ingredient name, occurrence count and suggestions
for manual review. This is the data foundation only: recipe weight conversion,
serving totals, backend responses and website display are not implemented here.

## Expanded matching and estimates

The importer requires `--fndds-zip` for USDA FNDDS 2021–2023.
The checked-in `usda_supplemental_foods.json` contains selected USDA Branded API
records (including nutrition search results converted to the USDA nutrient schema).
These branded profiles have fewer measured nutrients than many generic foods;
fortification and formulations vary by brand. Missing fields remain unknown.

`nutrition_matching.py` removes preparation and remaining measurement wording,
preserves critical food-form qualifiers, and supports explicitly labeled defaults.
`ingredient_usda_estimates.json` lists generic substitutes. The user authorized
labeled estimates on December 7, 2026. `ingredient_usda_reviewed_proxies.json`
contains individually reviewed retrieval proposals keyed by the complete original
ingredient name. The database retrieval helper produces suggestions only: its
unreviewed results are **not** automatically imported as nutrition facts.

Every estimated profile sets `is_estimate` and `match_notes`. Composite profiles
store `source_foods` with each USDA ID and assumed mass fraction. Salt and pepper
uses 90% salt / 10% pepper by weight; other explicitly recognized blends default
to equal mass. Citrus juice/zest uses 95% juice / 5% zest by weight. These are
assumptions, not quantities established by the recipe. Blends include a nutrient
only when every component reports that nutrient in the same unit. For blends,
`usda_fdc_id` and `source_url` point to the primary source; `source_foods` contains
the complete provenance.

`recipe_nutrition_coverage` exposes per-recipe ingredient match counts, estimated
profile counts, missing quantities and outstanding names to the backend role.
A recipe with every food matched still requires weight conversions and quantities
before total or per-serving nutrition can be calculated. Unknown quantities are
not zero; no total should be presented as complete when ingredients are missing.

Audit the live database without modifying it:

```sh
python backend/scripts/audit_recipe_nutrition.py \
  --report /tmp/recipe-nutrition-coverage.json
```

`repair_character_recipe_ingredients.py` repairs the two verified recipes whose
single ingredient was split into character arrays. It requires a new backup path,
records original documents and rows before writing, and keeps the "up to 12 eggs"
quantity unspecified. `prepare_nyt_recipes.py` now treats a source ingredient
string as one ingredient instead of iterating through its characters.

The literal `To Serve:` heading sets `is_non_food=true`; it has no nutrition
profile and is excluded from coverage counts. Explicitly reviewed blends may use
their own recorded mass fractions instead of the general defaults above. Optional
topping lists receive stated defaults, not an implication that every listed choice
is present. All recipe totals must be labeled as estimates when these defaults are
used.

## Verified import on December 7, 2026

All 1,001 current recipes have nutrition profiles for every edible ingredient:
6,381 matched source descriptions covering 11,340 recipe ingredient rows. One
section heading is excluded. Of the matched descriptions, 6,355 use an explicitly
labeled generic-food, substitute, alternative or blend estimate; these are not
individually measured nutrition profiles for each distinct recipe wording.

The final audit found zero missing food matches, zero invalid matched profiles,
zero estimates missing explanations, and zero negative nutrient amounts. The
seven focused matching tests pass. Counts and recipe-level results are recorded
in `ingredient-nutrition-import-report.json` and `recipe-nutrition-coverage.json`.

Recipe totals remain a separate step: 867 recipes currently have at least one
unspecified quantity (1,945 ingredient rows), and volume/count units still require
food-specific gram conversions. Do not sum per-100g profiles as though each recipe
used 100g of every ingredient. No website display or recipe nutrition totals were
implemented in this import.

## Calculated recipe nutrition

`calculate_recipe_nutrition.py` now computes total-recipe and per-serving nutrition.
All 1,001 recipes have been calculated. The source document's ingredient list,
amounts, and yield text remain intact. Serving counts inferred from a yield or
estimated portion size are marked separately, with the original serving count
retained in `nutritionCalculation.originalServings`.

Weights use source metric equivalents first, then source mass, package sizes,
USDA portion conversions, and explicit density/count defaults. Unspecified amounts
receive food-specific defaults. Optional ingredients are omitted. A measured
frying-oil quantity uses 10% retention when explicitly used for frying; whole
poultry, bone-in meat, and shellfish mass receive stated edible-weight adjustments.
These are estimates, not measured cooking results. General moisture loss and
micronutrient retention during cooking are not modeled. Missing nutrient values
remain unknown, never zero. Recipe documents preserve repeated source ingredient
entries even when SQL matching deduplicates their names.

The derived results and ingredient assumptions are stored in
`recipe_nutrition_estimates.calculation` and `document.nutritionCalculation`.
Existing `calories`, `protein`, `carbs`, and `fat` columns and `document.nutrition`
contain rounded **per-serving** values, so existing calendar and meal-log functions
continue to scale them by servings eaten. Whole-recipe totals are separate.

`RecipeNutritionSummary` reuses the existing `NUTRIENTS` configuration for recipe
cards and details. Details include entire-recipe totals and expandable assumptions.
The calendar retains its existing calculation and marks planned totals estimated.
Frontend code must be deployed to show these additions on a hosted website.

```sh
python backend/scripts/calculate_recipe_nutrition.py \
  --report /tmp/recipe-nutrition-calculations.json
# Review, then apply with a new backup path:
python backend/scripts/calculate_recipe_nutrition.py \
  --report /tmp/recipe-nutrition-calculations.json \
  --backup /path/to/new-backup.json --apply
```

Reruns recover the original serving count from prior calculation metadata rather
than treating their own estimated count as a new source declaration. Source edits
or catalog reimports require rerunning ingredient matching and calculation.
The previous statement that totals were unimplemented describes the earlier import
stage; this section supersedes it. The condensed saved report is
`recipe-nutrition-calculation-report.json`; full assumptions are in Supabase.
