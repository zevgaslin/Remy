import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import RecipeNutritionSummary from './RecipeNutritionSummary';
describe('Recipe nutrition', () => {
  it('separates serving macros and recipe totals and shows assumptions', () => {
    render(<RecipeNutritionSummary recipe={{ document: {
      nutrition: { estimated: true, calories: 200, protein: 10, carbs: 22, fat: 8 },
      nutritionCalculation: { servings: 2, servingsMethod: 'estimated_350g_portions',
        total: { calories: 400, protein: 20, carbs: 44, fat: 16 },
        notes: ['Optional ingredients omitted.'], ingredients: [{ name: 'Flour', grams: 120, estimated: true, notes: ['Assumed one cup.'] }] }
    } }} />);
    expect(screen.getByText('Estimated nutrition')).toBeInTheDocument();
    expect(screen.getByText('Calories: 200 kcal')).toBeInTheDocument();
    expect(screen.getByText('Calories: 400 kcal')).toBeInTheDocument();
    expect(screen.getByText(/2 servings.*estimated yield/)).toBeInTheDocument();
    expect(screen.getByText(/Flour: 120 g.*estimated.*Assumed one cup/)).toBeInTheDocument();
  });
  it('uses existing macros without treating unknown fields as zero', () => {
    render(<RecipeNutritionSummary compact recipe={{ nutrition: { calories: 100, protein: null } }} />);
    expect(screen.getByText('Protein: Unknown')).toBeInTheDocument();
    expect(screen.getByText('Calories: 100 kcal')).toBeInTheDocument();
  });
});
