"""Conservative recipe-name cleanup. Never discard cooking or food-form qualifiers."""
import re, unicodedata

def clean_name(value):
    s=unicodedata.normalize('NFKC',value).lower().replace('⁄','/').replace('’',"'").replace('and/or','or')
    s=re.sub(r'\(([^)]*\b(?:cooked|raw|dried|frozen|canned)\b[^)]*)\)',r' \1 ',s)
    s=re.sub(r'\([^)]*\)', ' ', s)
    s=re.sub(r'\s+', ' ', s).strip()
    s=re.sub(r'^(?:plus|or)\s+','',s)
    s=re.sub(r'^(?:\d+(?:[/ .]\d+)*\s+)?to\s+\d+(?:[/ .]\d+)*\s+','',s)
    # NYT imports sometimes retain a unit/metric equivalent in the name.
    s=re.sub(r'^(?:(?:\d+(?:[./]\d+)?\s*)|(?:cups?|tablespoons?|teaspoons?|pounds?|ounces?|grams?|kilograms?|milliliters?|liters?|tbsp|tsp|oz|lb)\b|[/–—-])+', '', s).strip()
    s=re.sub(r'^(?:plus|or)\s+','',s)
    for _ in range(3):
        s=re.sub(r'^(?:\d+(?:[./]\d+)?|cups?|tablespoons?|teaspoons?|pounds?|ounces?|grams?|kilograms?|milliliters?|liters?|tbsp|tsp|oz|lb|plus|to)(?:\s+|/)', '',s).strip()
    s=re.sub(r'^(?:a |an |one |two |three |four |half a |pinch of |pinches of |dash of )','',s)
    s=re.sub(r'^(?:cans?|jars?|packages?|bunches?|bunch|sprigs?|stalks?|heads?|handfuls?)\s+(?:of\s+)?','',s)
    s=re.sub(r'\b(boneless|bone-in|skinless|skin-on),',r'\1 ',s)
    # Preserve introductory preparation clauses rather than losing the food.
    for _ in range(3):
        s=re.sub(r'^(?:(?:finely|roughly|coarsely|large|medium|small|extra-large|fresh|peeled|cored|deveined|pitted|sliced|chopped|grated|drained|crushed|canned|packed|ripe|thick|red|green|yellow|cold|short|long|whole|solid|center-cut|cooked|roasted|unsweetened)\s*)+,\s*',lambda m:m[0].replace(',',' '),s)
    # A food-form qualifier after the name still changes its nutrient profile.
    s=re.sub(r'^([^,]+),\s*(unsalted|salted|canned|frozen|dried|cooked|raw|whole-wheat|whole|heavy|toasted)(?=,|$)',r'\2 \1',s)
    # Instructions after commas do not identify the food. Alternatives still need review.
    s=re.split(r'\b(?:cut into|cut in|torn into|from \d|about \d|such as|like )\b|,|;|\bplus\b|\bfor (?:serving|garnish|dusting|drizzling|greasing)\b|\bto taste\b',s)[0]
    s=re.sub(r'\b(?:finely|roughly|coarsely|thinly|thickly|freshly|lightly|loosely|tightly|firmly|packed|chopped|minced|sliced|diced|grated|shredded|crumbled|peeled|smashed|trimmed|halved|quartered|softened|melted|beaten|sifted|divided|rinsed|drained|stemmed|seeded|pitted|large|medium|small|extra-large|jumbo|fresh|pure|optional|torn|ripe|very)\b',' ',s)
    s=re.sub(r'\b(?:at room temperature|more as needed|more to taste|as needed)\b','',s)
    s=re.sub(r'^(?:cloves? of) garlic$', 'garlic', s)
    s=re.sub(r'^(?:cloves?) garlic$', 'garlic', s)
    s=s.strip()
    s=re.sub(r'^(?:heads?|bunch(?:es)?|bags?|cups?|sprigs?|stalks?|sticks?|pinch|ribs?)\s+(?:of\s+)?','',s)
    s=re.sub(r'\s+', ' ',s).strip(' .,-')
    s=re.sub(r'^juice of \d+(?:/\d+)? (lemons?|limes?)$',r'\1 juice',s)
    s=re.sub(r'^zest of \d+ (lemons?|limes?)$',r'\1 zest',s)
    s=re.sub(r'^(lemons|limes) (juice|zest)$',lambda m:m[1][:-1]+' '+m[2],s)
    s=re.sub(r'^zest of (?:\d+(?:/\d+)? )?(lemons?|limes?|oranges?)$',lambda m:m[1].removesuffix('s')+' zest',s)
    # Remove conjunction left behind by two preparation instructions, not foods.
    s=re.sub(r'\s+and$','',s)
    if re.search(r'\bcan(?:s|ned)?\b',value.lower()) and re.search(r'\b(chickpeas|black beans|white beans|cannellini beans)\b',s):
        s=s if s.startswith('canned ') else 'canned '+s
    return s

def spelling_variants(name):
    yield name
    if name.endswith('ies'):yield name[:-3]+'y'
    elif name.endswith('oes'):yield name[:-2]
    elif name.endswith('s') and not name.endswith(('ss','us')):yield name[:-1]

# Only these residual words may be ignored when finding a food inside a description.
# Cooking state, preservation, fat level and food nouns are deliberately absent.
PREPARATION_WORDS = set('and or with without of a an the into in to at for from about preferably approximately roughly finely coarsely thinly thickly cut pieces piece strips cubes chunks rounds slices wedges leaves leaf sprigs sprig stems stem tops bottom bottoms ends removed discarded deseeded deveined trimmed scrubbed washed squeezed torn divided packed room temperature cold hot warm ice thawed defrosted drained rinsed chopped minced grated grated finely sliced peeled pitted softened melted beaten crushed fresh large medium small sized inch inches cm ounce ounces grams tablespoons tablespoon teaspoons teaspoon cups cup plus more serving garnish garnishing needed taste seasoning as desired optional reserve reserved seeds ribs skin peel lengthwise crosswise diagonal both slightly very ripe good quality organic store bought homemade baby crown crowns tender tenderloin toasting sprinkle sprinkling dusting'.split())

class FoodMatcher:
    def __init__(self, foods, index, aliases, estimates):
        self.foods={f['fdcId']:f for f in foods}
        self.index=index
        # Add unambiguous short USDA food names as usable anchors.
        aliases=dict(aliases)
        for key,options in index.items():
            legacy={f['fdcId']:f for f in options if f['fdcId']<1000000}
            if len(legacy)==1 and ',' not in key and len(key.split())<=3 and not any(t in key.split() for t in ('raw','cooked','dried')):
                aliases.setdefault(key,next(iter(legacy)))
        self.aliases=aliases
        self.aliases.setdefault('pepper',170931)
        self.estimates=estimates
        invalid=(set(aliases.values())|set(estimates.values()))-self.foods.keys()
        if invalid:raise ValueError(f'Unknown USDA IDs: {invalid}')
        self.keys=sorted(set(aliases)|set(estimates),key=lambda k:(-len(k),k))
        self.food_nouns={re.sub(r'[^a-z ]','',f['description'].split(',')[0].lower()).strip() for f in foods}
        self.food_nouns|={'coconut','chocolate','sugar','cream','milk','flour','starch','butter','oil','salt','cheese','rice','garlic','onion','nuts','lemon','lime','orange','beans','chicken','beef','pork','fish','turkey'}
        self.patterns=[(key,re.compile(r'(?<!\w)'+re.escape(key)+r'(?!\w)')) for key in self.keys]

    def match(self, value, depth=0):
        name=clean_name(value)
        if depth==0 and re.search(r'(?:zest.*juice|juice.*zest)',value.lower()):
            citrus=re.search(r'\b(lemon|lime|orange)s?\b',value.lower())
            if citrus:
                result=self.match(citrus[1]+' juice and '+citrus[1]+' zest',1)
                if result:return result[0],result[1],'Zest and juice proxy for '+value+'. '+result[2]
        if not name or not re.search('[a-z]',name):return None
        if name in self.aliases:
            return self.foods[self.aliases[name]], 'explicit_alias_generic_estimate', f'Generic USDA food for {name}; brand and variety may differ.'
        if name in self.estimates:
            f=self.foods[self.estimates[name]]
            return f,'documented_surrogate_estimate',f'{name} estimated using {f["description"]}.'
        exact={f['fdcId']:f for v in spelling_variants(name) for f in self.index.get(v,[])}
        legacy={i:f for i,f in exact.items() if i<1000000}
        if legacy:exact=legacy
        if len(exact)==1:
            return next(iter(exact.values())),'cleaned_exact_name',f'Food name after removing quantity and preparation text: {name}.'
        if depth<2:
            if ' and ' in name:
                parts=name.split(' and ')
                components=[self.match(part,depth+1) for part in parts]
                if all(components):
                    weights=[1/len(parts)]*len(parts)
                    if len(parts)==2 and parts[0].endswith('juice') and parts[1].endswith('zest'):weights=[.95,.05]
                    if len(parts)==2 and 'salt' in parts[0] and 'pepper' in parts[1]:weights=[.9,.1]
                    records=[{n['nutrient']['id']:n for n in r[0]['foodNutrients'] if 'amount' in n} for r in components]
                    shared=set.intersection(*(set(r) for r in records))
                    nutrients=[]
                    for identity in shared:
                        if len({r[identity]['nutrient']['unitName'].lower() for r in records})!=1:continue
                        nutrients.append(dict(nutrient=records[0][identity]['nutrient'],amount=sum(w*r[identity]['amount'] for w,r in zip(weights,records))))
                    food=dict(components[0][0])
                    food.update(description='Estimated blend: '+name,foodNutrients=nutrients,foodPortions=[],
                        _source_foods=[dict(fdc_id=r[0]['fdcId'],description=r[0]['description'],mass_fraction=w) for r,w in zip(components,weights)])
                    ratios=', '.join(f'{w:.0%} {part}' for w,part in zip(weights,parts))
                    return food,'assumed_blend_estimate','Assumed mass fractions: '+ratios+'. Missing nutrients in any component remain unknown.'
            # A stated alternative uses the first recognizable option, explicitly labeled.
            if ' or ' in name:
                for option in name.split(' or '):
                    result=self.match(option,depth+1)
                    if result:
                        return result[0],'alternative_default_estimate',f'Alternative default: {option}. Original: {value}. '+result[2]
            for key,pattern in self.patterns:
                match=pattern.search(name)
                if not match:continue
                remaining=(name[:match.start()]+' '+name[match.end():]).strip()
                tokens=set(re.findall(r'[a-z]+',remaining))
                if tokens <= PREPARATION_WORDS:
                    f=self.foods[(self.aliases|self.estimates)[key]]
                    return f,'preparation_alias_estimate',f'Ingredient {key}; ignored preparation text: {remaining}. USDA: {f["description"]}.'
        # User-authorized broad estimates: use a named food as a proxy only when
        # the remainder contains no second known food or incompatible preparation state.
        if depth==0:
            blocked={'substitute','substitutes','replacement','imitation','extract','light','lite','low','cooked','dried','dehydrated','fried','roasted','toasted','powder','powdered','canned','concentrate','juice','zest','flour','starch','fat','nonfat','lowfat','skim','reduced','free','sugarless','sweetened','unsweetened'}
            for key,pattern in self.patterns:
                found=pattern.search(name)
                if not found:continue
                remaining=(name[:found.start()]+' '+name[found.end():]).strip()
                words=set(re.findall(r'[a-z]+',remaining))
                if words & blocked:continue
                if any(p.search(remaining) for _,p in self.patterns):continue
                # Exclude another named food detected in USDA descriptions.
                if words & self.food_nouns:continue
                f=self.foods[(self.aliases|self.estimates)[key]]
                return f,'described_food_proxy_estimate',f'Approximation using {f["description"]}; unmatched description modifiers: {remaining}. Review recommended.'
        return None

class DatabaseProxyMatcher:
    """Retrieve a labeled USDA proxy sharing the food identity and stated food form.

    This is an estimate, never an exact match. Generic modifiers cannot establish
    an identity alone. Descriptions with conflicting preservation/cooking forms
    are excluded; a missing record stays unresolved.
    """
    STOP=set('food foods product products made from with and or in of the a an to for as by on no not ns nfs type types added includes including mixture mixed all only total part parts ready serve serving prepared recipe commercial commercially available plain regular generic variety varieties assorted original imported brand source dry dried raw cooked frozen canned fresh whole black white red yellow green low high reduced full fat lean meat skin boneless bone fillet fillets solid solids liquids liquid drained without salt salted unsalted sweet sweetened unsweetened enriched unenriched unprepared uncooked based style flavored flavour flavor'.split())|PREPARATION_WORDS
    SYNONYMS={'zest':'peel','chiles':'chili','chile':'chili','chilies':'chili','feves':'chocolate','filets':'fillet','filet':'fillet','potstickers':'dumpling','potsticker':'dumpling','chips':'chip','krispies':'crisped','noodles':'noodle','dried':'dry','dehydrated':'dry','roasted':'roast','toasted':'roast','cooked':'cook','steamed':'cook','boiled':'cook','fried':'fry','beans':'bean','leaves':'leaf','tortillas':'tortilla','tomatoes':'tomato','potatoes':'potato','pistachios':'pistachio'}
    def tokens(self,value):
        words=re.findall(r'[a-z]+',unicodedata.normalize('NFKD',value.lower()).encode('ascii','ignore').decode())
        return {self.SYNONYMS.get(w,w[:-1] if w.endswith('s') and len(w)>4 and not w.endswith(('ss','us')) else w) for w in words}
    def __init__(self,foods):
        import math,collections
        self.records=[];frequency=collections.Counter()
        for food in foods:
            if not food['foodNutrients']:continue
            tokens=self.tokens(food['description'])
            self.records.append((food,tokens));frequency.update(tokens)
        self.idf={k:math.log(1+len(foods)/v) for k,v in frequency.items()}
        self.stop=self.tokens(' '.join(self.STOP))
    def match(self,value):
        name=clean_name(value)
        query=self.tokens(name)
        content=query-self.stop
        if not content or len(name)<3:return None
        state_groups=[({'dry'},{'dry'}),({'frozen'},{'frozen'}),({'canned'},{'canned'}),({'cook','roast','fry'},{'cook','roast','fry'}),({'unsweetened'},{'unsweetened','not sweetened'})]
        best=None
        for food,target in self.records:
            shared=content & target
            if not shared:continue
            if any(query & request and not target & forms for request,forms in state_groups):continue
            if 'raw' in query and target & {'cook','roast','fry'}:continue
            if not query & {'cook','roast','fry'} and target & {'cook','fry'}:continue
            if 'low' in query and 'sodium' in query and not ('low' in target or 'reduced' in target):continue
            recall=sum(self.idf.get(w,1) for w in shared)/sum(self.idf.get(w,1) for w in content)
            if recall<.72:continue
            # Prefer the food itself over a dish that happens to contain that food.
            precision=len(shared)/max(len(target-self.stop),1)
            score=recall*.7+precision*.3
            if best is None or score>best[0]:best=(score,food,shared)
        if not best or best[0]<.7:return None
        f=best[1]
        return f,'database_food_proxy_estimate',f'Approximate USDA proxy for {name}: {f["description"]}. Shared identity terms: {", ".join(sorted(best[2]))}. Review recommended.'

def reviewed_blend(by_id, components):
    """Build a per-100g blend from explicit mass fractions, preserving unknowns."""
    if abs(sum(c['mass_fraction'] for c in components)-1)>1e-9:
        raise ValueError('Blend mass fractions must sum to one')
    records=[by_id[c['fdc_id']] for c in components]
    nutrients=[{n['nutrient']['id']:n for n in f['foodNutrients'] if 'amount' in n} for f in records]
    shared=set.intersection(*(set(n) for n in nutrients))
    output=[]
    for identity in sorted(shared):
        if len({n[identity]['nutrient']['unitName'].lower() for n in nutrients})!=1:continue
        output.append(dict(nutrient=nutrients[0][identity]['nutrient'],amount=sum(c['mass_fraction']*n[identity]['amount'] for c,n in zip(components,nutrients))))
    food=dict(records[0])
    food.update(description='Estimated blend: '+' + '.join(f['description'] for f in records),foodNutrients=output,foodPortions=[],
        _source_foods=[dict(c,description=f['description']) for c,f in zip(components,records)])
    return food
