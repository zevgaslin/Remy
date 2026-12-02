import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { RecipePickerPopup } from './CalendarPanel';
import { getAllRecipes, getRecipeById } from '../services/recipeServices';

vi.mock('../services/recipeServices', () => ({ getAllRecipes: vi.fn(), getRecipeById: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
const page = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, name: `Recipe ${i + 1}`, summary: true }));

it('searches the server and paginates beyond the first catalog page', async () => {
  getAllRecipes.mockImplementation(async ({ query, offset }) => query === 'Rare soup'
    ? [{ id: 99, name: 'Rare soup', summary: true }]
    : offset > 0 ? [{ id: 21, name: 'Recipe 21', summary: true }] : page);
  render(<RecipePickerPopup x={0} y={0} onClose={vi.fn()} onSelect={vi.fn()} />);
  await screen.findByText('Recipe 20');
  fireEvent.click(screen.getByRole('button', { name: 'Load more recipes' }));
  await screen.findByText('Recipe 21');
  expect(getAllRecipes).toHaveBeenCalledWith(expect.objectContaining({ limit: 20, offset: 20 }));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Rare soup' } });
  await screen.findByText('Rare soup');
  expect(getAllRecipes).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'Rare soup', offset: 0 }));
  expect(screen.queryByText('Recipe 1')).not.toBeInTheDocument();
});

it('loads a full calendar snapshot on selection, with retry after failure', async () => {
  const full = { id: 1, name: 'Recipe 1', instructions: 'Simmer.', ingredients: [{ ingredientName: 'Lentils' }] };
  getAllRecipes.mockResolvedValue([page[0]]);
  getRecipeById.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(full);
  const select = vi.fn();
  render(<RecipePickerPopup x={0} y={0} onClose={vi.fn()} onSelect={select} />);
  await screen.findByText('Recipe 1');
  expect(getRecipeById).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Recipe 1'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Recipe 1'));
  await waitFor(() => expect(select).toHaveBeenCalledWith(full));
});
