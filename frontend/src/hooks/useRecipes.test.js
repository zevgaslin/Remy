import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRecipes } from './useRecipes';
import * as recipes from '../services/recipeServices';
import { getMyIngredients } from '../services/ingredientServices';

vi.mock('../services/recipeServices', () => ({
  getAllRecipes: vi.fn(), getRecipeFeed: vi.fn(), searchRecipes: vi.fn(),
  likeRecipe: vi.fn(), dislikeRecipe: vi.fn(), clearRecipePreference: vi.fn(),
  getRecipeReactions: vi.fn(), getFavoriteRecipes: vi.fn(),
  getMyRatings: vi.fn(), rateRecipe: vi.fn(), clearRecipeRating: vi.fn(),
  createRecipe: vi.fn(),
}));
vi.mock('../services/ingredientServices', () => ({ getMyIngredients: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  recipes.getAllRecipes.mockResolvedValue([]);
  recipes.getRecipeFeed.mockResolvedValue([]);
  getMyIngredients.mockResolvedValue([]);
  recipes.getRecipeReactions.mockResolvedValue({});
  recipes.getMyRatings.mockResolvedValue({});
});

describe('useRecipes', () => {
  it('loads guest data and lets a failed request be retried', async () => {
    recipes.getAllRecipes.mockRejectedValueOnce(new Error('Backend unavailable'));
    recipes.getAllRecipes.mockResolvedValueOnce([{ id: 1, name: 'Pasta' }]);
    const { result } = renderHook(() => useRecipes());
    await waitFor(() => expect(result.current.error).toBe('Backend unavailable'));
    expect(result.current.loading).toBe(false);
    await act(async () => { await result.current.refresh(); });
    expect(result.current.recipes).toEqual([{ id: 1, name: 'Pasta' }]);
    expect(result.current.error).toBeNull();
  });

  it('searches using the signed-in pantry and preserves a zero match score', async () => {
    getMyIngredients.mockResolvedValue([{ name: 'Garlic' }]);
    recipes.searchRecipes.mockResolvedValue([{ recipe: { id: 2, name: 'Garlic Pasta' }, matchScore: 0, missingIngredients: ['Pasta'] }]);
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.search({ query: '  pasta  ', useCurrentIngredients: true }); });
    expect(recipes.getRecipeFeed).toHaveBeenCalledWith('user-token', expect.objectContaining({ limit: 10, offset: 0 }));
    expect(recipes.searchRecipes).toHaveBeenCalledWith(expect.objectContaining({ query: 'pasta', ingredients: ['Garlic'] }));
    expect(result.current.recipes[0]).toMatchObject({ name: 'Garlic Pasta', matchScore: 0, missingIngredients: ['Pasta'] });
    expect(result.current.searchActive).toBe(true);
  });

  it('converts pantry units when matching recipes so 1 lb of onion qualifies for 50 g of onion', async () => {
    getMyIngredients.mockResolvedValue([{ id: 1, name: 'Onion', quantity: 1, unit: 'lb' }]);
    recipes.searchRecipes.mockResolvedValue([
      {
        recipe: {
          id: 99,
          name: 'Caramelized Onion Tart',
          ingredients: [{ name: 'Onion', quantity: 50, unit: 'g', optional: false }],
        },
        matchScore: 100,
        matchedIngredients: ['Onion'],
        missingIngredients: [],
      },
    ]);
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.search({ requireAllIngredients: true }); });
    expect(result.current.recipes).toHaveLength(1);
    expect(result.current.recipes[0]).toMatchObject({
      name: 'Caramelized Onion Tart',
      matchScore: 100,
      matchedIngredients: ['Onion'],
      missingIngredients: [],
    });
  });

  it('sends only pantry items expiring within three days for the expiring soon filter', async () => {
    const inDays = (days) => {
      const date = new Date();
      date.setDate(date.getDate() + days);
      return date.toLocaleDateString('en-CA');
    };
    getMyIngredients.mockResolvedValue([
      { name: 'Spinach', expirationDate: inDays(1) },
      { name: 'Milk', expirationDate: inDays(3) },
      { name: 'Rice', expirationDate: inDays(30) },
      { name: 'Old Yogurt', expirationDate: inDays(-2) },
    ]);
    recipes.searchRecipes.mockResolvedValue([{ recipe: { id: 5, name: 'Spinach Wrap' }, matchScore: 50, expiringIngredients: ['Spinach'] }]);
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.search({ useExpiringSoon: true }); });
    expect(recipes.searchRecipes).toHaveBeenCalledWith(expect.objectContaining({
      expiringIngredients: ['Spinach', 'Milk'],
      ingredients: ['Spinach', 'Milk', 'Rice', 'Old Yogurt'],
    }));
    expect(result.current.recipes[0].expiringIngredients).toEqual(['Spinach']);
  });

  it('explains when nothing in the pantry is expiring soon', async () => {
    getMyIngredients.mockResolvedValue([{ name: 'Rice', expirationDate: '2999-01-01' }]);
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.search({ useExpiringSoon: true }); });
    expect(recipes.searchRecipes).not.toHaveBeenCalled();
    expect(result.current.error).toBe('Nothing in your pantry expires in the next 3 days.');
  });

  it('searches by favorite pantry ingredients or a selected favorite ingredient', async () => {
    getMyIngredients.mockResolvedValue([
      { name: 'Garlic', favorite: true },
      { name: 'Chicken Breast', favorite: true },
      { name: 'Rice', favorite: false },
    ]);
    recipes.searchRecipes.mockResolvedValue([
      { recipe: { id: 6, name: 'Garlic Chicken' }, matchScore: 100, favoriteIngredients: ['Garlic', 'Chicken Breast'] },
    ]);
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.favoriteFoods).toEqual(['Garlic', 'Chicken Breast']);

    await act(async () => { await result.current.search({ useFavoriteIngredients: true }); });
    expect(recipes.searchRecipes).toHaveBeenCalledWith(expect.objectContaining({
      favoriteIngredients: ['Garlic', 'Chicken Breast'],
      ingredients: ['Garlic', 'Chicken Breast', 'Rice'],
    }));
    expect(result.current.recipes[0].favoriteIngredients).toEqual(['Garlic', 'Chicken Breast']);

    await act(async () => { await result.current.search({ favoriteIngredient: 'Garlic' }); });
    expect(recipes.searchRecipes).toHaveBeenCalledWith(expect.objectContaining({
      favoriteIngredients: ['Garlic'],
      ingredients: ['Garlic', 'Chicken Breast', 'Rice'],
    }));
  });

  it('explains when no favorite ingredients are marked in the pantry', async () => {
    getMyIngredients.mockResolvedValue([{ name: 'Rice', favorite: false }]);
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.search({ useFavoriteIngredients: true }); });
    expect(recipes.searchRecipes).not.toHaveBeenCalled();
    expect(result.current.error).toBe('Mark at least one ingredient as a favorite in your pantry before using that filter.');
  });

  it('asks guests to log in before filtering by favorite ingredients', async () => {
    const { result } = renderHook(() => useRecipes());
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.search({ useFavoriteIngredients: true }); });
    expect(recipes.searchRecipes).not.toHaveBeenCalled();
    expect(result.current.error).toBe('Log in to filter recipes by your current ingredients.');
  });

  it('saves a reaction before removing the reviewed recipe from the feed', async () => {
    recipes.getRecipeFeed.mockResolvedValue([{ id: 3, name: 'Soup' }]);
    recipes.likeRecipe.mockResolvedValue({ preference: 'LIKE' });
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.recipes).toHaveLength(1));
    await act(async () => { await result.current.setRecipeFeedback(3, 'favorite'); });
    expect(recipes.likeRecipe).toHaveBeenCalledWith('user-token', 3);
    expect(result.current.recipes).toEqual([]);
    expect(result.current.feedback[3]).toBe('favorite');
  });

  it('loads saved likes and dislikes so search results show them', async () => {
    recipes.getRecipeReactions.mockResolvedValue({ 7: 'LIKE', 8: 'DISLIKE' });
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.feedback).toEqual({ 7: 'favorite', 8: 'dislike' }));
    expect(recipes.getRecipeReactions).toHaveBeenCalledWith('user-token');
  });

  it('clears a reaction when the same button is pressed again and keeps search results in place', async () => {
    recipes.getRecipeReactions.mockResolvedValue({ 9: 'LIKE' });
    recipes.searchRecipes.mockResolvedValue([{ recipe: { id: 9, name: 'Chili' }, matchScore: 80 }]);
    recipes.clearRecipePreference.mockResolvedValue({ preference: 'NONE' });
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.feedback[9]).toBe('favorite'));
    await act(async () => { await result.current.search({ query: 'chili' }); });
    await act(async () => { await result.current.setRecipeFeedback(9, 'favorite'); });
    expect(recipes.clearRecipePreference).toHaveBeenCalledWith('user-token', 9);
    expect(recipes.likeRecipe).not.toHaveBeenCalled();
    expect(result.current.feedback[9]).toBeNull();
    expect(result.current.recipes.map(recipe => recipe.id)).toEqual([9]);
  });

  it('shows favorites and drops a recipe from them once it is unliked', async () => {
    recipes.getFavoriteRecipes.mockResolvedValue([{ id: 10, name: 'Pho' }, { id: 11, name: 'Curry' }]);
    recipes.getRecipeReactions.mockResolvedValue({ 10: 'LIKE', 11: 'LIKE' });
    recipes.clearRecipePreference.mockResolvedValue({ preference: 'NONE' });
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.feedback[10]).toBe('favorite'));
    await act(async () => { await result.current.showFavorites(); });
    expect(result.current.showingFavorites).toBe(true);
    expect(result.current.recipes.map(recipe => recipe.name)).toEqual(['Pho', 'Curry']);
    await act(async () => { await result.current.setRecipeFeedback(10, 'favorite'); });
    expect(result.current.recipes.map(recipe => recipe.name)).toEqual(['Curry']);
  });

  it('ignores old account requests that finish after switching users', async () => {
    let finishOld;
    recipes.getRecipeFeed.mockImplementation(token => token === 'old'
      ? new Promise(resolve => { finishOld = resolve; })
      : Promise.resolve([{ id: 4, name: 'New user feed' }]));
    const { result, rerender } = renderHook(({ user }) => useRecipes(user), { initialProps: { user: { token: 'old' } } });
    rerender({ user: { token: 'new' } });
    await waitFor(() => expect(result.current.recipes[0]?.name).toBe('New user feed'));
    await act(async () => { finishOld([{ id: 5, name: 'Old user feed' }]); });
    expect(result.current.recipes).toEqual([{ id: 4, name: 'New user feed' }]);
  });

  it('loads saved star ratings and sends the token with searches', async () => {
    recipes.getMyRatings.mockResolvedValue({ 4: 5 });
    recipes.searchRecipes.mockResolvedValue([]);
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.ratings).toEqual({ 4: 5 }));
    await act(async () => { await result.current.search({ query: 'soup' }); });
    expect(recipes.searchRecipes).toHaveBeenCalledWith(expect.objectContaining({ query: 'soup', token: 'user-token' }));
  });

  it('rates a recipe, updates its average, and clears it when the same star is chosen again', async () => {
    recipes.getRecipeFeed.mockResolvedValue([{ id: 3, name: 'Stew', ratingAverage: null, ratingCount: 0 }]);
    recipes.rateRecipe.mockResolvedValue({ recipeId: 3, stars: 4, average: 4, count: 1 });
    recipes.clearRecipeRating.mockResolvedValue({ recipeId: 3, stars: null, average: null, count: 0 });
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.recipes).toHaveLength(1));

    await act(async () => { await result.current.setRecipeRating(3, 4); });
    expect(recipes.rateRecipe).toHaveBeenCalledWith('user-token', 3, 4);
    expect(result.current.ratings).toEqual({ 3: 4 });
    expect(result.current.recipes[0]).toMatchObject({ ratingAverage: 4, ratingCount: 1 });

    await act(async () => { await result.current.setRecipeRating(3, 4); });
    expect(recipes.clearRecipeRating).toHaveBeenCalledWith('user-token', 3);
    expect(result.current.ratings).toEqual({});
    expect(result.current.recipes[0]).toMatchObject({ ratingAverage: null, ratingCount: 0 });
  });

  it('asks guests to log in before rating and keeps a failed rating unchanged', async () => {
    const guest = renderHook(() => useRecipes());
    await waitFor(() => expect(guest.result.current.loading).toBe(false));
    await act(async () => { await guest.result.current.setRecipeRating(1, 3); });
    expect(guest.result.current.error).toBe('Log in to rate recipes.');
    expect(recipes.rateRecipe).not.toHaveBeenCalled();

    recipes.rateRecipe.mockRejectedValue(new Error('Could not save your rating.'));
    const user = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(user.result.current.loading).toBe(false));
    await act(async () => { await user.result.current.setRecipeRating(1, 3); });
    expect(user.result.current.error).toBe('Could not save your rating.');
    expect(user.result.current.ratings).toEqual({});
  });
  it('loads bounded guest pages and tracks the server offset independently of displayed items', async () => {
    const page = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `Recipe ${i}` }));
    recipes.getAllRecipes.mockResolvedValueOnce(page).mockResolvedValueOnce([{ id: 11, name: 'Next recipe' }]);
    const { result } = renderHook(() => useRecipes());
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(async () => { await result.current.loadMore(); });
    expect(recipes.getAllRecipes).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 10, offset: 10 }));
    expect(result.current.recipes).toHaveLength(11);
    expect(result.current.hasMore).toBe(false);
  });

  it('discards a late catalog page after the search query changes', async () => {
    let finish;
    recipes.getAllRecipes.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce([{ id: 2, name: 'Soup' }]);
    const { result, rerender } = renderHook(({ query }) => useRecipes(undefined, { mode: 'catalog', query }),
      { initialProps: { query: '' } });
    rerender({ query: 'soup' });
    await waitFor(() => expect(result.current.recipes).toEqual([{ id: 2, name: 'Soup' }]));
    await act(async () => { finish([{ id: 1, name: 'Stale' }]); });
    expect(result.current.recipes).toEqual([{ id: 2, name: 'Soup' }]);
  });

  it('does not skip the next feed item when a reaction removes a displayed recipe', async () => {
    recipes.getRecipeFeed.mockResolvedValueOnce(Array.from({ length: 10 }, (_, i) => ({ id: i + 1 })))
      .mockResolvedValueOnce([{ id: 11 }]);
    recipes.likeRecipe.mockResolvedValue({});
    const { result } = renderHook(() => useRecipes({ token: 'user-token' }));
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(async () => { await result.current.setRecipeFeedback(1, 'favorite'); });
    await act(async () => { await result.current.loadMore(); });
    expect(recipes.getRecipeFeed).toHaveBeenLastCalledWith('user-token',expect.objectContaining({ offset: 9 }));
    expect(result.current.recipes.map(recipe => recipe.id)).toEqual([2,3,4,5,6,7,8,9,10,11]);
  });

});
