import unittest
from recipe_nutrition_calculation import estimate_weight,estimate_servings,calculate
class CalculationTest(unittest.TestCase):
 def test_metric_total_not_multiplied_by_cups(self):
  self.assertEqual(estimate_weight(dict(name='flour',quantity=2,unit='cups',originalText='2 cups/240 grams flour'),{})['grams'],240)
 def test_packages_and_count(self):
  self.assertAlmostEqual(estimate_weight(dict(name='beans',quantity=2,originalText='2 (15-ounce) cans beans'),{})['grams'],850.485,places=2)
  self.assertEqual(estimate_weight(dict(name='eggs',quantity=3),{})['grams'],150)
 def test_volume_and_optional(self):
  self.assertAlmostEqual(estimate_weight(dict(name='olive oil',quantity=1,unit='tablespoon'),{})['grams'],13.456,places=2)
  self.assertEqual(estimate_weight(dict(name='nuts',optional=True),{})['grams'],0)
 def test_servings_and_scaling(self):
  p=dict(nutrients={str(i):dict(name=k,unit=u,amount=v) for i,k,u,v in [(1008,'Energy','kcal',200),(1003,'Protein','g',10),(1004,'Fat','g',8),(1005,'Carbs','g',22)]})
  result=calculate(dict(name='Test',servings=2),[(1,dict(name='food',quantity=200,unit='grams'),p)])
  self.assertEqual(result['total']['calories'],400)
  self.assertEqual(result['perServing']['calories'],200)
  self.assertEqual(result['perServing']['protein'],10)
  self.assertEqual(estimate_servings(dict(yieldText='4 to 6 servings'),1000)[0],5)
 def test_ranges_and_yield_do_not_become_item_counts(self):
  self.assertAlmostEqual(estimate_weight(dict(name='halloumi',originalText='12 to 14 ounces halloumi'),{})['grams'],368.544,places=2)
  self.assertEqual(estimate_weight(dict(name='cardamom pods',quantity=10),{})['grams'],2)
  self.assertEqual(estimate_servings(dict(name='Cake',yieldText='1 9-inch cake; 10 to 12 servings'),1000)[0],11)
  self.assertEqual(estimate_servings(dict(name='Vinaigrette',yieldText='1 cup'),240)[0],16)
 def test_unknown_nutrient_not_zero(self):
  result=calculate(dict(servings=1),[(1,dict(name='food',quantity=100,unit='grams'),dict(nutrients={}))])
  self.assertIsNone(result['perServing']['calories'])
if __name__=='__main__':unittest.main()
