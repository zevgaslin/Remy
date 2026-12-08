import { useState } from 'react';
import RecipeDetails from './RecipeDetails';
import RecipeNutritionSummary from './RecipeNutritionSummary';
import StarRating from './StarRating';
import RecipeIllustration from './RecipeIllustration';

function RecipeCard({
  name,
  instructions,
  recipe = {},
  pantryIngredients = [],
  matchScore,
  matchedIngredients = [],
  missingIngredients = [],
  expiringIngredients = [],
  favoriteIngredients = [],
  feedback,
  rating = null,
  onFavorite,
  onDislike,
  onRate,
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div
      className={`recipe-card${feedback === 'favorite' ? ' favorited' : ''}`}
    >
      <RecipeIllustration name={name} className="recipe-card-illustration" size={88} />
      <div className="recipe-card-info">
        <div className="recipe-card-title-row">
          <h3>{name}</h3>
          {matchScore != null && (
            <span className="recipe-match-score">{Math.round(matchScore)}% match</span>
          )}
        </div>
        <p>{recipe.description || recipe.document?.description || instructions}</p>
        <RecipeNutritionSummary recipe={recipe} compact />
        {onRate && (
          <StarRating
            value={rating}
            average={recipe.ratingAverage ?? null}
            count={recipe.ratingCount ?? 0}
            onRate={onRate}
          />
        )}
        {recipe.usageCount > 0 && (
          <p className="recipe-match-detail">
            Planned or cooked by {recipe.usageCount} {recipe.usageCount === 1 ? 'person' : 'people'}
          </p>
        )}
        <details className="recipe-expand" onToggle={event => setExpanded(event.currentTarget.open)}>
          <summary>View recipe</summary>
          <RecipeDetails recipe={{ ...recipe, name, instructions }} pantryIngredients={pantryIngredients} enabled={expanded} />
        </details>
        {favoriteIngredients.length > 0 && (
          <p className="recipe-favorite-detail">
            Includes favorite: {favoriteIngredients.join(', ')}
          </p>
        )}
        {expiringIngredients.length > 0 && (
          <p className="recipe-expiring-detail">
            Uses up: {expiringIngredients.join(', ')}
          </p>
        )}
        {matchedIngredients.length > 0 && (
          <p className="recipe-match-detail">
            Have: {matchedIngredients.join(', ')}
          </p>
        )}
        {missingIngredients.length > 0 && (
          <p className="recipe-missing-detail">
            Need: {missingIngredients.join(', ')}
          </p>
        )}
      </div>
      <div className="recipe-card-actions">
        <button
          type="button"
          aria-label="Favorite recipe"
          aria-pressed={feedback === 'favorite'}
          className={feedback === 'favorite' ? 'active' : ''}
          onClick={(event) => {
            event.stopPropagation();
            onFavorite();
          }}
        >
          ♥
        </button>
        <button
          type="button"
          aria-label="Dislike recipe"
          aria-pressed={feedback === 'dislike'}
          className={feedback === 'dislike' ? 'active' : ''}
          onClick={(event) => {
            event.stopPropagation();
            onDislike();
          }}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

export default RecipeCard;
