export const STANDARD_DIET_TRIGGER = 'standard diet';

export function isStandardDietTrigger(value) {
  return String(value ?? '').trim().toLowerCase() === STANDARD_DIET_TRIGGER;
}

function expirationDateInDays(days, baseDate = new Date()) {
  const target = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + days);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Nutrition values are per 1 unit (matching AddIngredientModal / IngredientsPanel conventions).
const STANDARD_DIET_ITEMS = [
  { name: 'Chicken Breast', quantity: 2, unit: 'lb', expiresInDays: 4, calories: 544, protein: 102, carbs: 0, fat: 12 },
  { name: 'Ground Beef', quantity: 1, unit: 'lb', expiresInDays: 3, calories: 1152, protein: 82, carbs: 0, fat: 90 },
  { name: 'Eggs', quantity: 12, unit: 'each', expiresInDays: 21, calories: 72, protein: 6, carbs: 0.4, fat: 5 },
  { name: 'Milk', quantity: 8, unit: 'cup', expiresInDays: 10, calories: 122, protein: 8, carbs: 12, fat: 5 },
  { name: 'Butter', quantity: 16, unit: 'tbsp', expiresInDays: 45, calories: 102, protein: 0.1, carbs: 0, fat: 11.5 },
  { name: 'Cheddar Cheese', quantity: 8, unit: 'oz', expiresInDays: 28, calories: 114, protein: 7, carbs: 0.4, fat: 9.4 },
  { name: 'Greek Yogurt', quantity: 32, unit: 'oz', expiresInDays: 14, calories: 20, protein: 2.8, carbs: 1.1, fat: 0.5 },
  { name: 'Spinach', quantity: 5, unit: 'oz', expiresInDays: 5, calories: 7, protein: 0.8, carbs: 1, fat: 0.1 },
  { name: 'Broccoli', quantity: 1, unit: 'lb', expiresInDays: 6, calories: 154, protein: 12.8, carbs: 30, fat: 1.7 },
  { name: 'Carrots', quantity: 1, unit: 'lb', expiresInDays: 21, calories: 186, protein: 4.2, carbs: 43.5, fat: 1.1 },
  { name: 'Yellow Onion', quantity: 3, unit: 'each', expiresInDays: 30, calories: 44, protein: 1.2, carbs: 10.3, fat: 0.1 },
  { name: 'Garlic', quantity: 10, unit: 'clove', expiresInDays: 30, calories: 4, protein: 0.2, carbs: 1, fat: 0 },
  { name: 'Tomatoes', quantity: 4, unit: 'each', expiresInDays: 7, calories: 22, protein: 1.1, carbs: 4.8, fat: 0.2 },
  { name: 'Bananas', quantity: 6, unit: 'each', expiresInDays: 5, calories: 105, protein: 1.3, carbs: 27, fat: 0.4 },
  { name: 'White Rice', quantity: 4, unit: 'cup', expiresInDays: 365, calories: 675, protein: 13, carbs: 148, fat: 1.2 },
  { name: 'Pasta', quantity: 1, unit: 'lb', expiresInDays: 365, calories: 1680, protein: 59, carbs: 340, fat: 7 },
  { name: 'Bread', quantity: 16, unit: 'slice', expiresInDays: 7, calories: 75, protein: 2.5, carbs: 14, fat: 1 },
  { name: 'Olive Oil', quantity: 16, unit: 'oz', expiresInDays: 365, calories: 250, protein: 0, carbs: 0, fat: 28 },
  { name: 'Black Beans', quantity: 2, unit: 'can', expiresInDays: 365, calories: 380, protein: 24, carbs: 68, fat: 1.5 },
  { name: 'Rolled Oats', quantity: 4, unit: 'cup', expiresInDays: 180, calories: 307, protein: 10.7, carbs: 54.8, fat: 5.3 },
];

export function buildStandardDietIngredients(baseDate = new Date()) {
  return STANDARD_DIET_ITEMS.map(({ expiresInDays, ...item }) => ({
    ...item,
    expirationDate: expirationDateInDays(expiresInDays, baseDate),
    favorite: false,
  }));
}
