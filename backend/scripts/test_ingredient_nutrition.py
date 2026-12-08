import unittest
from populate_ingredient_nutrition import normalize, food_keys

class NutritionMatchingTest(unittest.TestCase):
    def test_formatting_only(self):
        self.assertEqual(normalize('  Olive   Oil '),'olive oil')
        self.assertNotEqual(normalize('raw rice'),normalize('cooked rice'))
        self.assertNotEqual(normalize('salted butter'),normalize('unsalted butter'))
    def test_raw_and_prepared_foods_stay_distinct(self):
        self.assertIn('onions',food_keys('Onions, raw'))
        self.assertNotIn('onions',food_keys('Onions, cooked, boiled'))
        self.assertNotIn('basil',food_keys('Spices, basil, dried'))

from nutrition_matching import clean_name, FoodMatcher

class RecipeNameCleanupTest(unittest.TestCase):
    def test_quantities_and_preparation(self):
        self.assertEqual(clean_name('cups/320 grams all-purpose flour'),'all-purpose flour')
        self.assertEqual(clean_name('garlic cloves, finely chopped'),'garlic cloves')
        self.assertEqual(clean_name('boneless, skinless chicken thighs'),'boneless skinless chicken thighs')
        self.assertEqual(clean_name('(15-ounce) can chickpeas, rinsed'),'canned chickpeas')
    def test_suffix_food_form_is_preserved(self):
        self.assertEqual(clean_name('butter, unsalted'),'unsalted butter')
        self.assertEqual(clean_name('tomatoes, canned'),'canned tomatoes')
        self.assertEqual(clean_name('peas, frozen'),'frozen peas')

    def test_critical_qualifiers_survive(self):
        for name in ['cooked rice','dried basil','frozen spinach','unsalted butter','garlic powder','full-fat coconut milk']:
            self.assertEqual(clean_name(name),name)
        self.assertIn('cooked',clean_name('rice (cooked)'))
    def test_blend_and_alternative_provenance(self):
        nutrient={'id':1093,'name':'Sodium','unitName':'mg'}
        foods=[dict(fdcId=1,description='Salt',foodNutrients=[dict(nutrient=nutrient,amount=100)],foodPortions=[]),
               dict(fdcId=2,description='Pepper',foodNutrients=[dict(nutrient=nutrient,amount=10)],foodPortions=[])]
        m=FoodMatcher(foods,{},dict(salt=1,pepper=2),{})
        blend,method,note=m.match('salt and pepper')
        self.assertEqual(method,'assumed_blend_estimate')
        self.assertEqual(blend['foodNutrients'][0]['amount'],91)
        self.assertEqual(sum(s['mass_fraction'] for s in blend['_source_foods']),1)
        self.assertIn('90%',note)
        self.assertEqual(m.match('salt or pepper')[1],'alternative_default_estimate')
        self.assertIsNone(m.match('salt substitute'))
        self.assertIsNone(m.match('123'))

class ReviewedBlendTest(unittest.TestCase):
    def test_missing_nutrients_remain_unknown(self):
        from nutrition_matching import reviewed_blend
        protein={'id':1003,'name':'Protein','unitName':'g'}
        sodium={'id':1093,'name':'Sodium','unitName':'mg'}
        foods={1:dict(fdcId=1,description='First',foodNutrients=[dict(nutrient=protein,amount=10),dict(nutrient=sodium,amount=20)]),
               2:dict(fdcId=2,description='Second',foodNutrients=[dict(nutrient=protein,amount=2)])}
        result=reviewed_blend(foods,[dict(fdc_id=1,mass_fraction=.5),dict(fdc_id=2,mass_fraction=.5)])
        self.assertEqual(len(result['foodNutrients']),1)
        self.assertEqual(result['foodNutrients'][0]['amount'],6)
        self.assertEqual(result['foodPortions'],[])
        with self.assertRaises(ValueError):
            reviewed_blend(foods,[dict(fdc_id=1,mass_fraction=.4)])

if __name__=='__main__':unittest.main()
