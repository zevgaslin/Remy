import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import RecipeCard from './recipes';
import { getRecipeById } from '../services/recipeServices';

vi.mock('../services/recipeServices', () => ({ getRecipeById: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
const summary = { id: 8, name: 'Soup', description: 'A quick soup.', summary: true };

it('fetches full directions only after opening a summary card', async () => {
  getRecipeById.mockResolvedValue({ id: 8, document: { ingredients: [{ name: 'Lentils' }], instructions: [{ text: 'Simmer until tender.' }] } });
  render(<RecipeCard name="Soup" recipe={summary} />);
  expect(getRecipeById).not.toHaveBeenCalled();
  const details = screen.getByText('View recipe').parentElement;
  await act(async () => { details.open = true; fireEvent(details, new Event('toggle')); });
  expect(await screen.findByText('Simmer until tender.')).toBeInTheDocument();
  expect(getRecipeById).toHaveBeenCalledTimes(1);
});

it('lets an opened recipe retry a failed detail request', async () => {
  getRecipeById.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ id: 8, instructions: 'Cook the soup.' });
  render(<RecipeCard name="Soup" recipe={summary} />);
  const details = screen.getByText('View recipe').parentElement;
  await act(async () => { details.open = true; fireEvent(details, new Event('toggle')); });
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  fireEvent.click(screen.getByRole('button', { name: 'Retry recipe' }));
  await waitFor(() => expect(screen.getByText('Cook the soup.')).toBeInTheDocument());
});
