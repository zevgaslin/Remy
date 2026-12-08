import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import RecipesPanel from './RecipesPanel';
import * as recipeServices from '../services/recipeServices';
import * as ingredientServices from '../services/ingredientServices';

// Mock child components to isolate RecipesPanel testing
vi.mock('./recipes', () => ({
  default: ({ name, favoriteIngredients = [] }) => (
    <div data-testid="recipe-card">
      <span>{name}</span>
      {favoriteIngredients.length > 0 && (
        <span data-testid="recipe-favorite-ingredients">{favoriteIngredients.join(', ')}</span>
      )}
    </div>
  ),
}));

// Mock the API services
vi.mock('../services/recipeServices', () => ({
  searchRecipes: vi.fn(),
  getRecipeFeed: vi.fn(),
  getAllRecipes: vi.fn(),
  likeRecipe: vi.fn(),
  dislikeRecipe: vi.fn(),
  createRecipe: vi.fn(), // Added to mock the new feature
  clearRecipePreference: vi.fn(),
  getRecipeReactions: vi.fn(),
  getFavoriteRecipes: vi.fn(),
  getMyRatings: vi.fn(),
  rateRecipe: vi.fn(),
  clearRecipeRating: vi.fn(),
}));

vi.mock('../services/ingredientServices', () => ({
  getMyIngredients: vi.fn(),
}));

describe('RecipesPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recipeServices.getAllRecipes.mockResolvedValue([]);
    recipeServices.getRecipeFeed.mockResolvedValue([]);
    ingredientServices.getMyIngredients.mockResolvedValue([]);
    recipeServices.createRecipe.mockResolvedValue({ id: 'mock-new-id' });
    recipeServices.getRecipeReactions.mockResolvedValue({});
    recipeServices.getMyRatings.mockResolvedValue({});
  });

  it('switches between the For You and Favorites tabs', async () => {
    recipeServices.getFavoriteRecipes.mockResolvedValue([{ id: 8, name: 'Saved Curry' }]);
    render(<RecipesPanel currentUser={{ id: 1, token: 'tok' }} />);
    const forYou = screen.getByRole('tab', { name: 'For You' });
    const favorites = screen.getByRole('tab', { name: '♥ Favorites' });
    await waitFor(() => expect(favorites).not.toBeDisabled());
    expect(forYou).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(favorites);
    await waitFor(() => expect(screen.getByText('Saved Curry')).toBeInTheDocument());
    expect(favorites).toHaveAttribute('aria-selected', 'true');
    expect(forYou).toHaveAttribute('aria-selected', 'false');
    expect(recipeServices.getFavoriteRecipes).toHaveBeenCalledWith('tok');
  });

  it('hides the Favorites tab from guests', async () => {
    render(<RecipesPanel />);
    expect(screen.getByRole('tab', { name: 'For You' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Favorites/ })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'For You' })).not.toBeDisabled());
  });

  // --- EXISTING SEARCH TESTS ---

  it('renders the Recipe Keyword search input', async () => {
    render(<RecipesPanel />);
    const recipeSearchInput = screen.getByPlaceholderText('e.g. Chicken Alfredo, Tacos...');
    expect(recipeSearchInput).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Search', { selector: 'button[type="submit"]' })).not.toBeDisabled());
  });

  it('updates the recipeQuery state when typing', async () => {
    render(<RecipesPanel />);
    const recipeSearchInput = screen.getByPlaceholderText('e.g. Chicken Alfredo, Tacos...');
    fireEvent.change(recipeSearchInput, { target: { value: 'Pasta' } });
    expect(recipeSearchInput.value).toBe('Pasta');
    await waitFor(() => expect(screen.getByText('Search', { selector: 'button[type="submit"]' })).not.toBeDisabled());
  });

  it('calls searchRecipes with the query parameter on submit', async () => {
    recipeServices.searchRecipes.mockResolvedValue([]);
    render(<RecipesPanel />);
    const recipeSearchInput = screen.getByPlaceholderText('e.g. Chicken Alfredo, Tacos...');
    const submitButton = screen.getByText('Search', { selector: 'button[type="submit"]' });

    await waitFor(() => expect(submitButton).not.toBeDisabled());

    fireEvent.change(recipeSearchInput, { target: { value: 'Chicken Parmesan' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(recipeServices.searchRecipes).toHaveBeenCalledWith(
        expect.objectContaining({ query: 'Chicken Parmesan' })
      );
    });
  });

  it('splits ingredient input by comma and calls searchRecipes', async () => {
    recipeServices.searchRecipes.mockResolvedValue([]);
    render(<RecipesPanel />);
    const ingredientInput = screen.getByPlaceholderText('spinach, egg, rice');
    const submitButton = screen.getByText('Search', { selector: 'button[type="submit"]' });

    await waitFor(() => expect(submitButton).not.toBeDisabled());

    fireEvent.change(ingredientInput, { target: { value: 'egg, milk' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(recipeServices.searchRecipes).toHaveBeenCalledWith(
        expect.objectContaining({ ingredients: ['egg', 'milk'] })
      );
    });
  });

  it('passes dietary preference when a diet is selected', async () => {
    recipeServices.searchRecipes.mockResolvedValue([]);
    render(<RecipesPanel />);
    const dietSelect = screen.getByLabelText('Diet');
    const submitButton = screen.getByText('Search', { selector: 'button[type="submit"]' });

    await waitFor(() => expect(submitButton).not.toBeDisabled());

    fireEvent.change(dietSelect, { target: { value: 'vegetarian' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(recipeServices.searchRecipes).toHaveBeenCalledWith(
        expect.objectContaining({ preferences: [{ name: 'diet', value: 'vegetarian' }] })
      );
    });
  });

  it('searches by a selected favorite ingredient or all favorite ingredients from the pantry', async () => {
    ingredientServices.getMyIngredients.mockResolvedValue([
      { id: 1, name: 'Garlic', favorite: true },
      { id: 2, name: 'Spinach', favorite: true },
      { id: 3, name: 'Rice', favorite: false },
    ]);
    recipeServices.searchRecipes.mockResolvedValue([
      { recipe: { id: 22, name: 'Garlic Spinach Pasta' }, matchScore: 90, favoriteIngredients: ['Garlic', 'Spinach'] },
    ]);

    render(<RecipesPanel currentUser={{ id: 1, token: 'tok' }} />);
    const submitButton = screen.getByText('Search', { selector: 'button[type="submit"]' });
    await waitFor(() => expect(submitButton).not.toBeDisabled());

    // Select a specific favorite ingredient from the dropdown
    const favSelect = await screen.findByLabelText('Favorite Ingredient');
    fireEvent.change(favSelect, { target: { value: 'Garlic' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(recipeServices.searchRecipes).toHaveBeenCalledWith(
        expect.objectContaining({
          favoriteIngredients: ['Garlic'],
          ingredients: ['Garlic', 'Spinach', 'Rice'],
        })
      );
    });
    expect(screen.getByTestId('recipe-favorite-ingredients')).toHaveTextContent('Garlic, Spinach');

    // Clear specific dropdown and check "Only show recipes with my favorite ingredients"
    fireEvent.change(favSelect, { target: { value: '' } });
    const favCheck = screen.getByLabelText('Only show recipes with my favorite ingredients');
    fireEvent.click(favCheck);
    expect(favCheck).toBeChecked();
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(recipeServices.searchRecipes).toHaveBeenCalledWith(
        expect.objectContaining({
          favoriteIngredients: ['Garlic', 'Spinach'],
          ingredients: ['Garlic', 'Spinach', 'Rice'],
        })
      );
    });
  });

  it('calls searchRecipes with the random flag when Random button is clicked', async () => {
    recipeServices.searchRecipes.mockResolvedValue([]);
    render(<RecipesPanel />);
    const randomButton = screen.getByText('Random', { selector: 'button' });

    await waitFor(() => expect(randomButton).not.toBeDisabled());

    fireEvent.click(randomButton);

    await waitFor(() => {
      expect(recipeServices.searchRecipes).toHaveBeenCalledWith(
        expect.objectContaining({ random: true, query: '', ingredients: [], requireAllIngredients: false })
      );
    });
  });

  it('handles onlyMakeNow mutually excluding onlyCurrentIngredients', async () => {
    render(<RecipesPanel />);
    const currentIngredientsCheck = screen.getByLabelText('Only show recipes with some current ingredients');
    const makeNowCheck = screen.getByLabelText('Only show recipes I can make right now');

    await waitFor(() => expect(currentIngredientsCheck).not.toBeDisabled());

    fireEvent.click(currentIngredientsCheck);
    expect(currentIngredientsCheck).toBeChecked();

    fireEvent.click(makeNowCheck);
    expect(makeNowCheck).toBeChecked();
    expect(currentIngredientsCheck).not.toBeChecked();
    expect(currentIngredientsCheck).toBeDisabled();
  });

  it('correctly maps raw recipe objects into RecipeCards', async () => {
    const mockDirectRecipes = [{ id: '1', name: 'Mac and Cheese' }, { id: '2', name: 'Tomato Soup' }];
    recipeServices.searchRecipes.mockResolvedValue(mockDirectRecipes);

    render(<RecipesPanel />);
    const recipeSearchInput = screen.getByPlaceholderText('e.g. Chicken Alfredo, Tacos...');
    const submitButton = screen.getByText('Search', { selector: 'button[type="submit"]' });

    await waitFor(() => expect(submitButton).not.toBeDisabled());

    fireEvent.change(recipeSearchInput, { target: { value: 'Soup' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      const recipeCards = screen.getAllByTestId('recipe-card');
      expect(recipeCards).toHaveLength(2);
      expect(recipeCards[0]).toHaveTextContent('Mac and Cheese');
      expect(recipeCards[1]).toHaveTextContent('Tomato Soup');
    });
  });

  it('displays no matching recipes message when search returns empty', async () => {
    recipeServices.searchRecipes.mockResolvedValue([]);
    render(<RecipesPanel />);
    const recipeSearchInput = screen.getByPlaceholderText('e.g. Chicken Alfredo, Tacos...');
    const submitButton = screen.getByText('Search', { selector: 'button[type="submit"]' });

    await waitFor(() => expect(submitButton).not.toBeDisabled());

    fireEvent.change(recipeSearchInput, { target: { value: 'Unknown Recipe' } });
    fireEvent.click(submitButton);

    expect(await screen.findByText('No recipes match your search criteria.')).toBeInTheDocument();
  });

  it('clears the form inputs when the search is cleared', async () => {
    recipeServices.searchRecipes.mockResolvedValue([]);
    render(<RecipesPanel />);
    const recipeSearchInput = screen.getByPlaceholderText('e.g. Chicken Alfredo, Tacos...');
    const submitButton = screen.getByText('Search', { selector: 'button[type="submit"]' });

    await waitFor(() => expect(submitButton).not.toBeDisabled());

    fireEvent.change(recipeSearchInput, { target: { value: 'Tacos' } });
    fireEvent.click(submitButton);

    const clearButton = await screen.findByTitle('Clear search');
    fireEvent.click(clearButton);

    expect(recipeSearchInput.value).toBe('');
  });

  it('refreshes the feed when Refresh Feed button is clicked', async () => {
    recipeServices.getAllRecipes.mockResolvedValue([{ id: '3', name: 'Fresh Salad' }]);
    render(<RecipesPanel />);
    const refreshButton = screen.getByText('Refresh feed', { selector: 'button' });

    await waitFor(() => expect(refreshButton).not.toBeDisabled());

    fireEvent.click(refreshButton);

    await waitFor(() => {
      expect(screen.getByTestId('recipe-card')).toHaveTextContent('Fresh Salad');
    });
  });

  // --- NEW ADD RECIPE MODAL TESTS ---

  it('opens and closes the Add Recipe modal', async () => {
    render(<RecipesPanel />);
    const addButton = await screen.findByText('+ Add Recipe');
    
    // Open Modal
    fireEvent.click(addButton);
    expect(screen.getByText('Add Comprehensive Recipe')).toBeInTheDocument();

    // Close Modal
    const cancelButton = screen.getByText('Cancel');
    fireEvent.click(cancelButton);
    expect(screen.queryByText('Add Comprehensive Recipe')).not.toBeInTheDocument();
  });

  it('updates standard, nested, and array fields in the modal form', async () => {
    render(<RecipesPanel />);
    fireEvent.click(await screen.findByText('+ Add Recipe'));

    // Update standard field (Recipe Name)
    const recipeNameInput = screen.getAllByLabelText('Name *')[0]; // The first one is Recipe Name, second is Ingredient Name
    fireEvent.change(recipeNameInput, { target: { name: 'name', value: 'Test Cake' } });
    expect(recipeNameInput.value).toBe('Test Cake');

    // Update nested field (Nutrition -> Calories)
    const caloriesInput = screen.getByLabelText('Calories');
    fireEvent.change(caloriesInput, { target: { value: '300' } });
    expect(caloriesInput.value).toBe('300');

    // Update array field (Instructions -> Step 1)
    const step1Input = screen.getByLabelText('Step 1 *');
    fireEvent.change(step1Input, { target: { value: 'Mix ingredients.' } });
    expect(step1Input.value).toBe('Mix ingredients.');
  });

  it('adds and removes dynamic array items', async () => {
    render(<RecipesPanel />);
    fireEvent.click(await screen.findByText('+ Add Recipe'));

    // Check adding an ingredient
    const initialQtyInputs = screen.getAllByLabelText('Qty').length;
    const addIngredientBtn = screen.getByText('+ Add Ingredient');
    fireEvent.click(addIngredientBtn);
    expect(screen.getAllByLabelText('Qty').length).toBe(initialQtyInputs + 1);

    // Check adding a preference tag
    const addTagBtn = screen.getByText('+ Add Tag');
    fireEvent.click(addTagBtn);
    const tagInputs = screen.getAllByPlaceholderText('Name (e.g. diet)');
    expect(tagInputs.length).toBe(2); // 1 default + 1 new

    // Check removing a preference tag
    const removeTagBtn = tagInputs[1].nextSibling.nextSibling; // The 'X' button next to the inputs
    fireEvent.click(removeTagBtn);
    expect(screen.getAllByPlaceholderText('Name (e.g. diet)').length).toBe(1);
  });

  it('submits the form successfully and calls createRecipe API', async () => {
    render(<RecipesPanel currentUser={{ token: 'mock-token' }} />);
    fireEvent.click(await screen.findByText('+ Add Recipe'));

    // Fill out ALL required fields to satisfy HTML validation
    
    // 1. Recipe Name
    const recipeNameInput = screen.getAllByLabelText('Name *')[0];
    fireEvent.change(recipeNameInput, { target: { name: 'name', value: 'Delicious Soup' } });

    // 2. Ingredient Name (The second 'Name *' label on the screen)
    const ingredientNameInput = screen.getAllByLabelText('Name *')[1];
    fireEvent.change(ingredientNameInput, { target: { value: 'Water' } });

    // 3. Instruction Step
    const instructionInput = screen.getByLabelText('Step 1 *');
    fireEvent.change(instructionInput, { target: { value: 'Boil it.' } });

    // Submit form
    const saveButton = screen.getByText('Save Recipe');
    fireEvent.click(saveButton);

    // Wait for the API call to process
    await waitFor(() => {
      expect(recipeServices.createRecipe).toHaveBeenCalled();
    });

    // Ensure the modal automatically closes upon successful submission
    await waitFor(() => {
      expect(screen.queryByText('Add Comprehensive Recipe')).not.toBeInTheDocument();
    });
  });

  it('resets all modal fields when cancelled and reopened', async () => {
    render(<RecipesPanel />);
    const addButton = await screen.findByText('+ Add Recipe');
    fireEvent.click(addButton);

    // Fill standard, nested, and array fields, plus add an extra ingredient row
    fireEvent.change(screen.getAllByLabelText('Name *')[0], { target: { name: 'name', value: 'Cancelled Cake' } });
    fireEvent.change(screen.getByLabelText('Calories'), { target: { value: '450' } });
    fireEvent.change(screen.getAllByLabelText('Name *')[1], { target: { value: 'Flour' } });
    fireEvent.change(screen.getByLabelText('Step 1 *'), { target: { value: 'Bake it.' } });
    fireEvent.change(screen.getByPlaceholderText('Name (e.g. diet)'), { target: { value: 'diet' } });
    fireEvent.click(screen.getByText('+ Add Ingredient'));
    expect(screen.getAllByLabelText('Qty')).toHaveLength(2);

    // Cancel and reopen
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.queryByText('Add Comprehensive Recipe')).not.toBeInTheDocument();

    fireEvent.click(addButton);
    expect(screen.getAllByLabelText('Name *')[0].value).toBe('');
    expect(screen.getByLabelText('Calories').value).toBe('');
    expect(screen.getAllByLabelText('Name *')[1].value).toBe('');
    expect(screen.getByLabelText('Step 1 *').value).toBe('');
    expect(screen.getByPlaceholderText('Name (e.g. diet)').value).toBe('');
    expect(screen.getAllByLabelText('Qty')).toHaveLength(1);
  });

  it('starts with blank fields when reopened after submitting a recipe', async () => {
    render(<RecipesPanel currentUser={{ token: 'mock-token' }} />);
    const addButton = await screen.findByText('+ Add Recipe');
    fireEvent.click(addButton);

    fireEvent.change(screen.getAllByLabelText('Name *')[0], { target: { name: 'name', value: 'Tomato Soup' } });
    fireEvent.change(screen.getAllByLabelText('Name *')[1], { target: { value: 'Tomatoes' } });
    fireEvent.change(screen.getByLabelText('Step 1 *'), { target: { value: 'Simmer for 20 minutes.' } });

    fireEvent.click(screen.getByText('Save Recipe'));

    await waitFor(() => {
      expect(screen.queryByText('Add Comprehensive Recipe')).not.toBeInTheDocument();
    });

    // Reopen and ensure nested array fields were not mutated in place
    fireEvent.click(addButton);
    expect(screen.getAllByLabelText('Name *')[0].value).toBe('');
    expect(screen.getAllByLabelText('Name *')[1].value).toBe('');
    expect(screen.getByLabelText('Step 1 *').value).toBe('');
  });
});
