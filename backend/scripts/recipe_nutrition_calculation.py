"""Deterministic estimates; weights are edible grams, source quantities stay unchanged."""
import math,re,unicodedata
from fractions import Fraction
VERSION='2026-12-07-v1'
NUMBER=r'(?:\d+\s+\d+/\d+|\d+/\d+|\d+(?:\.\d+)?)'
MASS={'g':1,'gram':1,'grams':1,'kg':1000,'kilogram':1000,'kilograms':1000,'oz':28.3495,'ounce':28.3495,'ounces':28.3495,'lb':453.592,'lbs':453.592,'pound':453.592,'pounds':453.592}
VOLUME={'tsp':4.92892,'teaspoon':4.92892,'teaspoons':4.92892,'tbsp':14.7868,'tablespoon':14.7868,'tablespoons':14.7868,'cup':236.588,'cups':236.588,'ml':1,'milliliter':1,'milliliters':1,'liter':1000,'liters':1000,'quart':946.353,'quarts':946.353,'pint':473.176,'pints':473.176,'gallon':3785.41,'gallons':3785.41,'fluid ounce':29.5735,'fluid ounces':29.5735}
COUNTS=[(r'garlic',3),(r'taco shell|tostada',12),(r'lasagna|noodle',25),(r'egg',50),(r'shallot',40),(r'scallion|green onion',15),(r'onion',150),(r'lemon',60),(r'lime',45),(r'orange',130),(r'avocado',150),(r'banana',118),(r'apple',180),(r'carrot',61),(r'tomato',123),(r'potato',170),(r'dried.*(?:chile|pepper)',2),(r'jalape',14),(r'serrano',6),(r'bell pepper',150),(r'pepper|chile',45),(r'chicken.*breast',174),(r'chicken.*thigh',100),(r'tortilla',30),(r'bread|toast',30),(r'ginger',5),(r'cinnamon',2.6),(r'vanilla.*(?:bean|pod)',2),(r'nutmeg',2),(r'star anise',1),(r'peppercorn',.06),(r'thyme|rosemary|dill|tarragon',1),(r'cardamom',.2),(r'bay leaf|bay leaves',.2),(r'clove',.2),(r'clams?|oyster',15),(r'basil|mint|parsley|sage',.2),(r'fish|salmon|steak',180)]
def text(s):
    s=re.sub(r'(?<=\d)(?=[¼½¾⅓⅔⅛⅜⅝⅞])',' ',s or '')
    return unicodedata.normalize('NFKC',s).replace('⁄','/').lower()
def number(s):return float(sum(Fraction(p) for p in s.split()))
def first_quantity(s):
    m=re.match(r'^\s*('+NUMBER+r')(?:\s*(?:to|[-–])\s*('+NUMBER+r'))?',s)
    return ((number(m[1])+number(m[2]))/2 if m[2] else number(m[1])) if m else None

def density(name):
    for pattern,value in [(r'honey|molasses|syrup',1.4),(r'flour|starch|cocoa',.53),(r'powdered sugar',.5),(r'sugar',.85),(r'kosher salt',.6),(r'salt',1.2),(r'oil|butter',.91),(r'parsley|cilantro|basil|leaf|leaves|herbs',.12),(r'cumin|spice|paprika|pepper|cinnamon|turmeric',.5),(r'rice|quinoa|lentil',.8),(r'nuts|almond|walnut|oats',.45),(r'milk|cream|yogurt',1.03),(r'water|stock|broth|juice|vinegar|wine',1)]:
        if re.search(pattern,name):return value
    return .7

def portion_weight(portions,unit):
    key={'tbsp':'tablespoon','tsp':'teaspoon'}.get(unit,unit.rstrip('s'))
    for p in portions or []:
        label=' '.join(str(p.get(k,'') or '') for k in ('modifier','portionDescription')).lower()+' '+p.get('measureUnit',{}).get('name','').lower()
        if re.search(r'\b'+re.escape(key)+r'\b',label) and p.get('gramWeight') and p.get('amount',1)>0:
            return float(p['gramWeight'])/float(p.get('amount',1))
    return None

def estimate_weight(item,profile,servings=4,instructions=''):
    raw=text(item.get('originalText') or item.get('name'));name=text(item.get('name'))
    notes=[]
    if item.get('optional'):
        return dict(grams=0,estimated=True,method='optional_omitted',notes=['Optional ingredient omitted from default estimate.'])
    q=item.get('quantity');unit=text(item.get('unit')).strip('. ')
    if q is None:q=first_quantity(raw)
    # Metric equivalents specify the total except when they label one package.
    metric=re.search('('+NUMBER+r')\s*(kilograms?|kg|grams?|g)\b',raw)
    if metric:
        grams=number(metric[1])*(1000 if metric[2] in ('kg','kilogram','kilograms') else 1)
        packaged=re.match(r'^\s*'+NUMBER+r'\s*\([^)]*(?:grams?|kg|g)\)',raw)
        if packaged and q:grams*=q
        method='source_metric_weight'
    elif q is not None and unit in MASS:
        grams=float(q)*MASS[unit];method='source_mass'
    else:
        package=re.search('('+NUMBER+r')[ -]*(ounces?|pounds?|oz|lbs?)\b',raw)
        if package and re.search(r'\b(?:can|cans|jar|jars|package|packages|bag|bags)\b',raw):
            grams=number(package[1])*MASS[package[2]]*(q or 1);method='package_weight'
        else:
            measure_text=re.sub(r'^\s*'+NUMBER+r'\s*(?:to|[-–])\s*'+NUMBER,str(q or 1),raw)
            measure=re.match(r'^\s*'+NUMBER+r'\s*(?:(?:heaping|scant|level|packed|rounded)\s+)?(fluid ounces?|tablespoons?|teaspoons?|cups?|pounds?|ounces?|grams?|kilograms?|quarts?|pints?|liters?|milliliters?|tbsp|tsp|oz|lbs?)\b',measure_text)
            if measure and not unit:unit=measure[1]
            if q is not None and unit in MASS:
                grams=float(q)*MASS[unit];method='source_mass'
            elif q is not None and unit in VOLUME:
                portion=portion_weight(profile.get('portions'),unit)
                grams=float(q)*(portion or VOLUME[unit]*density(name));method='usda_portion' if portion else 'estimated_density'
                if not portion:notes.append(f'Assumed density {density(name):g} g/ml.')
                # Add a measured extra amount when no total metric weight was supplied.
                for extra,extra_unit in re.findall(r'\bplus\s+('+NUMBER+r')\s*(tablespoons?|teaspoons?|cups?|tbsp|tsp)\b',raw):
                    grams+=number(extra)*VOLUME[extra_unit]*density(name)
                    notes.append('Included measured extra amount.')
            elif re.search(r'\bpinch\b',raw):grams=(q or 1)*.3;method='pinch_estimate'
            elif re.search(r'\bdash\b',raw):grams=(q or 1)*.6;method='dash_estimate'
            elif q is not None:
                count_match=re.match(r'^\s*'+NUMBER+r'\s+(?:(?:large|small|medium|whole)\s+)*(cloves?|bunch|bunches|heads?|slices?|sticks?|cans?|jars?|sprigs?)\b',measure_text)
                count_unit=(count_match[1].rstrip('s') if count_match else None)
                if not count_unit and re.search(r'\bsprigs?\b',raw):count_unit='sprig'
                weight=portion_weight(profile.get('portions'),count_unit) if count_unit else None
                if not weight:
                    if count_unit=='stick' and 'butter' in name:weight=113.4
                    elif count_unit in ('can','jar'):weight=425
                    elif count_unit=='bunch':weight=30 if re.search('parsley|cilantro|herb|dill|mint',name) else 170
                    elif count_unit=='head':weight=40 if 'garlic' in name else 500
                    elif count_unit=='sprig':weight=1
                    elif count_unit=='slice':weight=20 if 'cheese' in name else 30
                    else:weight=next((v for p,v in COUNTS if re.search(p,name)),100)
                    method='estimated_count_weight'
                else:method='usda_count_portion'
                grams=float(q)*weight
                notes.append(f'{float(q):g} units at {weight:g} edible grams each.')
            else:
                for pattern,weight in [(r'salt',servings*.5),(r'pepper|spice|cumin|cinnamon|turmeric',2),(r'oil|butter',14),(r'garlic',6),(r'herb|parsley|cilantro|mint|basil',10),(r'beef|chicken|pork|fish|salmon|meat',450),(r'cheese',50),(r'stock|broth|water',240),(r'flour',120),(r'rice|pasta|grain',180),(r'milk|cream|yogurt',120)]:
                    if re.search(pattern,name):grams=weight;break
                else:grams=100
                method='missing_quantity_default';notes.append(f'Unspecified quantity assumed {grams:g} g for the recipe.')
    # FoodData Central profiles describe edible food, not shells or bones.
    if method in ('source_mass','source_metric_weight','package_weight'):
        fraction=.75 if re.search(r'bone[- ]in',raw) else (.65 if re.search(r'whole (?:chicken|turkey)',raw) else (.2 if 'clams' in raw and 'shell' in raw else 1))
        if fraction!=1:grams*=fraction;notes.append(f'Assumed edible fraction {fraction:.0%}.')
    if 'oil' in name and (re.search(r'deep.fry',instructions,re.I) or re.search(r'for (?:deep.)?frying',raw)) and grams>30:
        grams*=.1;notes.append('Assumed 10% of frying oil retained in the food.');method+=':oil_retention'
    if not math.isfinite(grams) or grams<0:raise ValueError(f'Invalid ingredient weight: {raw}')
    return dict(grams=round(grams,3),estimated=method not in ('source_mass','source_metric_weight'),method=method,notes=notes)

def estimate_servings(recipe,total_grams):
    declared_yield=text(recipe.get('yieldText'))
    batch_yield=bool(re.search(r'\b(cups?|pints?|quarts?|loaf|loaves|cakes?|pies?)\b',declared_yield)) and not re.search('serving|people|person|portion',declared_yield)
    if recipe.get('servings') and recipe['servings']>0 and not batch_yield:return int(recipe['servings']),'source_servings'
    yield_text=re.sub(r'^(?:about |makes? |yields? )','',text(recipe.get('yieldText')));name=text(recipe.get('name'))
    declared=re.search('('+NUMBER+r'(?:\s*(?:to|[-–])\s*'+NUMBER+r')?)\s+(?:servings?|people|persons?|portions?)',yield_text)
    if declared:return max(1,round(first_quantity(declared[1]))),'source_yield_estimate'
    n=first_quantity(yield_text)
    if n and re.search('cookies?|muffins?|pancakes?|waffles?|biscuits?|rolls?|burgers?|tacos?|quesadillas?|sandwiches|scones|doughnuts',yield_text):
        return max(1,round(n*(12 if 'dozen' in yield_text else 1))),'source_yield_estimate'
    portion=60 if re.search(r'\b(granola|bars?)\b',name) else 50 if re.search('cookie|sandies|scone|muffin|biscuit',name) else 15 if re.search('sauce|vinaigrette|dressing|condiment|seasoning|syrup',name) else 70 if re.search('bread|loaf|roll',name) else 100 if re.search('cake|pie|cookie|dessert|brownie',name) else 350
    return max(1,round(total_grams/portion)),f'estimated_{portion}g_portions'

def calculate(recipe,ingredients):
    initial=recipe.get('servings') or first_quantity(text(recipe.get('yieldText'))) or 4
    steps=' '.join(s.get('text','') for s in recipe.get('instructions',[]) if isinstance(s,dict))
    details=[];values={};missing=set()
    for identity,item,profile in ingredients:
        weight=estimate_weight(item,profile,initial,steps)
        nutrients=profile.get('nutrients') or {}
        for key in set(nutrients)|{'1008','1003','1004','1005'}:
            n=nutrients.get(key)
            if key=='1008' and n is None and nutrients.get('1062'):
                n=dict(nutrients['1062'],amount=nutrients['1062']['amount']/4.184,unit='kcal')
            if weight['grams']>0:
                if n is None:missing.add(key)
                else:
                    prev=values.setdefault(key,dict(name=n['name'],unit=n['unit'],amount=0))
                    if prev['unit'].lower()!=n['unit'].lower():missing.add(key)
                    prev['amount']+=float(n['amount'])*weight['grams']/100
        details.append(dict(recipeIngredientId=identity,name=item['name'],**weight,profileEstimated=profile.get('is_estimate',False)))
    # A nutrient is complete only if every included ingredient reports it.
    for key in values:
        if any(d['grams']>0 and key not in p.get('nutrients',{}) and not (key=='1008' and '1062' in p.get('nutrients',{})) for d,(_,_,p) in zip(details,ingredients)):missing.add(key)
    servings,serving_method=estimate_servings(recipe,sum(d['grams'] for d in details))
    totals={k:dict(v,amount=None if k in missing else round(v['amount'],3)) for k,v in values.items()}
    per_serving={k:dict(v,amount=None if v['amount'] is None else round(v['amount']/servings,3)) for k,v in totals.items()}
    macro_ids={'calories':'1008','protein':'1003','fat':'1004','carbs':'1005'}
    def macros(source):return {k:None if source.get(i,{}).get('amount') is None else round(source[i]['amount']) for k,i in macro_ids.items()}
    return dict(version=VERSION,estimated=True,servings=servings,servingsMethod=serving_method,total=macros(totals),perServing=macros(per_serving),nutrientsTotal=totals,nutrientsPerServing=per_serving,ingredients=details,notes=['Estimated from USDA profiles and ingredient weights. Optional ingredients are omitted; unspecified extras are not included.','No general cooking moisture or nutrient-retention adjustment is applied.'])
