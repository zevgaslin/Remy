import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import BarcodeScanner from './BarcodeScanner';
import { packageQuantity } from '../utils/packageQuantity';
import { PANTRY_UNIT_CATEGORIES, getUnitEquivalents } from '../utils/unitConversion';
import { buildStandardDietIngredients, isStandardDietTrigger } from '../utils/standardDiet';
import './AddIngredientModal.css';
import { createIngredient, updateIngredient } from '../services/ingredientServices';

const NUTRITION_FIELDS = [
  { key: 'calories', label: 'Calories' },
  { key: 'protein', label: 'Protein (g)' },
  { key: 'carbs', label: 'Carbs (g)' },
  { key: 'fat', label: 'Fat (g)' },
];

// Blank inputs mean "not provided", so send null rather than 0.
function toOptionalNumber(value) {
  return value === '' ? null : Number(value);
}

function AddIngredientModal({ token, onClose, onAdded, ingredient = null, onSaved }) {
  const formId = useId();
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);
  const editing = ingredient != null;
  const title = editing ? 'Edit Ingredient' : 'Add Ingredient';
  const [activeTab, setActiveTab] = useState('manual');
  const [name, setName] = useState(ingredient?.name ?? '');
  const [quantity, setQuantity] = useState(String(ingredient?.quantity ?? 1));
  const [unit, setUnit] = useState(ingredient?.unit ?? '');
  const [expirationDate, setExpirationDate] = useState(ingredient?.expirationDate ?? '');
  const [favorite, setFavorite] = useState(Boolean(ingredient?.favorite));
  const [nutrition, setNutrition] = useState(() => Object.fromEntries(NUTRITION_FIELDS.map(({ key }) => [key, ingredient?.[key] == null ? '' : String(ingredient[key])])));
  const [scannedProduct, setScannedProduct] = useState(null);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const standardDietTriggeredRef = useRef(false);

  function applyProduct(product) {
    setName(product.name || '');
    const packageAmount = packageQuantity(product.packageSize, product.basisUnit);
    setQuantity(packageAmount ? String(packageAmount.quantity) : '');
    setUnit(product.basisUnit || packageAmount?.unit || '');
    setNutrition(Object.fromEntries(NUTRITION_FIELDS.map(({ key }) => {
      const value = product.nutritionPer100?.[key];
      return [key, typeof value === 'number' && Number.isFinite(value) && value >= 0 ? String(Number((value / 100).toFixed(8))) : ''];
    })));
    setScannedProduct({ ...product, basisUnit: product.basisUnit || packageAmount?.unit || null, hasPackageAmount: !!packageAmount });
    setError(null);
    setActiveTab('manual');
  }

  async function seedStandardDiet() {
    if (editing || standardDietTriggeredRef.current) return;
    standardDietTriggeredRef.current = true;
    setError(null);
    setSubmitting(true);
    const created = [];
    try {
      for (const item of buildStandardDietIngredients()) {
        created.push(await createIngredient(token, item));
      }
      onAdded(created);
    } catch (err) {
      standardDietTriggeredRef.current = false;
      if (created.length > 0) {
        onAdded(created);
      } else {
        setError(err.message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleNameChange(event) {
    const nextName = event.target.value;
    setName(nextName);
    if (!editing && !submitting && isStandardDietTrigger(nextName)) {
      seedStandardDiet();
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!editing && isStandardDietTrigger(name)) {
      await seedStandardDiet();
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const values = {
        name,
        quantity: Number(quantity),
        unit,
        expirationDate,
        calories: toOptionalNumber(nutrition.calories),
        protein: toOptionalNumber(nutrition.protein),
        carbs: toOptionalNumber(nutrition.carbs),
        fat: toOptionalNumber(nutrition.fat),
        ...((favorite || ingredient?.favorite != null) ? { favorite } : {}),
      };
      const saved = editing ? await updateIngredient(token, ingredient.id, values) : await createIngredient(token, values);
      if (editing) onSaved(saved);
      else onAdded(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const unitEquivalents = !scannedProduct && unit && Number(quantity) > 0
    ? getUnitEquivalents(quantity, unit, name)
    : [];

  return createPortal(
    <div className="auth-modal-backdrop" onClick={() => { if (!submitting) onClose(); }}>
      <div className="auth-modal ingredient-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className="ingredient-modal-heading">
        <div className="auth-modal-header">
          <h2>{title}</h2>
          <button type="button" className="auth-modal-close" aria-label="Close" onClick={() => { if (!submitting) onClose(); }}>
            ×
          </button>
        </div>
        <div className="ingredient-entry-tabs" role="tablist" aria-label="Ingredient entry method">
          {['manual', 'scan'].map((tab) => (
            <button key={tab} type="button" role="tab" id={`ingredient-${tab}-tab`}
              aria-selected={activeTab === tab} aria-controls={`ingredient-${tab}-panel`}
              tabIndex={activeTab === tab ? 0 : -1}
              onClick={() => setActiveTab(tab)}
              onKeyDown={(event) => {
                if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                  event.preventDefault();
                  const next = event.key === 'Home' ? 'manual' : event.key === 'End' ? 'scan' : activeTab === 'manual' ? 'scan' : 'manual';
                  setActiveTab(next);
                  document.getElementById(`ingredient-${next}-tab`)?.focus();
                }
              }}>
              {tab === 'manual' ? 'Manual Entry' : 'Scan Barcode'}
            </button>
          ))}
        </div>
        </div>
        <div className="ingredient-modal-body" role="region" aria-label="Ingredient details" tabIndex={0}>
        {activeTab === 'scan' && <div role="tabpanel" id="ingredient-scan-panel" aria-labelledby="ingredient-scan-tab"><BarcodeScanner token={token} onProduct={applyProduct} /></div>}
        <div role="tabpanel" id="ingredient-manual-panel" aria-labelledby="ingredient-manual-tab" hidden={activeTab !== 'manual'}>
        {scannedProduct && <aside className="barcode-product-note" role="status">
          <strong>Food found{scannedProduct.brand ? ` · ${scannedProduct.brand}` : ''}</strong>
          <p>Review the name and nutrition against your label. Values were imported per 100 {scannedProduct.basisUnit || 'g / ml'} and converted to per {unit || 'g / ml'}. Enter how many {unit || 'g / ml'} you have.</p>
          {scannedProduct.packageSize && <p>Package: {scannedProduct.packageSize}</p>}
          <p>{scannedProduct.hasPackageAmount ? 'Quantity starts with the full package size. Edit it to the amount remaining if the package is partially used.' : 'Package quantity could not be determined for this nutrition unit. Enter the amount you have.'}</p>
          {scannedProduct.basisUnit === 'g' && <p>USDA nutrition is per 100 g, including drinks. Use the food’s weight in grams; milliliters are not interchangeable with grams.</p>}
          {scannedProduct.servingSize && <p>Label serving: {scannedProduct.servingSize}</p>}
          {!scannedProduct.basisUnit && <p>Choose whether the nutrition label is per 100 g or per 100 ml below.</p>}
          {NUTRITION_FIELDS.some(({key}) => scannedProduct.nutritionPer100?.[key] == null) && <p>Some nutrition values are missing. Blank fields stay unknown; fill them from the label if available.</p>}
          <a href={scannedProduct.sourceUrl} target="_blank" rel="noreferrer">Source: USDA FoodData Central</a>
          <button type="button" onClick={() => { setScannedProduct(null); setUnit(''); setQuantity('1'); setNutrition({ calories: '', protein: '', carbs: '', fat: '' }); }}>Use a different unit and enter nutrition manually</button>
        </aside>}
        <form id={formId} onSubmit={handleSubmit} className="auth-form">
          {editing && <p className="ingredient-edit-hint">Update any field below. Nutrition values are per unit; if you change units, update nutrition to match.</p>}
          <fieldset disabled={submitting} className="ingredient-form-fields">
          <label>
            Name
            <input type="text" value={name} onChange={handleNameChange} required />
          </label>
          <label>
            Quantity
            <input
              type="number"
              min="0"
              step="any"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              required
            />
          </label>
          <label>
            Unit
            {scannedProduct ? <select value={unit} onChange={event => { setUnit(event.target.value); setQuantity(''); }} required>
              <option value="">Choose the nutrition label basis</option>
              {(!scannedProduct.basisUnit || scannedProduct.basisUnit === 'g') && <option value="g">g — label nutrition per 100 g</option>}
              {(!scannedProduct.basisUnit || scannedProduct.basisUnit === 'ml') && <option value="ml">ml — label nutrition per 100 ml</option>}
            </select> : <>
              <input type="text" list="pantry-unit-options" placeholder="e.g. lb, g, cup, oz, can, each" value={unit}
                onChange={event => setUnit(event.target.value)} required />
              <datalist id="pantry-unit-options">
                {PANTRY_UNIT_CATEGORIES.flatMap(group => group.units).map(u => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </>}
          </label>
          {unitEquivalents.length > 0 && (
            <p className="unit-conversion-preview" data-testid="unit-conversion-preview" style={{ margin: 0, fontSize: '12px', color: 'var(--text)' }}>
              Auto-converts in recipes &amp; grocery list: {unitEquivalents.slice(0, 3).map(eq => eq.text).join(' · ')}
            </p>
          )}
          <label>
            Expiration Date
            <input
              type="date"
              value={expirationDate}
              onChange={(event) => setExpirationDate(event.target.value)}
              required
            />
          </label>
          <label className="ingredient-favorite-checkbox" style={{ flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={favorite}
              onChange={(event) => setFavorite(event.target.checked)}
            />
            <span>Mark as favorite food</span>
          </label>
          <fieldset className="nutrition-fields">
            <legend>Nutrition per {unit || 'unit'} (optional)</legend>
            {NUTRITION_FIELDS.map(({ key, label }) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={nutrition[key]}
                  onChange={(event) => setNutrition((prev) => ({ ...prev, [key]: event.target.value }))}
                />
              </label>
            ))}
          </fieldset>
          </fieldset>
        </form>
        </div>
        </div>
        {activeTab === 'manual' && <footer className="ingredient-modal-actions">
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button type="submit" form={formId} className="auth-submit" disabled={submitting}>
            {submitting ? (editing ? 'Saving…' : isStandardDietTrigger(name) ? 'Adding Standard Diet...' : 'Adding...') : editing ? 'Save changes' : 'Add Ingredient'}
          </button>
        </footer>}
      </div>
    </div>, document.body
  );
}

export default AddIngredientModal;
