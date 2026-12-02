import { API_BASE } from './apiBase.js';

const CATALOG_TTL_MS = 30000;
const catalogCache = new Map();
const catalogPending = new Map();
const detailCache = new Map();
let catalogGeneration = 0;

export function invalidateRecipeCache() {
  catalogGeneration++;
  catalogCache.clear();
  catalogPending.clear();
  detailCache.clear();
}

// Abort one consumer without cancelling the shared request for other mounted components.
function withConsumerSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      value => { signal.removeEventListener('abort', abort); resolve(value); },
      error => { signal.removeEventListener('abort', abort); reject(error); },
    );
  });
}

async function fetchCatalog(query, limit, offset) {
  const timeout = AbortSignal.timeout(15000);
  try {
    const response = await fetch(`${API_BASE}/recipes/cards?${new URLSearchParams({ query, limit, offset })}`, { signal: timeout });
    if (!response.ok) throw new Error(`Could not load recipes (${response.status}). Please retry.`);
    const recipes = await response.json();
    if (!Array.isArray(recipes)) throw new Error('The server returned an invalid recipe list.');
    return recipes;
  } catch (error) {
    if (timeout.aborted) throw new Error('Loading recipes took too long. Check the backend connection and retry.');
    if (error.name === 'TypeError') throw new Error('Could not reach the backend. Check that it is running and retry.');
    throw error;
  }
}

// Kept as a compatibility name; each call now fetches one bounded page of cards.
export async function getAllRecipes({ signal, force = false, query = '', limit = 20, offset = 0 } = {}) {
  if (signal?.aborted) throw signal.reason;
  const key = JSON.stringify([query, limit, offset]);
  const cached = catalogCache.get(key);
  if (!force && cached?.expires > Date.now()) return cached.data;
  if (!catalogPending.has(key)) {
    const generation = catalogGeneration;
    const promise = fetchCatalog(query, limit, offset).then(data => {
      if (generation === catalogGeneration) {
        if (catalogCache.size >= 100) catalogCache.delete(catalogCache.keys().next().value);
        catalogCache.set(key, { data, expires: Date.now() + CATALOG_TTL_MS });
      }
      return data;
    }).finally(() => { if (catalogPending.get(key) === promise) catalogPending.delete(key); });
    catalogPending.set(key, promise);
  }
  return withConsumerSignal(catalogPending.get(key), signal);
}

export async function getRecipeById(id, { signal } = {}) {
  if (signal?.aborted) throw signal.reason;
  let cached = detailCache.get(id);
  if (!cached || cached.expires <= Date.now()) {
    const entry = { expires: Date.now() + CATALOG_TTL_MS };
    entry.promise = fetch(`${API_BASE}/recipes/${id}`, { signal: AbortSignal.timeout(15000) })
      .then(async response => {
        if (!response.ok) throw new Error(`Could not load recipe (${response.status}). Please retry.`);
        return response.json();
      }).catch(error => {
        if (detailCache.get(id) === entry) detailCache.delete(id);
        throw error;
      });
    if (detailCache.size >= 100) detailCache.delete(detailCache.keys().next().value);
    detailCache.set(id, entry);
    cached = entry;
  }
  return withConsumerSignal(cached.promise, signal);
}

export async function getRecipeFeed(token, { limit = 10, offset = 0, signal } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(`${API_BASE}/recipes/feed?limit=${limit}&offset=${offset}`, {
    headers, signal,
  });
  const data = await response.json().catch(() => []);
  if (!response.ok) {
    throw new Error(data.error || 'Could not load the recipe feed.');
  }
  return data;
}

export async function getRecipeMatches(token, { limit = 20 } = {}) {
  const response = await fetch(`${API_BASE}/recipes/matches?limit=${limit}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => []);
  if (!response.ok) {
    throw new Error(data.error || 'Could not match recipes to your pantry.');
  }
  return data;
}

export async function searchRecipes({
  query = '',
  ingredients = [],
  expiringIngredients = [],
  favoriteIngredients = [],
  preferences = [],
  requireAllIngredients = false,
  limit = 20,
  random = false,
  token,
} = {}) {
  // Signed-in searches send the token so the user's star ratings lift their favorites.
  const response = await fetch(`${API_BASE}/recipes/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ query, ingredients, expiringIngredients, favoriteIngredients, preferences, requireAllIngredients, limit, random }),
  });
  const data = await response.json().catch(() => []);
  if (!response.ok) {
    throw new Error(data.error || 'Could not search recipes.');
  }
  return data;
}

export async function getDietaryPreferences(token) {
  const response = await fetch(`${API_BASE}/recipes/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => []);
  if (!response.ok) {
    throw new Error(data.error || 'Could not load dietary preferences.');
  }
  return data;
}

export async function saveDietaryPreferences(token, preferences) {
  const response = await fetch(`${API_BASE}/recipes/preferences`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(preferences),
  });
  const data = await response.json().catch(() => []);
  if (!response.ok) {
    throw new Error(data.error || 'Could not save dietary preferences.');
  }
  return data;
}

export async function likeRecipe(token, recipeId) {
  const response = await fetch(`${API_BASE}/recipes/${recipeId}/like`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not like recipe.');
  }
  invalidateRecipeCache();
  return data;
}

export async function dislikeRecipe(token, recipeId) {
  const response = await fetch(`${API_BASE}/recipes/${recipeId}/dislike`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not dislike recipe.');
  }
  invalidateRecipeCache();
  return data;
}

export async function getRecipePreference(token, recipeId) {
  const response = await fetch(`${API_BASE}/recipes/${recipeId}/preference`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await response.json().catch(() => ({ preference: 'NONE' }));
  if (!response.ok) {
    throw new Error(data.error || 'Could not load recipe preference.');
  }
  return data;
}

export async function clearRecipePreference(token, recipeId) {
  const response = await fetch(`${API_BASE}/recipes/${recipeId}/preference`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not remove your recipe reaction.');
  }
  return data;
}

// Every recipe the user liked or disliked, as { [recipeId]: 'LIKE' | 'DISLIKE' }.
export async function getRecipeReactions(token) {
  const response = await fetch(`${API_BASE}/recipes/reactions`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not load your recipe ratings.');
  }
  return data;
}

// Every recipe the user rated, as { [recipeId]: 1-5 }.
export async function getMyRatings(token) {
  const response = await fetch(`${API_BASE}/recipes/ratings`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not load your recipe ratings.');
  }
  return data;
}

// Returns { recipeId, stars, average, count }.
export async function rateRecipe(token, recipeId, stars) {
  const response = await fetch(`${API_BASE}/recipes/${recipeId}/rating`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ stars }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not save your rating.');
  }
  invalidateRecipeCache();
  return data;
}

export async function clearRecipeRating(token, recipeId) {
  const response = await fetch(`${API_BASE}/recipes/${recipeId}/rating`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not clear your rating.');
  }
  invalidateRecipeCache();
  return data;
}

export async function getFavoriteRecipes(token) {
  const response = await fetch(`${API_BASE}/recipes/favorites`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => []);
  if (!response.ok) {
    throw new Error(data.error || 'Could not load your favorite recipes.');
  }
  return data;
}

export async function createRecipe(recipeData) {
  const response = await fetch(`${API_BASE}/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(recipeData),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not create recipe.');
  }
  invalidateRecipeCache();
  return data;
}

export async function updateRecipe(id, recipeData) {
  const response = await fetch(`${API_BASE}/recipes/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(recipeData),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not update recipe.');
  }
  invalidateRecipeCache();
  return data;
}

// Admin-only: the backend answers 401 without a token and 403 for non-admins.
export async function deleteRecipe(id, token) {
  const response = await fetch(`${API_BASE}/recipes/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Could not delete recipe.');
  }
  invalidateRecipeCache();
  return data;
}
