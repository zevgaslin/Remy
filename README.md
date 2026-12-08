# Remy

[![Backend CI](https://github.com/zevgaslin/Remy/actions/workflows/backend-ci.yml/badge.svg)](https://github.com/zevgaslin/Remy/actions/workflows/backend-ci.yml)

Software Studio Project

A website that recommends what to cook for the week based on the ingredients you have on hand and their expiration dates. See [docs/requirements.md](docs/requirements.md) for personas, user stories, and MVP scope.

## Structure

- `backend/` — Spring Boot (Java) API. Entry point: `src/main/java/com/remy/backend/RemyApplication.java`. Controllers in `controller/`, JPA entities in `model/`, data access in `repository/`, request/response shapes in `dto/`.
- `frontend/` — React (Vite) app. Entry point: `src/App.jsx`, which renders the dashboard at `src/pages/homePage.jsx`.
- `DataBase/remy_schema.sql` — reference schema only; not wired into the app. The actual schema comes from the JPA entities via Hibernate.
- `docs/architecture/` — design docs and generated class diagram assets.

## Architecture

- Class diagram (editable): [docs/architecture/Remy-Class-Diagram.drawio](docs/architecture/Remy-Class-Diagram.drawio)
- Class diagram (PNG): [docs/architecture/Remy-Class-Diagram.png](docs/architecture/Remy-Class-Diagram.png)

## Design patterns

The design-patterns presentation focuses on two implementations: **Strategy** for interchangeable calendar views and **Facade** for recipe retrieval.

### Strategy: interchangeable calendar views

**Problem:** Calendar date calculations and rendering were tied to repeated view-specific `if` branches inside `CalendarPanel`. Supporting another view meant changing both the date-selection logic and the rendering logic.

**Implementation:** [CalendarPanel.jsx](frontend/src/components/CalendarPanel.jsx) defines the `VIEW_STRATEGIES` registry. Each strategy provides an `id`, a display `label`, a `getDays(anchor)` function, and a React `Component`. `CalendarPanelSession` acts as the context: it selects a strategy from the current view, delegates date calculation to it, and renders its component with shared meal data and callbacks.

| View key | Label | Date calculation | Rendering component |
| --- | --- | --- | --- |
| `day` | Today | `buildDay`: the selected anchor date | `DayViewStrategy` |
| `week` | This Week | `buildWeekDays`: seven dates starting at the anchor's week boundary | `MultiDayMealGridStrategy` |
| `next7` | Next 7 Days | `buildNext7Days`: the anchor date and the following six days | `MultiDayMealGridStrategy` |
| `month` | Month | `buildMonthDays`: a 42-day grid covering the anchor's month and adjacent dates | `MonthViewStrategy` |

The anchor is the selected calendar date, or today when no date is selected. The registry lets This Week and Next 7 Days reuse the same rendering component while supplying different date algorithms. An unknown view key falls back to the day strategy.

The delegation is equivalent to this simplified excerpt:

```jsx
const activeStrategy = VIEW_STRATEGIES[view] || VIEW_STRATEGIES.day;
const days = useMemo(() => activeStrategy.getDays(today), [activeStrategy, today]);
const ActiveViewComponent = activeStrategy.Component;
// Render ActiveViewComponent with days, planned meals, and shared callbacks.
```

**Why Strategy:** The calendar swaps date algorithms and rendering behavior at runtime through a shared contract. A Factory would focus on creating objects; the requirement here is interchangeable behavior. To add a view, supply its date builder and compatible component, then register them in `VIEW_STRATEGIES`. The view buttons are derived from that registry, so the central selection logic does not need another branch.

**Verification:** [CalendarPanel.test.jsx](frontend/src/components/CalendarPanel.test.jsx) exercises switching among all four views and checks the registry keys.

### Facade: simplified recipe retrieval

**Problem:** Moving recipe reads from standard JPA entity fetching to specialized SQL introduced aggregation, JDBC execution, and JSON parsing. Exposing those details to service callers would mix retrieval mechanics into application logic.

**Implementation:** [RecipeReadRepository.java](backend/src/main/java/com/remy/backend/repository/RecipeReadRepository.java) serves as the facade for that read subsystem. It exposes two operations returning `Recipe` objects:

| Operation | Caller-facing behavior | Details hidden by the facade |
| --- | --- | --- |
| `list()` | Retrieve the recipe list | SQL aggregation, community ranking, JDBC execution, and result mapping |
| `findInOrder(ids)` | Retrieve existing recipes in the supplied ID order; an empty input returns an empty list | Parameterized batch lookup, result indexing/reordering, and missing-ID filtering |

Internally, the repository aggregates ingredient and preference-tag rows separately so the full recipe document is transferred once per recipe. It uses `NamedParameterJdbcTemplate` to execute queries and Jackson's `ObjectMapper` to parse stored JSON and rebuild recipe ingredients and tags. It also maps nutrition, ratings, and usage totals into the returned recipes.

[RecipeManagementService.java](backend/src/main/java/com/remy/backend/service/RecipeManagementService.java) uses the facade without managing those steps:

```java
@Transactional(readOnly = true)
public List<Recipe> list() {
    return reads.list();
}
```

The service's `get(id)` also delegates to `findInOrder(...)` and handles the application-level not-found response. Writes continue through the JPA repository; the facade encapsulates the specialized read path.

**Why Facade:** A small interface simplifies access to a subsystem with several implementation details. An Adapter would reconcile incompatible interfaces, and a Factory would handle object creation. Here, services need recipe data without coordinating SQL, JDBC, and JSON processing themselves. Retrieval internals can change behind the facade while callers keep using the same operations and return types.

**Verification:** [RecipeReadRepositoryTest.java](backend/src/test/java/com/remy/backend/repository/RecipeReadRepositoryTest.java) compares the read projection with persisted recipe data, including JSON documents, nutrition, ingredients, and tags. It also checks requested-ID ordering and empty input.

## Code smells and refactoring

See the [refactoring log](docs/refactoring-log.md) for five historical entries with before/after code and implementation commit links.

The Code Smells & Refactoring presentation identifies three areas where responsibilities or repeated logic make the code harder to maintain. The table distinguishes changes available on separate branches from refactors present in this checkout.

| Code smell | Affected area | Refactoring | Current status |
| --- | --- | --- | --- |
| Feature Envy | Calendar nutrition totals | Move Method to the nutrition module | Implemented on a separate branch; calculation still lives in this checkout's calendar |
| Long Method | Random recipe selection inside search | Extract Method and delegate selection to PostgreSQL | Implemented |
| Duplicated Code | Pantry loading in ingredients and recipe views | Extract a shared hook and cached service call | Implemented |

### Feature Envy: calendar nutrition calculations

**Problem:** `getDailyNutritionTotal(...)` in [CalendarPanel.jsx](frontend/src/components/CalendarPanel.jsx) resolves recipes for calendar slots and directly sums their `calories`, `protein`, `carbs`, and `fat` fields. The calendar therefore knows both its own slot structure and the nutrition schema. Changing the nutrient set requires changing calendar code as well as the nutrition module.

**Refactoring on the separate branch:** Apply **Move Method**, following the Information Expert principle. Introduce `sumRecipeNutrition(recipes)` in [nutritionGoals.js](frontend/src/utils/nutritionGoals.js), alongside the existing `NUTRIENTS` definition. Build and sum totals from that definition instead of hardcoding four nutrient fields in the calendar. The calendar would retain responsibility for finding the day's recipes, then delegate the calculation:

```js
// Proposed delegation after resolving recipes from the day's meal slots:
return sumRecipeNutrition(plannedRecipes);
```

**Expected benefit:** Nutrition rules and the nutrient schema have one home, while the calendar handles dates and meal slots. The refactor should preserve totals, missing-nutrition handling, and support for both current and legacy meal-slot keys.

**Current status:** The refactor was implemented in [commit d5ffc63](https://github.com/zevgaslin/Remy/commit/d5ffc63da448cc9480132af5bd0cf526402d7784) on `SCRUM-76-identify-1-code-smell-and-fix-it`. That commit is not an ancestor of this branch: the helper is absent here and field-by-field summation remains in `CalendarPanel.jsx`. The refactoring log records the historical before/after code. Existing nutrition-color and total assertions in [CalendarPanel.test.jsx](frontend/src/components/CalendarPanel.test.jsx) provide regression coverage to preserve when integrating it.

### Long Method: random recipe selection in search

**Problem:** The original `RecipeMatchingService.search()` mixed search orchestration with preference checks, loading candidate IDs, picking a random ID in memory, retrieving the selected recipe, and scoring it. Transferring every candidate ID just to select one also did unnecessary work across the database connection.

**Refactoring implemented:** Apply **Extract Method**. [RecipeMatchingService.java](backend/src/main/java/com/remy/backend/service/RecipeMatchingService.java) delegates the random branch to `randomMatch(ingredients, preferences)`. That helper asks `RecipeQueryRepository.randomId(...)` for one ID, loads the recipe, scores it, and returns an empty list when no candidate matches.

[RecipeQueryRepository.java](backend/src/main/java/com/remy/backend/repository/RecipeQueryRepository.java) performs selection in PostgreSQL:

```sql
SELECT r.id FROM recipe r
-- Optional preference filter is parameterized here.
ORDER BY random() LIMIT 1
```

**Benefit:** Search orchestration stays shorter, random selection has a focused method, and at most one candidate ID crosses the database boundary. This reduces data transfer; `ORDER BY random()` still requires database work over eligible candidates. The current random path uses the first supplied preference when present.

**Verification:** [PostgresRecipeSearchTest.java](backend/src/test/java/com/remy/backend/controller/PostgresRecipeSearchTest.java) checks that random selection returns one recipe, respects the supplied diet preference, and returns no match for an unavailable preference.

### Duplicated Code: pantry loading across views

**Problem:** `IngredientsPanel` and `useRecipes` previously had separate effects for fetching pantry ingredients and managing loading, failure, and component cleanup. Repeating that lifecycle risked inconsistent behavior and duplicate API requests.

**Refactoring implemented:** Extract [useIngredients.js](frontend/src/hooks/useIngredients.js), used by both [IngredientsPanel.jsx](frontend/src/components/IngredientsPanel.jsx) and [useRecipes.js](frontend/src/hooks/useRecipes.js). The hook owns pantry state, loading/error state, and cleanup that prevents stale requests from updating an inactive consumer. Recipe search derives ingredient names from the returned pantry data.

[ingredientServices.js](frontend/src/services/ingredientServices.js) centralizes the request and a token-scoped cache. Concurrent consumers share a pending promise; successful results are reused for 30 seconds after completion. Failed reads clear the cached entry for retry, and successful ingredient creation, updates, and deletion invalidate it. Token changes prevent one account from reusing another account's cached pantry response.

**Benefit:** Components share one loading implementation and request policy. The hook maintains state per consumer; the service shares requests and cached results rather than acting as a global live state store.

**Verification:** [ingredientServices.cache.test.js](frontend/src/services/ingredientServices.cache.test.js) covers concurrent request sharing, account isolation, expiration, mutation invalidation, failed-read retries, and pending reads completing after invalidation.

## What's built so far

- **Dashboard homepage**: a meal-planning calendar (This Week / Next 7 Days / Month views, with a scalable set of meal slots — add or remove beyond the default Breakfast/Lunch/Dinner/Snack; for logged-in users the planned recipes and custom meal slots are saved through `/api/users/me/meal-plan`, so they survive a refresh), an "Ingredients" panel (sorted by soonest expiration), and a recipes panel.
- **Accounts**: register/login (`POST /api/auth/register`, `POST /api/auth/login`), passwords hashed with BCrypt, a session token issued on login.
- **Ingredients**: each logged-in user has their own pantry list (`/api/ingredients`, scoped by owner) — add an ingredient with a name/quantity/unit/expiration date, and the "Ingredients" panel lists them with the soonest-expiring first. Ingredients can optionally store calories, protein, carbs, and fat per unit; the panel shows each item's calories (hover for macros) and a total for the whole pantry.
- **Recipes**: shared recipe list (`/api/recipes`) with favorite/dislike saved per user (`GET /api/recipes/reactions`, `GET /api/recipes/favorites`; pressing ♥ or ✕ again clears it via `DELETE /api/recipes/{id}/preference`), and a hover preview that shows the full recipe on both recipe cards and calendar meal chips.
- **Recipe matching**: recipes carry ingredient requirements and preference tags. `GET /api/recipes/matches` ranks recipes against the logged-in user's pantry and saved preferences, while `POST /api/recipes/search` accepts keyword, ingredient, and preference values directly. PostgreSQL performs filtering, pantry ranking, and limiting before results are returned. Recipe cards expand to show full JSON ingredients and ordered steps.

## Recipe matching API

Preference names and values match the tags in `DataBase/Recipies.sql`, including `diet=vegetarian`, `diet=high-protein`, `meal_type=breakfast`, `cuisine=italian`, and `difficulty=easy`. Matching ignores capitalization and surrounding spaces.

Save all preferences for the logged-in user with `PUT /api/recipes/preferences`:

```json
[
  { "name": "diet", "value": "vegetarian" },
  { "name": "meal_type", "value": "breakfast" }
]
```

Search directly with `POST /api/recipes/search`:

```json
{
  "query": "breakfast wrap",
  "ingredients": ["spinach", "egg", "tortilla", "cheddar"],
  "preferences": [
    { "name": "diet", "value": "vegetarian" },
    { "name": "meal_type", "value": "breakfast" }
  ],
  "requireAllIngredients": false,
  "limit": 20
}
```

Each result contains the recipe, a `matchScore`, the matched pantry ingredients, and the missing required ingredients. Setting `requireAllIngredients` to `true` removes recipes that need anything not supplied in the search. Passing `expiringIngredients` (pantry items about to expire) keeps only recipes that use at least one of them, ranks recipes that use more of them first, and lists the ones each recipe uses in its `expiringIngredients` field. The recipes page sends everything that expires within 3 days when "Use up ingredients expiring in the next 3 days" is checked.

The calendar recipe picker loads recipes from the backend; signed-in users’ selected meals and custom slots are saved in Supabase and reloaded on refresh or login. Recipe reactions are stored per user in Supabase and reviewed recipes are excluded from that user’s feed.

## Running locally

**Backend** (from `backend/`):
```
./mvnw spring-boot:run
```
Runs on http://localhost:8080. Check http://localhost:8080/api/health. All application data is stored in Supabase PostgreSQL. Connection settings are in `backend/src/main/resources/application.yml`; set `SUPABASE_DATABASE_URL`, `SUPABASE_DATABASE_USERNAME`, and `SUPABASE_DATABASE_PASSWORD` to override them. Keep credentials in environment variables or the gitignored `application-secrets.properties`. Legacy `data.sql` initialization is disabled. Existing H2 files are not used or automatically migrated.
Password is RemyDatabas

Recipe endpoints use only `nyt_recipies` through both JPA and SQL (list, details, feed, search, pantry matching, and random selection). On startup Hibernate creates the NYT-specific ingredient, tag, rating, preference, and planned-meal tables; `NytRecipeProjection` fills missing ingredient/tag projections from the imported JSONB documents, including normalization of Schema.org diet names such as `VegetarianDiet`. Restart the backend after updating the code to initialize these projections. Existing legacy recipe tables and their interactions are retained separately, so overlapping numeric recipe IDs cannot attach old favorites or ratings to NYT recipes.

**Frontend** (from `frontend/`):
``` 
npm install
npm run dev
`
Runs on http://localhost:5173 and talks to the backend over `http://localhost:8080/api/*`.

Run both at once, in two terminals, to use the app.


## Recipe catalog and search

Run `./scripts/import-recipes.sh` from `backend/` after adding or updating files in `backend/recipes/`. The full documents are stored as JSONB and compatibility fields support the existing API. See [catalog instructions](backend/recipes/README.md).

Keyword search matches every whitespace-separated word, case-insensitively, across recipe names, descriptions, cuisines, meal types, difficulty, ingredient names, preference values, and JSON keywords. It treats punctuation and SQL wildcard characters literally. Dietary filters combine with keyword filters. Ingredient filters use exact normalized names and known aliases, not quantity/unit availability. “Can make right now” requires all nonoptional ingredient names. Empty searches list recipes up to the requested limit (maximum 100).

`RecipesPanel` and the `CalendarPanel` recipe picker use the custom `useRecipes` hook (`frontend/src/hooks/useRecipes.js`) for backend loading, search, pantry filters, loading/error state, and saved reactions. The components own their form and presentation; recipe content lives in Supabase. The calendar uses catalog mode to list all recipes; signed-in recipe panels use the personalized feed.

Frontend requests go to Spring Boot, which queries Supabase using server-side credentials. No database password or Supabase service key belongs in frontend code. `GET /api/recipes/{id}` returns full recipe details; feed pagination and reviewed-recipe exclusion run in SQL.

Instructions use the plain PostgreSQL `instruction_text` column. At startup, `RecipeTextMigration` copies missing values from the old `instructions` column, including PostgreSQL large objects, while retaining the original data. This avoids per-recipe large-object reads when loading the calendar picker. Recipe-list requests time out after 15 seconds, and the picker shows errors with a retry button.

Recipe read queries aggregate ingredients and tags separately, returning the full document once per recipe rather than repeating it for every joined ingredient/tag combination. JSON responses are compressed. The public catalog is cached in browser memory for 30 seconds and concurrent requests are shared; refresh bypasses the cache, and successful recipe edits, deletions, creations, and reactions invalidate it. Personalized feeds and searches are not cached. Files imported outside the browser appear on refresh or after cache expiry.

Edits through the existing recipe API update both compatibility text and the stored JSON when present. Local JSON files remain the catalog source of truth: the next import overwrites those database content edits. Recipe deletion also removes its user reaction records so foreign keys remain valid. The next import can restore a deleted file-backed recipe.

## Verification

From `backend/`, run `./mvnw verify`. Integration tests use temporary, isolated PostgreSQL instances via an embedded test runtime; they do not connect to Supabase or require Docker. The first run downloads the test binaries. H2 is not a test dependency.

From `frontend/`, use Node 22.12+ (or Node 20.19+) and run `npm test` and `npm run build`.


Supabase password: RemyDatabas
## Kitchen

Open Kitchen between Meal Planner and Pantry to see the full recipes scheduled for a single day. Use the previous/next arrows or Today to choose the day. Each scheduled meal, including custom slots, expands and collapses independently. Kitchen reads the saved account calendar; guests can view plans made in the current session. Refresh schedule reloads saved changes.

## Eaten meals and weekly recaps

On the dashboard, signed-in users can edit daily nutrition goals and mark calendar recipes as eaten with a serving quantity. Eaten meals are stored in Supabase independently of calendar plans, and remain in the food journal after a page refresh or a recipe edit/deletion. Undo an eaten meal from its calendar cell or the recap's daily food list. Calendar plans and custom meal slots are also stored per account in Supabase.

The Weekly Recap below the calendar defaults to the last completed Monday–Sunday. A completed recap becomes available each Monday in the browser's local timezone; use Next week for the current week's progress, or Previous week for history. It is calculated when opened, with no background job or email required. An open dashboard checks for a date change every 30 seconds.

Nutrition is captured from the server-side recipe per serving at logging time. Each day's first meal captures that day's goals; additional meals keep those targets even if goals change later that day. Protein hits goal at or above target. Calories, carbs, and fat hit within 10% of target (a zero target requires zero). Missing logs and missing nutrient values remain unknown; averages use only logged days with complete values for that nutrient. Results represent logged food, not a claim that all food for a day was recorded.

Authenticated endpoints:
- `POST /api/users/me/meal-logs`: `{ "recipeId": 1, "eatenOn": "2026-11-01", "slot": "lunch", "servings": 1, "timezone": "America/Chicago" }`. One eaten meal per user/date/slot; retries return the existing entry. Future dates are rejected.
- `DELETE /api/users/me/meal-logs/{id}`: undo an owned log.
- `GET /api/users/me/recaps/weekly?weekStart=2026-10-26&timezone=America/Chicago`: daily meal snapshots, nutrition totals, goal outcomes, and weekly counts. `weekStart` is an optional Monday; defaults to the previous week.


## Saved calendar plans

Signed-in users’ calendar recipes, meal times, custom slots, and removed slots save automatically after each change. Wait for “Calendar saved to your account” before closing the page. Guests can plan locally but must sign in to save across visits; guest plans are not automatically copied into an account. Account changes clear the shared shopping-cart plan to avoid mixing users’ calendars.

`GET /api/users/me/calendar` returns `{ revision, plannedMeals, dailyMealSlots }`. `PUT` accepts the same shape. The backend derives ownership from the session token. Recipe details are snapshots so existing plans can still be displayed if catalog recipes change or are deleted. Marking a meal eaten still uses current server-side recipe nutrition.

Saves include a revision to prevent stale tabs from silently overwriting newer plans. Failed saves keep the prior saved calendar and offer Retry save; conflicting saves require Reload saved calendar. A failed initial load blocks edits so an empty calendar cannot overwrite an existing one. Removing a planned meal never deletes an eaten-meal log.

## Barcode pantry entry

In Pantry → Add Ingredient → Scan Barcode, point the camera at a UPC/EAN food barcode or type the printed digits and select Look up barcode. ZXing runs on the device (including UPC-E expansion); it requests the rear camera when available. Camera access requires HTTPS or localhost. Closing Scan, closing the dialog, or reading a barcode stops the camera. Only the barcode is used for the external lookup; images are not uploaded.

The authenticated `GET /api/products/barcode/{barcode}` endpoint searches USDA FoodData Central Branded Foods. It accepts 8, 12, 13, or 14 digits and verifies the returned product's GTIN/UPC exactly, allowing standard leading-zero padding. It never substitutes a fuzzy search result. The most recently published exact search result is retrieved through the food-details endpoint and verified again. Successful lookups are cached for 24 hours (up to 256 entries), with connection/read timeouts and manual entry for missing products or upstream failures. `app.usda.base-url` overrides the upstream host for tests/development.

USDA `foodNutrients` are per **100 grams**, including liquid products. Per-serving `labelNutrients` are not used as per-100g data. The form divides imported calories/macros by 100 to store nutrition per gram, preserves zero and unknown separately, and allows editing before saving. A liquid package's ml quantity is not assumed to be grams; enter its weight instead. To use a different nutrition unit, clear the imported values with the manual-entry button and enter nutrition for that unit. Missing nutrients remain blank. Data source: [USDA FoodData Central](https://fdc.nal.usda.gov/), public domain/CC0. Tests use mocked USDA responses rather than real credentials or the public API.

### USDA API key

Get a free key from [USDA](https://fdc.nal.usda.gov/api-key-signup/). For local development, put it in `api keys/application-secrets.properties` at the repository root:

```properties
USDA_API_KEY=your_actual_key
```

The file is ignored by Git. An example and README are tracked in the same folder. Spring loads it when the backend starts from either the repository root or `backend/`; restart the backend after editing it. Other future local API credentials belong in that same private file. Do not add keys to frontend code or `VITE_` variables.

For the hosted website, set `USDA_API_KEY` in Render → **remy-backend** → Environment and restart/redeploy that backend. Server environment variables override the local file; Docker does not copy the local key folder into the image. Missing or invalid keys and rate limits produce manual-entry errors without exposing credentials.

### Editing pantry ingredients

Each pantry row has an Edit button. The editor starts with the saved name, quantity, unit, expiration date, and per-unit calories/protein/carbs/fat. Save changes updates the existing ingredient through the account-scoped ingredient API, refreshes pantry totals and expiration ordering, and invalidates the pantry cache. Blank nutrition fields remain unknown; zero remains zero. Closing the dialog discards unsaved edits, and failed saves retain the draft for retry. If you change units, update the per-unit nutrition to match.

### Community recipe recommendations

Recipes retain each account’s 1–5 star rating. Recommendations in the feed, search, and calendar picker also consider other users’ ratings and how many distinct accounts have planned or logged each recipe as eaten. Recipe cards show the total as “Planned or cooked by …”. This is usage of saved plans and food logs, not a count of recipe views or proof that a planned meal was cooked. Guest activity is not stored.

Usage is derived from persisted calendar plans, meal plans, and food logs; multiple slots, repeat saves, and planning plus logging the same recipe count once per account. Removing all of an account’s saved plans and logs for a recipe removes that account from its usage count. Individual identities and calendars are not exposed. Community ranking excludes the viewing account’s activity; personal star ratings still personalize their feed and search. Rating quality is averaged with five neutral (3-star) prior votes, so one vote has limited influence. Usage adds a bounded boost. Pantry coverage, expiring ingredients, dietary filters, and exclusions remain active; random selection stays random.

### Recipe browsing performance

Guest browsing and the calendar picker use `GET /api/recipes/cards?query=&limit=20&offset=0`, which returns bounded recipe summaries (maximum 100 per request). The picker searches recipe names on the server after a 250 ms debounce. Community ratings and distinct-user usage rank the complete matching set before pagination, preserving the previous picker ordering; Load more requests the next 20 results. Signed-in suggestions use the paginated `/api/recipes/feed` endpoint; feeds, favorites, and search results now return summaries marked `summary: true`, without full documents, directions, or ingredient arrays. Card descriptions are limited to 240 characters.

Expanding a card or selecting a calendar meal fetches `/api/recipes/{id}`. The calendar stores the full selected snapshot so existing cooking, grocery, and nutrition behavior is preserved. Public page requests and detail requests are deduplicated and cached for 30 seconds; writes invalidate these caches. The legacy full `/api/recipes
` endpoint remains available for compatibility, but ordinary browsing and the calendar picker no longer use it.

## Testing reports

Generated on `2026-12-08` from commit `281fcf8` (`main`).

### Backend testing report

**Commands run** (from `backend/`):
- `python3 -m unittest discover -s scripts -p "test*nutrition*.py"`
- `./mvnw --batch-mode clean verify` (Temurin JDK 17)

#### Test execution summary

| Suite | Runner | Total | Passed | Failed | Errors | Skipped |
| --- | --- | --- | --- | --- | --- | --- |
| Nutrition scripts (`scripts/test*nutrition*.py`) | Python `unittest` | 13 | 13 | 0 | 0 | 0 |
| Java unit tests (6 classes) | JUnit 5 / Surefire | 54 | 54 | 0 | 0 | 0 |
| Java PostgreSQL integration tests (13 classes) | JUnit 5 / `embedded-postgres` | 68 | 0 | 0 | 68\* | 0 |
| **Total backend** | | **135** | **67** | **0** | **68\*** | **0** |

\*All 68 integration test errors occurred during `io.zonky.test:embedded-postgres` startup (`initdb` failed with `shmget: Operation not permitted`) because the local sandbox restricts SysV shared memory. No test assertions failed. Running `./mvnw clean verify` in an unsandboxed shell with JDK 17+ (or in GitHub Actions `backend-ci.yml`) runs all 122 Java tests and enforces the 55% JaCoCo line-coverage check.

#### Passing backend test suites

- **Python nutrition tests (13/13 passed, 0.009s):** `test_ingredient_nutrition.py` (7), `test_recipe_nutrition_calculation.py` (6).
- **Java unit tests (54/54 passed):** `GroceryListRulesTest` (24), `IngredientNameNormalizerTest` (18), `RecipeCatalogServiceTest` (5), `UserTest` (3), `OpenFoodFactsServiceTest` (3), `BarcodeProductControllerTest` (1).
- **Blocked `embedded-postgres` integration suites (13 classes, 68 tests):** `CrudApiControllerTest` (16), `PostgresRecipeSearchTest` (13), `AuthControllerTest` (9), `RecipeRatingControllerTest` (8), `NutritionGoalsControllerTest` (5), `GroceryListControllerTest` (3), `MealPlanControllerTest` (3), `WeeklyRecapControllerTest` (3), `CalendarPlanControllerTest` (2), `RecipeTextMigrationTest` (2), `SeedDataIntegrationTest` (2), `RecipeReadRepositoryTest` (1), `WebsiteRecipeBatchTest` (1).

#### JaCoCo code coverage (unit tests only, 99 classes analyzed)

| Metric | Covered | Total | Coverage |
| --- | --- | --- | --- |
| Instructions | 2,726 | 12,050 | 22.62% |
| Branches | 140 | 1,058 | 13.23% |
| Lines | 430 | 2,129 | 20.20% |
| Complexity | 126 | 1,118 | 11.27% |
| Methods | 79 | 581 | 13.60% |
| Classes | 19 | 99 | 19.19% |

*Coverage reflects the 54 unit tests that executed; full bundle coverage (55% minimum line gate in `pom.xml`) requires running the 13 `embedded-postgres` integration suites outside the sandbox.*

### Frontend testing report

**Command run** (from `frontend/`):
- `npx vitest run --coverage` (Vitest `5.0.1`, V8 coverage, `jsdom` environment)

#### Test execution summary

| Metric | Result |
| --- | --- |
| Test files | 34 / 34 passed |
| Individual tests | 269 / 269 passed (0 failed, 0 skipped) |
| Duration | 4.99s |

#### V8 code coverage summary

| Directory | Files | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- | --- |
| `src` | 4 | 50.00% | 100.00% | 50.00% | 50.00% |
| `src/components` | 27 | 88.80% | 82.58% | 87.70% | 90.47% |
| `src/context` | 5 | 91.82% | 84.71% | 85.00% | 94.05% |
| `src/hooks` | 9 | 87.08% | 77.07% | 84.68% | 88.92% |
| `src/pages` | 8 | 49.06% | 39.08% | 57.89% | 51.19% |
| `src/services` | 11 | 61.26% | 54.65% | 59.56% | 65.71% |
| `src/utils` | 12 | 70.30% | 72.02% | 80.65% | 73.00% |
| **All files** | **76** | **79.94% (2,412/3,017)** | **74.54% (1,819/2,440)** | **81.07% (724/893)** | **82.32% (2,091/2,540)** |

#### Notes

- All 34 test suites passed, with the largest coverage in `CalendarPanel.test.jsx` (37 tests), `RecipesPanel.test.jsx` (20), `useRecipes.test.js` (19), `recipeIllustration.test.js` (19), `packageQuantity.test.js` (16), `IngredientsPanel.test.jsx` (15), `App.test.jsx` (13), `NutritionGoalsCard.test.jsx` (12), and `WeeklyRecap.test.jsx` (11).
- Non-failing React `act(...)` warnings were emitted during `GroceryList.test.jsx`, `RecipesPanel.test.jsx`, `WeeklyRecap.test.jsx`, and `NotificationBell.test.jsx`.
- Vitest logged a minor version skew warning between `vitest@5.0.1` (`frontend/package.json`) and `@vitest/coverage-v8@5.1.0` (root `package.json`).


Feed ranking and summary projection execute in one database query. Detail, matching, and favorite reads do not repeat community ranking; their usage aggregation is restricted to the selected recipe IDs. Matching still loads quantities and tags internally so pantry and dietary scoring remain server-side.
