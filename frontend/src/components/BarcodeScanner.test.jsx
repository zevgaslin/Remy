import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AddIngredientModal from './AddIngredientModal';
import { lookupBarcode, startBarcodeReader } from '../services/barcodeServices';
import { createIngredient, updateIngredient } from '../services/ingredientServices';
vi.mock('../services/barcodeServices', async original => ({ ...await original(), lookupBarcode: vi.fn(), startBarcodeReader: vi.fn() }));
vi.mock('../services/ingredientServices', () => ({ createIngredient: vi.fn(), updateIngredient: vi.fn() }));
const product = { barcode: '3017620422003', name: 'Hazelnut spread', brand: 'Example', packageSize: '400 g', servingSize: '15 g', basisUnit: 'g', nutritionPer100: { calories: 540, protein: 6, carbs: 58, fat: null }, sourceUrl: 'https://fdc.nal.usda.gov/food-details/123456/nutrients' };
let detect;
let stop;
beforeEach(() => {
  vi.clearAllMocks();
  stop = vi.fn();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] }) } });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  startBarcodeReader.mockImplementation(async (_, callback) => { detect = callback; return { stop: vi.fn() }; });
  lookupBarcode.mockResolvedValue(product);
  createIngredient.mockResolvedValue({ id: 1 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function open() {
  const onAdded = vi.fn();
  const view = render(<AddIngredientModal token="token" onClose={vi.fn()} onAdded={onAdded} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Scan Barcode' }));
  return { ...view, onAdded };
}
it('decodes once, fills editable pantry fields, and saves nutrition per gram', async () => {
  const { onAdded } = open();
  await waitFor(() => expect(startBarcodeReader).toHaveBeenCalled());
  await act(async () => { detect(product.barcode); detect(product.barcode); });
  expect(lookupBarcode).toHaveBeenCalledTimes(1);
  expect(stop).toHaveBeenCalled();
  expect(screen.getByLabelText('Name')).toHaveValue('Hazelnut spread');
  expect(screen.getByLabelText('Calories')).toHaveValue(5.4);
  expect(screen.getByLabelText('Protein (g)')).toHaveValue(0.06);
  expect(screen.getByLabelText('Fat (g)')).toHaveValue(null);
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My spread' } });
  expect(screen.getByLabelText('Quantity')).toHaveValue(400);
  fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '150' } });
  fireEvent.change(screen.getByLabelText('Expiration Date'), { target: { value: '2027-03-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add Ingredient' }));
  await waitFor(() => expect(onAdded).toHaveBeenCalledWith({ id: 1 }));
  expect(createIngredient).toHaveBeenCalledWith('token', expect.objectContaining({ name: 'My spread', quantity: 150, unit: 'g', calories: 5.4, protein: 0.06, carbs: 0.58, fat: null }));
});
it('supports manually typing a barcode and keeps ml separate from g', async () => {
  lookupBarcode.mockResolvedValue({ ...product, packageSize: '1 L', basisUnit: 'ml', nutritionPer100: { calories: 40, protein: 0, carbs: 10, fat: 0 } });
  open();
  fireEvent.change(screen.getByLabelText('Barcode number'), { target: { value: product.barcode } });
  fireEvent.click(screen.getByRole('button', { name: 'Look up barcode' }));
  await waitFor(() => expect(screen.getByLabelText('Unit')).toHaveValue('ml'));
  expect(screen.getByLabelText('Quantity')).toHaveValue(1000);
  expect(screen.getByLabelText('Calories')).toHaveValue(0.4);
  expect(screen.getByLabelText('Protein (g)')).toHaveValue(0);
  fireEvent.click(screen.getByRole('button', { name: 'Use a different unit and enter nutrition manually' }));
  expect(screen.getByLabelText('Calories')).toHaveValue(null);
  expect(screen.getByLabelText('Unit')).toHaveValue('');
});
it('requires confirmation of missing nutrition basis and preserves an entered expiration date', async () => {
  lookupBarcode.mockResolvedValue({ ...product, packageSize: '1 bottle', basisUnit: null });
  render(<AddIngredientModal token="token" onClose={vi.fn()} onAdded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Expiration Date'), { target: { value: '2027-01-02' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Scan Barcode' }));
  fireEvent.change(screen.getByLabelText('Barcode number'), { target: { value: product.barcode } });
  fireEvent.click(screen.getByRole('button', { name: 'Look up barcode' }));
  await screen.findByText(/Choose whether the nutrition label/);
  expect(screen.getByLabelText('Unit')).toHaveValue('');
  expect(screen.getByLabelText('Quantity')).toHaveValue(null);
  expect(screen.getByLabelText('Expiration Date')).toHaveValue('2027-01-02');
});
it('explains missing products, allows retry, and never overwrites manual data on failure', async () => {
  lookupBarcode.mockRejectedValueOnce(new Error('Product not found'));
  render(<AddIngredientModal token="token" onClose={vi.fn()} onAdded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My milk' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Scan Barcode' }));
  fireEvent.change(screen.getByLabelText('Barcode number'), { target: { value: product.barcode } });
  fireEvent.click(screen.getByRole('button', { name: 'Look up barcode' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Product not found');
  fireEvent.click(screen.getByRole('tab', { name: 'Manual Entry' }));
  expect(screen.getByLabelText('Name')).toHaveValue('My milk');
});
it('aborts lookup when leaving Scan and ignores a late response', async () => {
  let resolve;
  lookupBarcode.mockImplementation(() => new Promise(done => { resolve = done; }));
  open();
  fireEvent.change(screen.getByLabelText('Barcode number'), { target: { value: product.barcode } });
  fireEvent.click(screen.getByRole('button', { name: 'Look up barcode' }));
  const signal = lookupBarcode.mock.calls[0][2];
  fireEvent.click(screen.getByRole('tab', { name: 'Manual Entry' }));
  expect(signal.aborted).toBe(true);
  await act(async () => resolve(product));
  expect(screen.getByLabelText('Name')).toHaveValue('');
});

it('keeps USDA drink nutrition on a gram basis instead of assuming a density', async () => {
  lookupBarcode.mockResolvedValue({ ...product, name: 'Juice', packageSize: '1 L', servingSize: '240 ml',
    basisUnit: 'g', nutritionPer100: { calories: 40, protein: 0, carbs: 10, fat: 0 } });
  open();
  fireEvent.change(screen.getByLabelText('Barcode number'), { target: { value: product.barcode } });
  fireEvent.click(screen.getByRole('button', { name: 'Look up barcode' }));
  await waitFor(() => expect(screen.getByLabelText('Unit')).toHaveValue('g'));
  expect(screen.getByLabelText('Quantity')).toHaveValue(null);
  expect(screen.getByLabelText('Calories')).toHaveValue(0.4);
  expect(screen.queryByRole('option', { name: /per 100 ml/ })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Source: USDA FoodData Central' })).toHaveAttribute('href', product.sourceUrl);
});

it('saves an edited ingredient from the footer after barcode lookup fills a long product description', async () => {
  const onSaved = vi.fn();
  updateIngredient.mockResolvedValue({ id: 8 });
  lookupBarcode.mockResolvedValue({ ...product, brand: 'A long brand description '.repeat(20) });
  const { container } = render(<section style={{ overflow: 'hidden', transform: 'translateZ(0)', height: 200 }}>
    <AddIngredientModal token="token" ingredient={{ id: 8, name: 'Old food', quantity: 1, unit: 'g', expirationDate: '2027-03-01' }} onClose={vi.fn()} onSaved={onSaved} />
  </section>);
  // The popup escapes the pantry card's clipping and stacking context.
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(document.body.style.overflow).toBe('hidden');
  fireEvent.click(screen.getByRole('tab', { name: 'Scan Barcode' }));
  fireEvent.change(screen.getByLabelText('Barcode number'), { target: { value: product.barcode } });
  fireEvent.click(screen.getByRole('button', { name: 'Look up barcode' }));
  await screen.findByText(/Food found/);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ id: 8 }));
  expect(updateIngredient).toHaveBeenCalledWith('token', 8, expect.objectContaining({ name: product.name, quantity: 400, unit: 'g', calories: 5.4 }));
});
