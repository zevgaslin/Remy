# Refactoring log

Five historical refactorings from Remy's design-pattern and code-smell work. Each entry links to the implementation commit and shows before/after excerpts from that commit and its first parent. Excerpts omit surrounding code but retain the source shown at that revision. A commit can contain multiple distinct refactorings, so entries 2 and 3 intentionally share a commit link.

The Feature Envy change exists on a separate branch and is not present in the current checkout. The other four entries describe changes incorporated into this branch. Test names below identify relevant existing coverage; documenting an entry does not mean those tests were rerun for this documentation-only change.

## 1. Feature Envy: move nutrition totals to the nutrition module

**Commit:** [d5ffc63](https://github.com/zevgaslin/Remy/commit/d5ffc63da448cc9480132af5bd0cf526402d7784)  
**Files:** `frontend/src/components/CalendarPanel.jsx`, `frontend/src/utils/nutritionGoals.js`  
**Status:** Implemented on `origin/SCRUM-76-identify-1-code-smell-and-fix-it`; this commit is not an ancestor of the current branch.

**Problem:** The calendar directly accessed four nutrient fields while also resolving meal slots, coupling calendar behavior to the nutrition schema.

**Refactoring:** Move Method / Information Expert: keep slot selection in the calendar and move nutrient summation beside `NUTRIENTS`.

**Before** (commit parent):

```jsx
export function getDailyNutritionTotal(date, meals, mealSlots = DEFAULT_MEAL_SLOTS) {
  const totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  const dKey = dateKey(date);
  mealSlots.forEach((slot) => {
    const recipe = meals[`${dKey}::${slot.id}`] ?? meals[`${dKey}-${slot.id}`];
    if (recipe && recipe.nutrition) {
      totals.calories += recipe.nutrition.calories || 0;
      totals.protein += recipe.nutrition.protein || 0;
      totals.carbs += recipe.nutrition.carbs || 0;
      totals.fat += recipe.nutrition.fat || 0;
    }
  });
  return totals;
}
```

**After** (linked commit):

```jsx
export function getDailyNutritionTotal(date, meals, mealSlots = DEFAULT_MEAL_SLOTS) {
  const dKey = dateKey(date);
  const plannedRecipes = mealSlots.map(
    (slot) => meals[`${dKey}::${slot.id}`] ?? meals[`${dKey}-${slot.id}`]
  );
  return sumRecipeNutrition(plannedRecipes);
}
```

```js
export function sumRecipeNutrition(recipes = []) {
  const totals = Object.fromEntries(NUTRIENTS.map(({ key }) => [key, 0]));
  recipes.forEach((recipe) => {
    if (!recipe?.nutrition) return;
    NUTRIENTS.forEach(({ key }) => {
      totals[key] += recipe.nutrition[key] || 0;
    });
  });
  return totals;
}

```

**Result and verification:** The historical commit centralizes summation and derives nutrient keys from the shared schema. It preserves current and legacy slot-key lookups and skips recipes without nutrition. The current checkout still contains inline summation, so this entry records the separate-branch implementation rather than claiming it is integrated.

## 2. Long Method: extract random recipe matching

**Commit:** [3f38702](https://github.com/zevgaslin/Remy/commit/3f38702790b1b6d00d4643aeb5e6615c3d768500)  
**Files:** `backend/src/main/java/com/remy/backend/service/RecipeMatchingService.java`, `backend/src/main/java/com/remy/backend/repository/RecipeQueryRepository.java`  
**Status:** Present in the current branch, with later changes where noted.

**Problem:** `search()` handled candidate loading, preference filtering, random selection, recipe loading, and scoring in one branch. All candidate IDs were transferred to Java to choose one.

**Refactoring:** Extract Method: delegate to `randomMatch(...)` and select a single ID in PostgreSQL.

**Before** (commit parent):

```java
        if (request.isRandom()) {
            List<Long> candidateIds;
            if (requestedPreferences.isEmpty()) {
                candidateIds = recipeRepository.findAllRecipeIds();
            } else {
                PreferenceCriterion pref = requestedPreferences.get(0);
                candidateIds = recipeRepository.findRecipeIdsByPreference(normalize(pref.getName()), normalize(pref.getValue()));
            }

            if (candidateIds.isEmpty()) {
                return List.of();
            }

            Long randomId = candidateIds.get(new Random().nextInt(candidateIds.size()));
            return loadInOrder(List.of(randomId)).stream()
                    .map(recipe -> score(recipe, availableIngredients, requestedPreferences))
                    .toList();
        }
```

**After** (linked commit):

```java
        if (request.isRandom()) {
            return randomMatch(availableIngredients, requestedPreferences);
        }
```

```java
    private List<RecipeMatchResponse> randomMatch(
            Set<String> ingredients, List<PreferenceCriterion> preferences) {
        PreferenceCriterion preference = preferences.isEmpty() ? null : preferences.get(0);
        return recipeQueryRepository.randomId(preference)
                .map(id -> loadInOrder(List.of(id)).stream()
                        .map(recipe -> score(recipe, ingredients, preferences))
                        .toList())
                .orElseGet(List::of);
    }
```

**Result and verification:** The extracted method delegates to `RecipeQueryRepository.randomId(...)`, whose parameterized query uses `ORDER BY random() LIMIT 1`. At most one ID crosses the connection. `PostgresRecipeSearchTest.randomSelectionReturnsOneRecipeAndHonorsTheDiet()` covers one-result selection, preference filtering, and no matches. Later scoring signatures include expiring ingredients; these excerpts preserve the linked commit.

## 3. Duplicated Code: share the pantry-loading hook

**Commit:** [3f38702](https://github.com/zevgaslin/Remy/commit/3f38702790b1b6d00d4643aeb5e6615c3d768500)  
**Files:** `frontend/src/hooks/useRecipes.js`, `frontend/src/components/IngredientsPanel.jsx`, `frontend/src/hooks/useIngredients.js`  
**Status:** Present in the current branch, with later changes where noted.

**Problem:** The recipe hook and ingredients panel separately fetched pantry data and maintained loading/error and cleanup logic.

**Refactoring:** Extract Shared Hook: put the pantry-loading lifecycle in `useIngredients(token)` and let each caller consume its results.

**Before** (commit parent):

```js
  useEffect(() => {
    let active = true;
    setCurrentIngredients([]);
    if (token) {
      getMyIngredients(token)
        .then(data => { if (active) setCurrentIngredients(data.map(item => item.name).filter(Boolean)); })
        .catch(() => { if (active) setCurrentIngredients([]); });
    }
    return () => { active = false; };
  }, [token]);
```

**After** (linked commit):

```js
  const { ingredients: pantryIngredients } = useIngredients(token);
  const currentIngredients = pantryIngredients.map(item => item.name).filter(Boolean);
```

```jsx
  const { ingredients, setIngredients, loading, error } = useIngredients(currentUser?.token);
```

**Result and verification:** Both consumers now use the same hook implementation. The service shares pending requests and caches successful pantry reads for 30 seconds per token, invalidates after mutations, and retries failures. `ingredientServices.cache.test.js` covers request sharing, account isolation, expiration, invalidation, and retries. State remains local to each hook consumer.

## 4. Repeated view conditionals: delegate through calendar strategies

**Commit:** [9339299](https://github.com/zevgaslin/Remy/commit/93392998a9fd71cc3994817cfc3f642075926798)  
**Files:** `frontend/src/components/CalendarPanel.jsx`  
**Status:** Present in the current branch, with later changes where noted.

**Problem:** Calendar date generation and rendering used separate checks of the same view names, so changing views required coordinated edits in multiple branches.

**Refactoring:** Replace view-specific conditionals with Strategy objects: each registry entry supplies `getDays` and a compatible rendering `Component`.

**Before** (commit parent):

```jsx
 const days = useMemo(() => {
   if (view === 'day') return [today];
   if (view === 'week') return buildWeekDays(today);
   if (view === 'next7') return buildNext7Days(today);
   return buildMonthDays(today);
 }, [view, today]);
```

**After** (linked commit):

```jsx
export const VIEW_STRATEGIES = {
  day: {
    id: 'day',
    label: 'Today',
    getDays: buildDay,
    Component: DayViewStrategy,
  },
  week: {
    id: 'week',
    label: 'This Week',
    getDays: buildWeekDays,
    Component: MultiDayMealGridStrategy,
  },
  next7: {
    id: 'next7',
    label: 'Next 7 Days',
    getDays: buildNext7Days,
    Component: MultiDayMealGridStrategy,
  },
  month: {
    id: 'month',
    label: 'Month',
    getDays: buildMonthDays,
    Component: MonthViewStrategy,
  },
};
```

```jsx
  const activeStrategy = VIEW_STRATEGIES[view] || VIEW_STRATEGIES.day;
  const ActiveViewComponent = activeStrategy.Component;

  // Delegate date calculation to the active strategy
  const days = useMemo(
    () => activeStrategy.getDays(today),
    [activeStrategy, today]
  );
```

**Result and verification:** The context delegates date calculation and rendering through the selected registry entry, with a day fallback. Week and Next 7 Days reuse a renderer with different date calculations. `CalendarPanel.test.jsx` checks switching among all four strategies. This commit also adds meal-slot and timeline features; the excerpts isolate its strategy refactoring.

## 5. Recipe retrieval coupling: introduce a read facade

**Commit:** [ac041b1](https://github.com/zevgaslin/Remy/commit/ac041b1197871775801451df650a20c9bdc34531)  
**Files:** `backend/src/main/java/com/remy/backend/service/RecipeManagementService.java`, `backend/src/main/java/com/remy/backend/repository/RecipeReadRepository.java`  
**Status:** Present in the current branch, with later changes where noted.

**Problem:** Recipe reads used JPA entity fetching. Specialized SQL aggregation and JSON mapping needed an encapsulated read path so service callers would not coordinate retrieval details.

**Refactoring:** Introduce Facade and separate read/write paths: `RecipeReadRepository` returns recipes through `list()` and `findInOrder(...)`, while updates continue to load managed JPA entities.

**Before** (commit parent):

```java
    @Transactional(readOnly=true)
    public List<Recipe> list() { return recipes.findAll(Sort.by(Sort.Direction.DESC,"id")); }
    @Transactional(readOnly=true)
    public Recipe get(Long id) {
        return recipes.findByIdIn(List.of(id)).stream().findFirst()
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Recipe not found."));
    }
```

**After** (linked commit):

```java
    @Transactional(readOnly=true)
    public List<Recipe> list() { return reads.list(); }
    @Transactional(readOnly=true)
    public Recipe get(Long id) {
        return reads.findInOrder(List.of(id)).stream().findFirst()
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Recipe not found."));
    }
    private Recipe getForUpdate(Long id) {
        return recipes.findByIdIn(List.of(id)).stream().findFirst()
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Recipe not found."));
    }
```

**Result and verification:** The facade aggregates child rows separately, executes JDBC queries, and parses JSON, returning one result row per recipe. `getForUpdate(...)` retains managed entity loading for mutations. `RecipeReadRepositoryTest.optimizedRowsPreserveTheExistingApiDataAndOrdering()` compares returned recipe data and checks requested-ID ordering and empty input. Later community-ranking additions do not appear in these historical excerpts.
