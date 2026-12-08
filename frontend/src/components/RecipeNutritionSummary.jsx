import { NUTRIENTS } from '../utils/nutritionGoals';
export default function RecipeNutritionSummary({ recipe, compact = false }) {
  const data = recipe.document || recipe;
  const calculation = data.nutritionCalculation;
  const nutrition = data.nutrition || recipe.nutrition;
  if (!nutrition || !NUTRIENTS.some(({ key }) => nutrition[key] != null)) return null;
  const estimated = nutrition.estimated ?? true;
  const values = source => NUTRIENTS.map(({ key, label, unit }) => <span key={key} style={{ marginRight: '1rem', display: 'inline-block' }}>
    {label}: {source?.[key] == null ? 'Unknown' : `${Math.round(source[key])} ${unit}`}
  </span>);
  if (compact) return <div className="recipe-metadata" aria-label="Nutrition per serving">
    <strong>{estimated ? 'Estimated per serving: ' : 'Per serving: '}</strong>{values(nutrition)}</div>;
  return <section aria-label="Recipe nutrition" className="recipe-nutrition-summary">
    <h4>{estimated ? 'Estimated nutrition' : 'Nutrition'}</h4>
    <p><strong>Per serving: </strong>{values(nutrition)}</p>
    {calculation && <>
      <p><strong>Entire recipe: </strong>{values(calculation.total)}</p>
      <p>Calculated for {calculation.servings} servings{calculation.servingsMethod !== 'source_servings' ? ' (estimated yield)' : ''}.</p>
      <details><summary>Nutrition assumptions and estimated amounts</summary>
        {calculation.notes?.map((note, index) => <p key={index}>{note}</p>)}
        <ul>{calculation.ingredients?.map((item, index) => <li key={index}>
          {item.name}: {item.grams} g{item.estimated || item.profileEstimated ? ' (estimated)' : ''}
          {item.notes?.length > 0 ? ` — ${item.notes.join(' ')}` : ''}
        </li>)}</ul>
      </details>
    </>}
  </section>;
}
