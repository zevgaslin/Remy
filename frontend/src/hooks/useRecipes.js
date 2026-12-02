import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearRecipePreference, clearRecipeRating, createRecipe, dislikeRecipe, getAllRecipes, getFavoriteRecipes,
  getMyRatings, getRecipeFeed, getRecipeReactions, likeRecipe, rateRecipe, searchRecipes,
} from '../services/recipeServices';
import { useIngredients } from './useIngredients';
import { EXPIRING_SOON_DAYS, expiringSoonNames } from '../utils/expiration';
import { checkPantryCoverageForRecipeIngredient } from '../utils/unitConversion';

const FEEDBACK_BY_PREFERENCE = { LIKE: 'favorite', DISLIKE: 'dislike' };

/** Recipe data comes from Spring Boot/Supabase; components own only their form and layout. */
export function useRecipes(currentUser, { mode = 'feed', query = '' } = {}) {
  const token = currentUser?.token;
  const [recipes, setRecipes] = useState([]);
  const [feedback, setFeedback] = useState({});
  // The user's own stars per recipe ID.
  const [ratings, setRatings] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchActive, setSearchActive] = useState(false);
  const [showingFavorites, setShowingFavorites] = useState(false);
  const { ingredients: pantryIngredients } = useIngredients(token);
  const currentIngredients = pantryIngredients.map(item => item.name).filter(Boolean);
  const favoriteFoods = pantryIngredients.filter(item => item.favorite && item.name).map(item => item.name);
  const requestVersion = useRef(0);
  const feedAbort = useRef(null);
  const nextOffset = useRef(0);
  const [hasMore, setHasMore] = useState(false);
  const pageSize = mode === 'catalog' ? 20 : 10;

  const invalidateRequests = useCallback(() => {
    requestVersion.current++;
    feedAbort.current?.abort();
  }, []);

  const loadFeed = useCallback(async (offset = 0, replace = true, force = false) => {
    const version = ++requestVersion.current;
    feedAbort.current?.abort();
    const controller = new AbortController();
    feedAbort.current = controller;
    setLoading(true);
    setError(null);
    try {
      const data = token && mode === 'feed'
        ? await getRecipeFeed(token, { limit: pageSize, offset, signal: controller.signal })
        : await getAllRecipes({ signal: controller.signal, force, query, limit: pageSize, offset });
      if (version === requestVersion.current) {
        nextOffset.current = offset + data.length;
        setHasMore(data.length === pageSize);
        setRecipes(previous => replace ? data : [...previous, ...data.filter(row => !previous.some(old => old.id === row.id))]);
      }
    } catch (err) {
      if (version === requestVersion.current) setError(err.message || 'Could not load recipes. Is the backend running?');
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [token, mode, query, pageSize]);

  useEffect(() => {
    setRecipes([]);
    nextOffset.current = 0;
    setHasMore(false);
    setFeedback({});
    setRatings({});
    setSearchActive(false);
    setShowingFavorites(false);
    loadFeed();
    return invalidateRequests;
  }, [loadFeed, invalidateRequests]);

  // Saved likes and dislikes, so hearts stay filled across reloads and in search results.
  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    getRecipeReactions(token)
      .then(reactions => {
        if (!active) return;
        const saved = {};
        Object.entries(reactions).forEach(([id, preference]) => {
          if (FEEDBACK_BY_PREFERENCE[preference]) saved[id] = FEEDBACK_BY_PREFERENCE[preference];
        });
        setFeedback(previous => ({ ...saved, ...previous }));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    getMyRatings(token)
      .then(saved => {
        if (active) setRatings(previous => ({ ...saved, ...previous }));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [token]);

  // Clicking the current rating again clears it. The list is not reordered until the next load.
  async function setRecipeRating(id, stars) {
    if (!token) {
      setError('Log in to rate recipes.');
      return;
    }
    const version = requestVersion.current;
    const next = ratings[id] === stars ? null : stars;
    try {
      const result = next === null ? await clearRecipeRating(token, id) : await rateRecipe(token, id, next);
      if (version !== requestVersion.current) return;
      setError(null);
      setRatings(previous => {
        const updated = { ...previous };
        if (next === null) delete updated[id];
        else updated[id] = next;
        return updated;
      });
      setRecipes(previous => previous.map(recipe => (recipe.id === id
        ? { ...recipe, ratingAverage: result.average, ratingCount: result.count }
        : recipe)));
    } catch (err) {
      if (version === requestVersion.current) setError(err.message || 'Could not save your rating.');
    }
  }

  async function search({
    query = '',
    ingredients = [],
    preferences = [],
    requireAllIngredients = false,
    useCurrentIngredients = false,
    useExpiringSoon = false,
    useFavoriteIngredients = false,
    favoriteIngredient = '',
    random = false,
  } = {}) {
    const selectedFavorite = favoriteIngredient ? favoriteIngredient.trim() : '';
    const usingFavorites = useFavoriteIngredients || Boolean(selectedFavorite);
    const pantrySearch = useCurrentIngredients || requireAllIngredients;
    // Without typed ingredients, the expiring or favorite filter scores recipes against the whole pantry.
    const available = pantrySearch || ((useExpiringSoon || usingFavorites) && ingredients.length === 0) ? currentIngredients : ingredients;
    const expiringIngredients = useExpiringSoon ? expiringSoonNames(pantryIngredients) : [];
    const favoriteIngredients = selectedFavorite
      ? [selectedFavorite]
      : useFavoriteIngredients
        ? favoriteFoods
        : [];
    if ((pantrySearch || useExpiringSoon || usingFavorites) && !token) {
      setError('Log in to filter recipes by your current ingredients.');
      return;
    }
    if (pantrySearch && available.length === 0) {
      setError('Add at least one current ingredient before using that filter.');
      return;
    }
    if (useExpiringSoon && expiringIngredients.length === 0) {
      setError(`Nothing in your pantry expires in the next ${EXPIRING_SOON_DAYS} days.`);
      return;
    }
    if (usingFavorites && favoriteIngredients.length === 0) {
      setError('Mark at least one ingredient as a favorite in your pantry before using that filter.');
      return;
    }

    if (!random && available.length === 0 && expiringIngredients.length === 0 && favoriteIngredients.length === 0 && preferences.length === 0 && !query.trim()) {
      setError('Enter a search term, an ingredient, or choose a diet.');
      return;
    }
    
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const matches = await searchRecipes({
        query: query.trim(),
        ingredients: available,
        expiringIngredients,
        favoriteIngredients,
        preferences,
        requireAllIngredients,
        limit: 50,
        random,
        token,
      });
      if (version !== requestVersion.current) return;
      const hasQuantifiedPantry = pantryIngredients.some(
        item => item.quantity != null && Number.isFinite(Number(item.quantity)) && item.unit,
      );
      const reconciledMatches = matches
        .map(match => {
          const baseRecipe = match.recipe || match;
          let matchedIngredients = match.matchedIngredients || [];
          let missingIngredients = match.missingIngredients || [];
          let matchScore = match.matchScore ?? null;
          const recipeIngs = baseRecipe.ingredients || baseRecipe.document?.ingredients || [];
          if (hasQuantifiedPantry && recipeIngs.length > 0) {
            const nextMatched = [];
            const nextMissing = [];
            let requiredCount = 0;
            let matchedRequiredCount = 0;
            for (const ing of recipeIngs) {
              const ingName = ing.name || ing.ingredientName;
              if (!ingName) continue;
              const coverage = checkPantryCoverageForRecipeIngredient(ing, pantryIngredients);
              const wasMatchedByServer = matchedIngredients.includes(ingName);
              const covered = coverage.matchingPantry.length > 0 ? coverage.covered : wasMatchedByServer;
              if (covered) nextMatched.push(ingName);
              if (!ing.optional) {
                requiredCount += 1;
                if (covered) matchedRequiredCount += 1;
                else nextMissing.push(ingName);
              }
            }
            matchedIngredients = nextMatched;
            missingIngredients = nextMissing;
            if (requiredCount > 0) {
              const ingRatio = matchedRequiredCount / requiredCount;
              matchScore = preferences.length === 0
                ? Math.round(ingRatio * 10000) / 100
                : Math.round((ingRatio * 0.75 + 0.25) * 10000) / 100;
            }
          }
          return {
            ...baseRecipe,
            matchScore,
            matchedIngredients,
            missingIngredients,
            expiringIngredients: match.expiringIngredients || [],
            favoriteIngredients: match.favoriteIngredients || [],
          };
        })
        .filter(recipe => !requireAllIngredients || recipe.missingIngredients.length === 0);
      setRecipes(reconciledMatches);
      setSearchActive(true);
      setShowingFavorites(false);
    } catch (err) {
      if (version === requestVersion.current) setError(err.message || 'Could not search recipes.');
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }

  async function setRecipeFeedback(id, value) {
    if (!token) {
      setError('Please log in to like or dislike recipes.');
      return;
    }
    const version = requestVersion.current;
    // Clicking the active button again clears the reaction.
    const next = feedback[id] === value ? null : value;
    try {
      if (next === null) await clearRecipePreference(token, id);
      else if (next === 'favorite') await likeRecipe(token, id);
      else await dislikeRecipe(token, id);
      if (version !== requestVersion.current) return;
      setError(null);
      setFeedback(previous => ({ ...previous, [id]: next }));
      // The feed only shows unrated recipes and the favorites list only liked ones; search keeps every result.
      const leavesList = showingFavorites ? next !== 'favorite' : !searchActive;
      if (leavesList) {
        if (!showingFavorites && !searchActive && recipes.some(recipe => recipe.id === id)) {
          nextOffset.current = Math.max(0, nextOffset.current - 1);
        }
        setRecipes(previous => previous.filter(recipe => recipe.id !== id));
      }
    } catch (err) {
      if (version === requestVersion.current) setError(err.message || 'Could not save your recipe reaction.');
    }
  }

  function loadMore() {
    if (loading || !hasMore || searchActive || showingFavorites) return;
    return loadFeed(nextOffset.current, false);
  }

  function refresh() {
    setSearchActive(false);
    setShowingFavorites(false);
    return loadFeed(0, true, true);
  }

  async function showFavorites() {
    if (!token) {
      setError('Log in to see your favorite recipes.');
      return;
    }
    invalidateRequests();
    const version = requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const favorites = await getFavoriteRecipes(token);
      if (version !== requestVersion.current) return;
      setRecipes(favorites);
      setSearchActive(false);
      setShowingFavorites(true);
    } catch (err) {
      if (version === requestVersion.current) setError(err.message || 'Could not load your favorite recipes.');
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }

  async function addNewRecipe(recipeData) {
    if (!token) {
      setError('Please log in to add a recipe.');
      return false;
    }
    setError(null);
    try {
      await createRecipe(recipeData);
      refresh();
      return true;
    } catch (err) {
      setError(err.message || 'Could not create recipe.');
      return false;
    }
  }

  return {
    recipes, feedback, ratings, loading, error, searchActive, showingFavorites,
    favoriteFoods, pantryIngredients,
    search, refresh, loadMore, hasMore, showFavorites, setRecipeFeedback, setRecipeRating, addNewRecipe,
  };
}
