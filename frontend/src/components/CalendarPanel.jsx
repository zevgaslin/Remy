import { getRecipeById } from '../services/recipeServices';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MealEatenControl } from '../context/MealLogContext';
import { useRecipeHover } from '../hooks/useRecipeHover';
import RecipeHoverPopover from './RecipeHoverPopover';
import RecipeIllustration from './RecipeIllustration';
import { useRecipes } from '../hooks/useRecipes';
import { useSupplements } from '../hooks/useSupplements';
import {
  SUPPLEMENT_FREQUENCIES,
  SUPPLEMENT_TIMING_OPTIONS,
  collectSupplementEffects,
  getScheduledSupplementsForDate,
  getSupplementNutritionTotals,
  getSupplementTimeInfo,
} from '../services/supplementServices';
import { DEFAULT_GOALS, NUTRIENTS } from '../utils/nutritionGoals';
import { useCalendarPlan } from '../hooks/useCalendarPlan';

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const DEFAULT_MEAL_SLOTS = [
  { id: 'breakfast', label: 'Breakfast', time: '08:00', hour: 8 },
  { id: 'lunch', label: 'Lunch', time: '12:00', hour: 12 },
  { id: 'snack', label: 'Snack', time: '15:00', hour: 15 },
  { id: 'dinner', label: 'Dinner', time: '18:00', hour: 18 },
];

const SLOT_TO_HOUR = {
  breakfast: 8,
  lunch: 12,
  snack: 15,
  dinner: 18,
};

function formatHour(h, showMidnight = true) {
  const normalized = ((h % 24) + 24) % 24;
  if (normalized === 0) return showMidnight ? '12 AM' : '';
  if (normalized === 12) return '12 PM';
  return normalized < 12 ? `${normalized} AM` : `${normalized - 12} PM`;
}

function formatHourRange(startHour, endHour) {
  // endHour === 23 represents 11:00 PM - 12:00 AM (midnight at the end of the day)
  const displayEndHour = endHour === 23 ? 24 : endHour;
  return `${formatHour(startHour, true)} – ${formatHour(displayEndHour, true)}`;
}

function formatTimeString(timeStr) {
  if (!timeStr) return '';
  const [hStr, mStr] = timeStr.split(':');
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return timeStr;
  const m = mStr || '00';
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return m === '00' ? `${hour12} ${period}` : `${hour12}:${m} ${period}`;
}

function parseHourFromTime(timeStr, fallback = 12) {
  if (!timeStr) return fallback;
  const h = parseInt(timeStr.split(':')[0], 10);
  return Number.isNaN(h) ? fallback : Math.min(Math.max(h, 0), 23);
}

function startOfWeek(date) {
  const d = new Date(date);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, amount) {
  const d = new Date(date);
  d.setDate(d.getDate() + amount);
  return d;
}

function buildDay(anchor) {
  return [anchor];
}

function buildWeekDays(anchor) {
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

function buildNext7Days(anchor) {
  return Array.from({ length: 7 }, (_, i) => addDays(anchor, i));
}

function buildMonthDays(anchor) {
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = startOfWeek(firstOfMonth);
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}

function isSameDay(a, b) {
  return a.toDateString() === b.toDateString();
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function getMealServings(recipe) {
  const parsed = Number(recipe?.plannedServings);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export function getDailyNutritionTotal(date, meals, mealSlots = DEFAULT_MEAL_SLOTS, supplements = []) {
  const totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  const dKey = dateKey(date);
  mealSlots.forEach((slot) => {
    const recipe = meals[`${dKey}::${slot.id}`] ?? meals[`${dKey}-${slot.id}`];
    if (recipe && recipe.nutrition) {
      const servings = getMealServings(recipe);
      totals.calories += (recipe.nutrition.calories || 0) * servings;
      totals.protein += (recipe.nutrition.protein || 0) * servings;
      totals.carbs += (recipe.nutrition.carbs || 0) * servings;
      totals.fat += (recipe.nutrition.fat || 0) * servings;
    }
  });
  if (Array.isArray(supplements) && supplements.length > 0) {
    const suppTotals = getSupplementNutritionTotals(supplements, date);
    totals.calories += suppTotals.calories;
    totals.protein += suppTotals.protein;
    totals.carbs += suppTotals.carbs;
    totals.fat += suppTotals.fat;
  }
  totals.calories = Math.round(totals.calories * 100) / 100;
  totals.protein = Math.round(totals.protein * 100) / 100;
  totals.carbs = Math.round(totals.carbs * 100) / 100;
  totals.fat = Math.round(totals.fat * 100) / 100;
  return totals;
}

export function getNutritionGoalColor(totals, goals = DEFAULT_GOALS) {
  const activeNutrients = NUTRIENTS.filter(({ key }) => (goals?.[key] ?? 0) > 0);
  if (activeNutrients.length === 0) return 'green';

  const totalDeviation = activeNutrients.reduce((sum, { key }) => {
    const goal = goals[key];
    const actual = totals?.[key] ?? 0;
    return sum + Math.abs(actual - goal) / goal;
  }, 0);

  const avgDeviation = Number((totalDeviation / activeNutrients.length).toFixed(6));

  if (avgDeviation > 0.4) return 'red';
  if (avgDeviation > 0.2) return 'orange';
  if (avgDeviation > 0.1) return 'yellow';
  return 'green';
}

export function DailyNutritionSummary({ totals, goals = DEFAULT_GOALS, supplementEffects = [] }) {
  return (
    <div className="daily-nutrition-summary">
      <div className="daily-nutrition-title" title="Recipe nutrition may include estimated ingredients, quantities and servings.">Planned vs goal · estimated</div>
      {NUTRIENTS.map(({ key, label, short, unit, suffix }) => {
        const value = totals[key];
        const goal = goals[key];
        const percent = goal > 0 ? Math.round((value / goal) * 100) : 0;
        const over = value > goal;
        return (
          <div
            key={key}
            className={`nutrient-row${over ? ' nutrient-row--over' : ''}`}
            title={`${value} of ${goal} ${unit} ${label.toLowerCase()} goal`}
          >
            <div className="nutrient-row-text">
              <span>
                {short}: {value}
                {suffix}
              </span>
              <span className="nutrient-percent">
                {percent}%{over ? ' · over' : ''}
              </span>
            </div>
            <div
              className="nutrient-bar"
              role="progressbar"
              aria-label={`${label}: ${value} of ${goal} ${unit}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(percent, 100)}
            >
              <div
                className="nutrient-bar-fill"
                style={{ width: `${Math.min(percent, 100)}%` }}
              />
            </div>
          </div>
        );
      })}
      {supplementEffects.length > 0 && (
        <ul className="supplement-effects-list daily-supplement-effects" aria-label="Daily supplement effects">
          {supplementEffects.map((effect, idx) => {
            const text = typeof effect === 'string' ? effect : effect.text;
            const key = typeof effect === 'string' ? `${idx}-${effect}` : effect.id || `${idx}-${text}`;
            return (
              <li key={key} className="supplement-effect-box">
                {text}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function RecipePickerPopup({ x, y, onClose, onSelect }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const { recipes, loading, error, refresh, loadMore, hasMore } = useRecipes(undefined, { mode: 'catalog', query: debouncedQuery });
  const [selectError, setSelectError] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const selectController = useRef(null);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  useEffect(() => () => selectController.current?.abort(), []);
  async function selectRecipe(recipe) {
    if (selecting) return;
    if (!recipe.summary) { onSelect(recipe); return; }
    setSelecting(true);
    setSelectError(null);
    const controller = new AbortController();
    selectController.current = controller;
    try {
      const full = await getRecipeById(recipe.id, { signal: controller.signal });
      if (!controller.signal.aborted) onSelect(full);
    } catch (reason) {
      if (!controller.signal.aborted) setSelectError(reason.message || 'Could not load recipe. Select it to retry.');
    } finally {
      if (!controller.signal.aborted) setSelecting(false);
    }
  }

  const filteredRecipes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return recipes;
    return recipes.filter((r) => r.name?.toLowerCase().includes(query));
  }, [recipes, searchQuery]);

  return (
    <>
      <div
        style={{ position: 'fixed', inset: 0, zIndex: 999 }}
        onClick={onClose}
      />
      <div
        className="recipe-picker-popup"
        style={{
          position: 'fixed',
          top: `clamp(8px, ${Math.max(8, y)}px, max(8px, calc(100dvh - 316px)))`,
          left: `clamp(8px, ${Math.max(8, x)}px, max(8px, calc(100vw - 258px)))`,
          background: 'var(--bg)',
          color: 'var(--text-h)',
          border: '1px solid var(--border)',
          zIndex: 1000,
          padding: '12px',
          borderRadius: '8px',
          width: '250px',
          maxWidth: 'calc(100vw - 16px)',
          boxSizing: 'border-box',
          maxHeight: 'min(300px, calc(100dvh - 16px))',
          overflowY: 'auto',
          boxShadow: 'var(--shadow)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginBottom: '8px',
            fontWeight: 'bold',
          }}
        >
          <span>Select a Recipe</span>
          <button
            onClick={onClose}
            style={{ border: 'none', background: 'none', cursor: 'pointer' }}
          >
            ✕
          </button>
        </div>
        <div style={{ marginBottom: '8px' }}>
          <input
            type="search"
            className="recipe-picker-search"
            aria-label="Search recipes"
            placeholder="Search recipes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '6px 8px',
              borderRadius: '4px',
              border: '1px solid var(--border)',
              boxSizing: 'border-box',
              fontSize: '0.85rem',
            }}
          />
        </div>
        {!error && (
          <button type="button" onClick={refresh} disabled={loading}>
            Refresh recipes
          </button>
        )}

        {selecting && <p role="status">Loading selected recipe...</p>}
        {selectError && <p role="alert">{selectError}</p>}
        {loading ? (
          <p style={{ fontSize: '0.9rem', color: 'var(--text)' }}>Loading recipes...</p>
        ) : error ? (
          <div role="alert">
            <p>{error}</p>
            <button type="button" onClick={refresh}>
              Retry loading recipes
            </button>
          </div>
        ) : recipes.length === 0 ? (
          <p>{searchQuery.trim() ? 'No matching recipes found.' : 'No recipes are available yet.'}</p>
        ) : filteredRecipes.length === 0 ? (
          <p>No matching recipes found.</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {filteredRecipes.map((r) => (
              <li
                key={r.id}
                style={{
                  padding: '8px',
                  borderBottom: '1px solid var(--border)',
                  cursor: 'pointer',
                  fontSize: '0.9rem',
                }}
                onClick={() => selectRecipe(r)}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--code-bg)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              >
                {r.name}
                {r.nutrition?.calories != null && (
                  <span className="recipe-picker-calories">
                    {' '}
                    · {r.nutrition.calories} kcal
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {hasMore && <button type="button" onClick={loadMore} disabled={loading || searchQuery.trim() !== debouncedQuery}>Load more recipes</button>}
      </div>
    </>
  );
}

function AddMealModal({ day, showApplyAllOption, onClose, onAdd }) {
  const [label, setLabel] = useState('');
  const [time, setTime] = useState('12:00');
  const [applyToAll, setApplyToAll] = useState(false);

  function handleSubmit(e) {
    e.preventDefault();
    const trimmedLabel = label.trim() || 'Custom Meal';
    onAdd({
      label: trimmedLabel,
      time: time || '12:00',
      applyToAll,
    });
  }

  return (
    <>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'var(--backdrop)',
          zIndex: 999,
        }}
        onClick={onClose}
      />
      <div
        className="add-meal-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Add Meal for ${day.toDateString()}`}
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: 'var(--bg)',
          color: 'var(--text-h)',
          border: '1px solid var(--border)',
          borderRadius: '8px',
          padding: '16px',
          width: '300px',
          maxWidth: 'calc(100vw - 32px)',
          boxSizing: 'border-box',
          maxHeight: 'calc(100dvh - 32px)',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          zIndex: 1000,
          boxShadow: 'var(--shadow)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '12px',
            fontWeight: 'bold',
          }}
        >
          <span>
            Add Meal ({day.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })})
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: '1rem' }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.9rem' }}>
            <span>Meal Name</span>
            <input
              type="text"
              placeholder="e.g., Pre-Workout, Late Snack"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              autoFocus
              required
              style={{ padding: '6px 8px', borderRadius: '4px', border: '1px solid var(--border)' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.9rem' }}>
            <span>Time</span>
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              required
              style={{ padding: '6px 8px', borderRadius: '4px', border: '1px solid var(--border)' }}
            />
          </label>

          {showApplyAllOption && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.9rem',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
              />
              <span>Add this meal to all 7 days of the week</span>
            </label>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '6px 12px',
                borderRadius: '4px',
                border: '1px solid var(--border)',
                background: 'var(--code-bg)',
                color: 'var(--text-h)',
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              style={{
                padding: '6px 12px',
                borderRadius: '4px',
                border: 'none',
                background: 'var(--accent)',
                color: 'var(--on-accent)',
                cursor: 'pointer',
              }}
            >
              Add Meal
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

function AddCalendarSupplementModal({ supplements = [], onClose, onAdd }) {
  const [selectedId, setSelectedId] = useState(() => supplements[0]?.id ?? '');
  const selectedSupplement = supplements.find((s) => s.id === selectedId) ?? supplements[0] ?? null;
  const [frequency, setFrequency] = useState(() => selectedSupplement?.frequency || 'daily');
  const [timeOfDay, setTimeOfDay] = useState(() => getSupplementTimeInfo(selectedSupplement).time);
  const [withFood, setWithFood] = useState(() => Boolean(selectedSupplement?.withFood));

  function handleSelectChange(id) {
    setSelectedId(id);
    const next = supplements.find((s) => s.id === id);
    if (next) {
      setFrequency(next.frequency || 'daily');
      setTimeOfDay(getSupplementTimeInfo(next).time);
      setWithFood(Boolean(next.withFood));
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!selectedSupplement) return;
    onAdd({
      ...selectedSupplement,
      frequency,
      timeOfDay,
      withFood,
      addToGoals: true,
      addToCalendar: true,
    });
  }

  return (
    <>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'var(--backdrop)',
          zIndex: 999,
        }}
        onClick={onClose}
      />
      <div
        className="add-supplement-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Add Supplement to Calendar"
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: 'var(--bg)',
          color: 'var(--text-h)',
          border: '1px solid var(--border)',
          borderRadius: '8px',
          padding: '16px',
          width: '360px',
          maxWidth: 'calc(100vw - 32px)',
          maxHeight: 'calc(100dvh - 32px)',
          overflowY: 'auto',
          boxSizing: 'border-box',
          overscrollBehavior: 'contain',
          zIndex: 1000,
          boxShadow: 'var(--shadow)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '12px',
            fontWeight: 'bold',
          }}
        >
          <span>Add Supplement to Calendar</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close supplement modal"
            style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: '1rem' }}
          >
            ✕
          </button>
        </div>

        {supplements.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ margin: 0, fontSize: '0.9rem' }}>
              No supplements in your pantry yet. Add supplements in the Pantry tab first.
            </p>
            <button
              type="button"
              onClick={onClose}
              style={{
                alignSelf: 'flex-end',
                padding: '6px 12px',
                borderRadius: '4px',
                border: '1px solid var(--border)',
                background: 'var(--code-bg)',
                color: 'var(--text-h)',
                cursor: 'pointer',
              }}
            >
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem' }}>
              <span>Pantry Supplement</span>
              <select
                aria-label="Pantry Supplement"
                value={selectedSupplement?.id ?? ''}
                onChange={(e) => handleSelectChange(e.target.value)}
                style={{ padding: '6px 8px', borderRadius: '4px', border: '1px solid var(--border)' }}
              >
                {supplements.map((supp) => (
                  <option key={supp.id} value={supp.id}>
                    {supp.name} ({supp.dosage})
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem' }}>
              <span>Frequency</span>
              <select
                aria-label="Supplement Frequency"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
                style={{ padding: '6px 8px', borderRadius: '4px', border: '1px solid var(--border)' }}
              >
                {SUPPLEMENT_FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem' }}>
              <span>Time</span>
              <select
                aria-label="Supplement Time"
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value)}
                style={{ padding: '6px 8px', borderRadius: '4px', border: '1px solid var(--border)' }}
              >
                {SUPPLEMENT_TIMING_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}>
              <input type="checkbox" checked={withFood} onChange={(e) => setWithFood(e.target.checked)} />
              <span>Take with food</span>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: '6px 12px',
                  borderRadius: '4px',
                  border: '1px solid var(--border)',
                  background: 'var(--code-bg)',
                  color: 'var(--text-h)',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{
                  padding: '6px 12px',
                  borderRadius: '4px',
                  border: 'none',
                  background: 'var(--accent)',
                  color: 'var(--on-accent)',
                  cursor: 'pointer',
                }}
              >
                Save Supplement
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

function SupplementChipList({ supplements = [], day, onToggleTaken }) {
  if (!supplements || supplements.length === 0) return null;
  const dKey = dateKey(day);
  return (
    <div className="calendar-supplement-list" aria-label={`Supplements on ${dKey}`}>
      {supplements.map((supp) => {
        const taken = Array.isArray(supp.takenDates) && supp.takenDates.includes(dKey);
        const timeLabel = formatTimeString(getSupplementTimeInfo(supp).time);
        return (
          <div key={supp.id} className={`calendar-supplement-chip${taken ? ' taken' : ''}`}>
            <div className="calendar-supplement-info">
              <span className="calendar-supplement-name">
                {timeLabel} · {supp.name} ({supp.dosage})
              </span>
              {supp.withFood && <span className="calendar-supplement-note">Take with food</span>}
              {supp.effects?.length > 0 && (
                <div className="calendar-supplement-effects">
                  {supp.effects.map((eff, idx) => (
                    <span key={idx} className="supplement-effect-box">
                      {eff}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {onToggleTaken && (
              <button
                type="button"
                className="calendar-supplement-taken-btn"
                aria-label={taken ? `Undo taken ${supp.name} on ${dKey}` : `Mark ${supp.name} taken on ${dKey}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleTaken(supp.id, dKey);
                }}
              >
                {taken ? '✓ Taken' : 'Take'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function MealCell({
  recipe,
  slotLabel,
  slotTime,
  day,
  slotId,
  onAddClick,
  onRemoveSlot,
  onClearRecipe,
  onChangeServings,
}) {
  const { visible, coords, triggerProps } = useRecipeHover();
  const formattedTime = formatTimeString(slotTime);
  const displayLabel = formattedTime ? `${slotLabel} (${formattedTime})` : slotLabel;

  const deleteSlotButton = onRemoveSlot && (
    <button
      type="button"
      className="remove-meal-cell-btn"
      aria-label={recipe
        ? `Clear ${slotLabel} recipe on ${day.toDateString()}`
        : `Remove ${slotLabel} on ${day.toDateString()}`}
      title={recipe ? 'Remove the recipe but keep this meal time' : `Remove ${slotLabel} for this day`}
      onClick={(e) => {
        e.stopPropagation();
        if (recipe) onClearRecipe?.(day, slotId);
        else onRemoveSlot(day, slotId);
      }}
      style={{
        position: 'absolute',
        top: '2px',
        right: '4px',
        border: 'none',
        background: 'transparent',
        cursor: 'pointer',
        fontSize: '0.85rem',
        lineHeight: 1,
        padding: '2px 4px',
        color: 'var(--text)',
        zIndex: 2,
      }}
    >
      ×
    </button>
  );

  if (!recipe) {
    return (
      <div className="meal-cell empty" style={{ position: 'relative' }}>
        {deleteSlotButton}
        <button
          type="button"
          className="meal-add-button"
          aria-label={`Add ${slotLabel} for ${day.toDateString()}`}
          onClick={(e) => onAddClick(e, day, slotId)}
        >
          <span className="event-label">{displayLabel}</span>
          <span className="add-icon">+</span>
        </button>
      </div>
    );
  }

  return (
    <div className="meal-cell filled" style={{ position: 'relative' }}>
      {deleteSlotButton}
      <div className="meal-chip" {...triggerProps}>
        <RecipeIllustration name={recipe.name || recipe.document?.name} size={40} />
        <div className="meal-chip-text">
        <div className="event-label">{displayLabel}</div>
        <div className="event-title">{recipe.name}</div>
        </div>
      </div>
      {onClearRecipe && (
        <button
          type="button"
          className="meal-clear-recipe-btn"
          aria-label={`Remove ${recipe.name} from ${slotLabel} on ${day.toDateString()}`}
          title="Remove the recipe but keep this meal time"
          onClick={(e) => {
            e.stopPropagation();
            onClearRecipe(day, slotId);
          }}
        >
          Remove recipe
        </button>
      )}
      <MealEatenControl recipe={recipe} day={day} slot={slotId} onChangeServings={onChangeServings} />
      {visible && <RecipeHoverPopover recipe={recipe} coords={coords} />}
    </div>
  );
}

function useToday() {
  const [today, setToday] = useState(() => new Date());

  useEffect(() => {
    const msUntilMidnight = new Date().setHours(24, 0, 0, 0) - Date.now();
    let dailyInterval;
    const midnightTimeout = setTimeout(() => {
      setToday(new Date());
      dailyInterval = setInterval(() => setToday(new Date()), 24 * 60 * 60 * 1000);
    }, msUntilMidnight);

    return () => {
      clearTimeout(midnightTimeout);
      clearInterval(dailyInterval);
    };
  }, []);

  return today;
}

function useCurrentTimeProgress() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const updateProgress = () => {
      const now = new Date();
      const percent = ((now.getHours() * 60 + now.getMinutes()) / (24 * 60)) * 100;
      setProgress(percent);
    };

    updateProgress();
    const interval = setInterval(updateProgress, 60000);
    return () => clearInterval(interval);
  }, []);

  return progress;
}

/* ==========================================================================
   Concrete View Render Strategies
   ========================================================================== */

function MonthViewStrategy({
  days,
  today,
  getDaySlots = () => DEFAULT_MEAL_SLOTS,
  plannedMeals = {},
  plannedDateKeys = new Set(),
  goals = DEFAULT_GOALS,
  supplements = [],
}) {
  return (
    <div className="calendar-grid month">
      {WEEKDAY_LABELS.map((label) => (
        <div key={label} className="calendar-weekday">
          {label}
        </div>
      ))}
      {days.map((day) => {
        const dKey = dateKey(day);
        const hasPlannedMeals = plannedDateKeys.has(dKey);
        const goalColor = hasPlannedMeals
          ? getNutritionGoalColor(
              getDailyNutritionTotal(day, plannedMeals, getDaySlots(day), supplements),
              goals
            )
          : null;

        return (
          <div
            key={dKey}
            data-goal-color={goalColor || undefined}
            className={
              'calendar-day' +
              (isSameDay(day, today) ? ' today' : '') +
              (day.getMonth() !== today.getMonth() ? ' outside' : '') +
              (goalColor ? ` calendar-day--${goalColor} ${goalColor}` : '')
            }
          >
            <span className="calendar-day-number">{day.getDate()}</span>
            {hasPlannedMeals && <span className="meal-dot" />}
          </div>
        );
      })}
    </div>
  );
}

function DayViewStrategy({
  today,
  timeProgress,
  getDaySlots,
  plannedMeals,
  goals,
  supplements = [],
  onToggleSupplementTaken,
  onOpenPopup,
  onOpenAddMealModal,
  onOpenAddSupplementModal,
  onRemoveMealSlotForDay,
  onClearMealForDay,
  onChangeMealServings,
}) {
  const mealSlots = getDaySlots(today);
  const dKey = dateKey(today);
  const daySupplements = getScheduledSupplementsForDate(supplements, today);
  const dayEffects = collectSupplementEffects(supplements, { date: today });

  // Build compressed timeline rows starting at 12 AM (hour 0) and ending at 12 AM (hour 24)
  const timelineRows = useMemo(() => {
    const hoursWithEvents = Array.from({ length: 24 }, (_, hour) => {
      const mealsThisHour = mealSlots.filter((slot, index) => {
        const slotHour =
          slot.hour !== undefined
            ? slot.hour
            : SLOT_TO_HOUR[slot.id] !== undefined
            ? SLOT_TO_HOUR[slot.id]
            : parseHourFromTime(slot.time, Math.min(20 + index, 23));
        return slotHour === hour;
      });
      const suppsThisHour = daySupplements.filter((supp) => getSupplementTimeInfo(supp).hour === hour);
      return { hour, meals: mealsThisHour, supplements: suppsThisHour };
    });

    const rows = [];
    let i = 0;

    while (i < 24) {
      if (hoursWithEvents[i].meals.length > 0 || hoursWithEvents[i].supplements.length > 0) {
        rows.push({
          type: 'single',
          startHour: i,
          endHour: i,
          label: formatHour(i, true),
          meals: hoursWithEvents[i].meals,
          supplements: hoursWithEvents[i].supplements,
        });
        i += 1;
      } else {
        let end = i;
        while (
          end + 1 < 24 &&
          hoursWithEvents[end + 1].meals.length === 0 &&
          hoursWithEvents[end + 1].supplements.length === 0
        ) {
          end += 1;
        }

        const unusedCount = end - i + 1;

        if (unusedCount > 2) {
          // Minimum gap > 2 hours (3+ unused hours) -> combine into a single range row
          rows.push({
            type: 'range',
            startHour: i,
            endHour: end,
            label: formatHourRange(i, end),
            meals: [],
            supplements: [],
          });
        } else {
          // 1 or 2 unused hours -> keep as individual single-hour rows
          for (let h = i; h <= end; h += 1) {
            rows.push({
              type: 'single',
              startHour: h,
              endHour: h,
              label:
                h === 23
                  ? `${formatHour(23, true)} – ${formatHour(24, true)}`
                  : formatHour(h, true),
              meals: [],
              supplements: [],
            });
          }
        }
        i = end + 1;
      }
    }

    return rows;
  }, [mealSlots, daySupplements]);

  // Calculate current hour & minute from timeProgress so the indicator aligns with compressed rows
  const totalMinutesToday = (timeProgress / 100) * (24 * 60);
  const currentHour = Math.min(Math.floor(totalMinutesToday / 60), 23);
  const currentMinute = totalMinutesToday % 60;
  const isTodayView = isSameDay(today, new Date());

  return (
    <div
      className="calendar-grid day-timeline-wrapper"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        width: 'calc(100% - 16px)',
        margin: '0 auto',
        boxSizing: 'border-box',
      }}
    >
      <div className="day-timeline-header">
        <div
          className="time-spacer"
        />
        <div
          className="day-header-content today"
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flex: 1,
          }}
        >
          <span className="calendar-day-name">
            {today.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase()}
          </span>
          <span className="calendar-day-number">{today.getDate()}</span>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: '6px' }}>
            {onOpenAddSupplementModal && (
              <button
                type="button"
                className="add-meal-slot"
                onClick={() => onOpenAddSupplementModal(today)}
                style={{
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  padding: '4px 10px',
                  cursor: 'pointer',
                }}
              >
                + Add Supplement
              </button>
            )}
            <button
              type="button"
              className="add-meal-slot"
              onClick={() => onOpenAddMealModal(today)}
              style={{
                fontSize: '0.85rem',
                fontWeight: 600,
                padding: '4px 10px',
                cursor: 'pointer',
              }}
            >
              + Add Meals
            </button>
          </div>
        </div>
      </div>

      <div className="day-timeline-scroll-area" style={{ flex: 1, overflowY: 'auto' }}>
        <div className="day-timeline-grid">
          {timelineRows.map((row) => {
            const hasCurrentTime =
              isTodayView &&
              currentHour >= row.startHour &&
              currentHour <= row.endHour;

            const spanHours = row.endHour - row.startHour + 1;
            const rowProgress = hasCurrentTime
              ? (((currentHour - row.startHour) * 60 + currentMinute) /
                  (spanHours * 60)) *
                100
              : 0;

            return (
              <div
                key={`${row.startHour}-${row.endHour}`}
                className={`timeline-hour-row${row.type === 'range' ? ' timeline-hour-range' : ''}${row.meals.length || row.supplements?.length ? ' timeline-hour-row--meal' : ' timeline-hour-row--empty'}`}
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                {hasCurrentTime && (
                  <div
                    className="current-time-indicator"
                    style={{ top: `${rowProgress}%` }}
                  >
                    <div className="current-time-dot" />
                    <div className="current-time-line" />
                  </div>
                )}

                <div
                  className="timeline-axis-label"
                  style={{
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    paddingLeft: '12px',
                    paddingRight: '12px',
                    whiteSpace: 'nowrap',
                    boxSizing: 'border-box',
                  }}
                >
                  <span
                    style={{
                      position: 'static',
                      transform: 'none',
                      whiteSpace: 'nowrap',
                      lineHeight: 1.2,
                    }}
                  >
                    {row.label}
                  </span>
                </div>
                <div className="timeline-grid-cell" style={{ flex: 1 }}>
                  {row.meals.map((slot) => (
                    <div key={slot.id} className="calendar-event-block">
                      <MealCell
                        recipe={
                          plannedMeals[`${dKey}::${slot.id}`] ??
                          plannedMeals[`${dKey}-${slot.id}`]
                        }
                        slotLabel={slot.label}
                        slotTime={slot.time}
                        day={today}
                        slotId={slot.id}
                        onAddClick={onOpenPopup}
                        onRemoveSlot={onRemoveMealSlotForDay}
                        onClearRecipe={onClearMealForDay}
                        onChangeServings={onChangeMealServings}
                      />
                    </div>
                  ))}
                  {row.supplements?.length > 0 && (
                    <SupplementChipList
                      supplements={row.supplements}
                      day={today}
                      onToggleTaken={onToggleSupplementTaken}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div
        className="day-nutrition-footer"
        style={{ borderTop: '1px solid var(--border)', padding: '12px' }}
      >
        <DailyNutritionSummary
          totals={getDailyNutritionTotal(today, plannedMeals, mealSlots, supplements)}
          goals={goals}
          supplementEffects={dayEffects}
        />
      </div>
    </div>
  );
}

function MultiDayMealGridStrategy({
  days,
  today,
  getDaySlots,
  plannedMeals,
  goals,
  supplements = [],
  onToggleSupplementTaken,
  onOpenAddMealModal,
  onRemoveMealSlotForDay,
  onClearMealForDay,
  onChangeMealServings,
  onOpenPopup,
}) {
  const wrapperRef = useRef(null);
  const firstDayKey = days.length ? dateKey(days[0]) : '';

  // On a phone only a couple of days fit, so start the sideways scroll at today.
  useEffect(() => {
    const wrapper = wrapperRef.current;
    const todayHeader = wrapper?.querySelector('.meal-day-header.today');
    if (!wrapper || !todayHeader || wrapper.scrollWidth <= wrapper.clientWidth) return;
    wrapper.scrollLeft = todayHeader.offsetLeft - wrapper.firstElementChild.offsetLeft;
  }, [firstDayKey]);

  return (
    <div className="meal-calendar-wrapper" ref={wrapperRef}>
      <div
        className="meal-calendar"
        style={{
          '--day-count': days.length,
          alignItems: 'stretch',
        }}
      >
        {/* Row 1: Day Headers with top-right "+ Add Meals" button */}
        {days.map((day) => (
          <div
            key={`header-${dateKey(day)}`}
            className={`meal-day-header${isSameDay(day, today) ? ' today' : ''}`}
            style={{
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              paddingTop: '28px',
              paddingBottom: '6px',
              paddingLeft: '4px',
              paddingRight: '4px',
              gap: '2px',
            }}
          >
            <button
              type="button"
              className="add-meal-slot"
              aria-label={`Add meals for ${day.toDateString()}`}
              onClick={() => onOpenAddMealModal(day)}
              style={{
                position: 'absolute',
                top: '4px',
                right: '4px',
                fontSize: '0.85rem',
                fontWeight: 600,
                padding: '4px 10px',
                cursor: 'pointer',
              }}
            >
              + Add Meals
            </button>
            <span className="calendar-day-number">{day.getDate()}</span>
            <span className="calendar-day-name">
              {day.toLocaleDateString(undefined, { weekday: 'short' })}
            </span>
          </div>
        ))}

        {/* Row 2: Independent Meal Columns for each day (shifts up/down dynamically) */}
        {days.map((day) => {
          const dKey = dateKey(day);
          const daySlots = getDaySlots(day);
          const daySupplements = [...getScheduledSupplementsForDate(supplements, day)].sort(
            (a, b) => getSupplementTimeInfo(a).hour - getSupplementTimeInfo(b).hour,
          );

          return (
            <div
              key={`column-${dKey}`}
              className="meal-day-column"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                padding: '4px',
              }}
            >
              {daySlots.map((slot) => (
                <MealCell
                  key={`${slot.id}-${dKey}`}
                  recipe={
                    plannedMeals[`${dKey}::${slot.id}`] ??
                    plannedMeals[`${dKey}-${slot.id}`]
                  }
                  slotLabel={slot.label}
                  slotTime={slot.time}
                  day={day}
                  slotId={slot.id}
                  onAddClick={onOpenPopup}
                  onRemoveSlot={onRemoveMealSlotForDay}
                  onClearRecipe={onClearMealForDay}
                  onChangeServings={onChangeMealServings}
                />
              ))}
              {daySupplements.length > 0 && (
                <SupplementChipList
                  supplements={daySupplements}
                  day={day}
                  onToggleTaken={onToggleSupplementTaken}
                />
              )}
            </div>
          );
        })}

        {/* Row 3: Daily Nutrition Summary Row */}
        {days.map((day) => (
          <div
            key={`nutrition-${dateKey(day)}`}
            className="meal-cell nutrition-cell"
            style={{ borderTop: '2px solid var(--border)', padding: '4px' }}
          >
            <DailyNutritionSummary
              totals={getDailyNutritionTotal(day, plannedMeals, getDaySlots(day), supplements)}
              goals={goals}
              supplementEffects={collectSupplementEffects(supplements, { date: day })}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ==========================================================================
   Strategy Registry
   ========================================================================== */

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

const VIEWS = Object.values(VIEW_STRATEGIES);

/* ==========================================================================
   Context Component (CalendarPanel)
   ========================================================================== */

function CalendarPanelSession({ goals = DEFAULT_GOALS, currentUser = null, selectedDate = null, onToday }) {
  const calendar = useCalendarPlan(currentUser);
  const { supplements, addOrUpdateSupplement, toggleTaken } = useSupplements(currentUser);
  const { plannedMeals, dailyMealSlots } = calendar;
  const [view, setView] = useState('day');
  const actualToday = useToday();
  const today = selectedDate ?? actualToday;
  const timeProgress = useCurrentTimeProgress();

  const [activePopup, setActivePopup] = useState(null);
  const [addMealModalDay, setAddMealModalDay] = useState(null);
  const [addSupplementModalOpen, setAddSupplementModalOpen] = useState(false);

  // Resolve the active strategy (falls back to 'day' if an unknown key is passed)
  const activeStrategy = VIEW_STRATEGIES[view] || VIEW_STRATEGIES.day;
  const ActiveViewComponent = activeStrategy.Component;

  // Delegate date calculation to the active strategy
  const days = useMemo(
    () => activeStrategy.getDays(today),
    [activeStrategy, today]
  );

  // Returns the meal slots for a given date (defaults to Breakfast, Lunch, Snack, Dinner)
  const getDaySlots = useMemo(
    () => (day) => {
      const dKey = dateKey(day);
      return dailyMealSlots[dKey] || DEFAULT_MEAL_SLOTS;
    },
    [dailyMealSlots]
  );

  const plannedDateKeys = useMemo(
    () =>
      new Set(
        Object.keys(plannedMeals).map((key) =>
          key.includes('::') ? key.split('::')[0] : key.slice(0, 10)
        )
      ),
    [plannedMeals]
  );

  const monthLabel = today.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  function handleAddMealForDay({ label, time, applyToAll }) {
    if (!addMealModalDay) return;
    const hour = parseHourFromTime(time, 12);
    const normalizedSlug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0,100);
    const newSlot = { id: `custom-${normalizedSlug}-${time}-${Date.now()}`, label: label.slice(0,100), time, hour };
    const targetDays = applyToAll && days.length === 7 ? days : [addMealModalDay];
    const slots = { ...dailyMealSlots };
    targetDays.forEach(day => {
      const key = dateKey(day);
      slots[key] = [...(slots[key] || DEFAULT_MEAL_SLOTS), newSlot]
        .sort((a,b) => a.time.localeCompare(b.time));
    });
    void calendar.commit({ revision: calendar.revision, plannedMeals, dailyMealSlots: slots });
    setAddMealModalDay(null);
  }

  async function removeMealSlotForDay(day, slotId) {
    const key = dateKey(day);
    const meals = { ...plannedMeals };
    delete meals[`${key}::${slotId}`];
    delete meals[`${key}-${slotId}`];
    await calendar.commit({ revision: calendar.revision, plannedMeals: meals, dailyMealSlots: {
      ...dailyMealSlots, [key]: (dailyMealSlots[key] || DEFAULT_MEAL_SLOTS).filter(slot => slot.id !== slotId),
    }});
  }

  function clearMealForDay(day, slotId) {
    const key = dateKey(day);
    const meals = { ...plannedMeals };
    delete meals[`${key}::${slotId}`];
    delete meals[`${key}-${slotId}`];
    void calendar.commit({ revision: calendar.revision, plannedMeals: meals, dailyMealSlots });
  }

  function handleChangeMealServings(day, slotId, nextServings) {
    const parsed = Number(nextServings);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100) return;
    const key = typeof day === 'string' ? day : dateKey(day);
    const existingKey = plannedMeals[`${key}::${slotId}`] ? `${key}::${slotId}` : `${key}-${slotId}`;
    const existing = plannedMeals[existingKey];
    if (!existing) return;
    if (Number(existing.plannedServings ?? 1) === parsed) return;
    const meals = {
      ...plannedMeals,
      [existingKey]: {
        ...existing,
        plannedServings: parsed,
      },
    };
    void calendar.commit({ revision: calendar.revision, plannedMeals: meals, dailyMealSlots });
  }

  function handleOpenPopup(e, day, slotId) {
    setActivePopup({
      x: e.clientX,
      y: e.clientY,
      day,
      slotId,
    });
  }

  function handleSelectRecipe(recipe) {
    if (!activePopup) return;
    const day = dateKey(activePopup.day);
    const meals = { ...plannedMeals };
    delete meals[`${day}-${activePopup.slotId}`];
    meals[`${day}::${activePopup.slotId}`] = {
      ...recipe,
      plannedServings: getMealServings(recipe),
    };
    void calendar.commit({ revision: calendar.revision, plannedMeals: meals, dailyMealSlots });
    setActivePopup(null);
  }

  function handleAddSupplementFromCalendar(suppData) {
    addOrUpdateSupplement(suppData);
    setAddSupplementModalOpen(false);
  }

  return (
    <section
      className="calendar-panel"
      style={{
        width: 'calc(100% - 24px)',
        margin: '0 auto',
        boxSizing: 'border-box',
      }}
    >
      <div className="calendar-header">
        <h2>{monthLabel}</h2>
        <div className="calendar-view-toggle">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              className={v.id === view ? 'active' : ''}
              onClick={() => { setView(v.id); if (v.id === 'day') onToday?.(); }}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      <div className="calendar-save-status" aria-live="polite">
        {calendar.loading ? 'Loading saved calendar…' : calendar.saving ? 'Saving calendar…' : calendar.failure ? 'Calendar needs attention.' :
          currentUser ? 'Calendar saved to your account.' : 'Log in to save your calendar across visits.'}
      </div>
      {calendar.failure && <div role="alert">
        <p>{calendar.failure.message}</p>
        {!calendar.failure.load && !calendar.failure.conflict && <button type="button" onClick={calendar.retrySave} disabled={calendar.saving}>Retry save</button>}
        <button type="button" onClick={() => { setActivePopup(null); setAddMealModalDay(null); calendar.loadSaved(); }} disabled={calendar.saving}>Reload saved calendar</button>
      </div>}
      <fieldset disabled={calendar.loading || calendar.saving || !!calendar.failure}
        style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      {/* Delegate rendering to the active strategy's component */}
      <ActiveViewComponent
        days={days}
        today={today}
        timeProgress={timeProgress}
        getDaySlots={getDaySlots}
        plannedMeals={plannedMeals}
        plannedDateKeys={plannedDateKeys}
        goals={goals}
        supplements={supplements}
        onToggleSupplementTaken={toggleTaken}
        onOpenAddMealModal={(day) => setAddMealModalDay(day)}
        onOpenAddSupplementModal={() => setAddSupplementModalOpen(true)}
        onRemoveMealSlotForDay={removeMealSlotForDay}
        onClearMealForDay={clearMealForDay}
        onChangeMealServings={handleChangeMealServings}
        onOpenPopup={handleOpenPopup}
      />

      {addMealModalDay && (
        <AddMealModal
          day={addMealModalDay}
          showApplyAllOption={days.length === 7}
          onClose={() => setAddMealModalDay(null)}
          onAdd={handleAddMealForDay}
        />
      )}

      {addSupplementModalOpen && (
        <AddCalendarSupplementModal
          supplements={supplements}
          onClose={() => setAddSupplementModalOpen(false)}
          onAdd={handleAddSupplementFromCalendar}
        />
      )}

      {activePopup && (
        <RecipePickerPopup
          x={activePopup.x}
          y={activePopup.y}
          onClose={() => setActivePopup(null)}
          onSelect={handleSelectRecipe}
        />
      )}
      </fieldset>
    </section>
  );
}
function CalendarPanel({ currentUser = null, ...props }) {
  return <CalendarPanelSession key={currentUser?.token ?? 'guest'} currentUser={currentUser} {...props} />;
}
export default CalendarPanel;
