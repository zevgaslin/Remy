import { useEffect, useState } from 'react';
import { getRecipeById } from '../services/recipeServices';

/** Summary cards become full recipes only when opened; shared requests are cached by ID. */
export function useRecipeDetails(recipe, enabled = true) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const needsDetails = recipe.summary === true;
  useEffect(() => {
    if (!enabled || !needsDetails) return undefined;
    const controller = new AbortController();
    getRecipeById(recipe.id, { signal: controller.signal })
      .then(data => {
        if (!controller.signal.aborted) setResult({ id: recipe.id, attempt, data });
      })
      .catch(reason => {
        if (!controller.signal.aborted) setResult({ id: recipe.id, attempt,
          error: reason.message || 'Could not load recipe.' });
      });
    return () => controller.abort();
  }, [recipe.id, enabled, needsDetails, attempt]);
  const current = result && result.id === recipe.id && result.attempt === attempt ? result : null;
  const data = current?.data;
  const error = current?.error;
  return { recipe: needsDetails ? data : recipe, loading: needsDetails && enabled && !data && !error,
    error, retry: () => setAttempt(value => value + 1) };
}
