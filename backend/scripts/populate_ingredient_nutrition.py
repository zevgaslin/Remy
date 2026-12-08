#!/usr/bin/env python3
"""Import the live recipe ingredient catalog and USDA nutrition from SR Legacy, FNDDS and cached branded profiles.

Requires psycopg[binary]. Use --apply to write; default builds a review report.
USDA archive: https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_json_2018-04.zip
Nutrition amounts are per 100 g; missing nutrients remain absent (never zero).
"""
import argparse, collections, difflib, json, os, re, unicodedata, zipfile
from pathlib import Path
from nutrition_matching import clean_name, spelling_variants, FoodMatcher, reviewed_blend

def normalize(name):
    # Only spelling/format changes: do not collapse raw/cooked or food varieties.
    return re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', name).lower().replace('’', "'")).strip()

def food_keys(description):
    parts=description.lower().split(', ')
    keys={normalize(description)}
    if len(parts)==2 and parts[1] in ('raw','dried','ground'):
        keys.add(normalize(parts[1]+' '+parts[0]))
        if parts[1]=='raw':keys.add(normalize(parts[0]))
    return keys

def connection():
    import psycopg
    config=Path(__file__).resolve().parents[1]/'src/main/resources/application.yml'
    text=config.read_text()
    def value(key):
        return os.environ.get(key) or re.search(r'\$\{'+key+r':([^}]+)',text)[1]
    return psycopg.connect(value('SUPABASE_DATABASE_URL').removeprefix('jdbc:'),
        user=value('SUPABASE_DATABASE_USERNAME'),password=value('SUPABASE_DATABASE_PASSWORD'),connect_timeout=15)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--usda-zip',required=True,type=Path)
    p.add_argument('--fndds-zip',type=Path,required=True)
    p.add_argument('--report',required=True,type=Path)
    p.add_argument('--apply',action='store_true');a=p.parse_args()
    with zipfile.ZipFile(a.usda_zip) as z:
        foods=json.loads(z.read(next(n for n in z.namelist() if n.endswith('.json'))))['SRLegacyFoods']
    for f in foods:f['_source_dataset']='USDA SR Legacy April 2018'
    if a.fndds_zip:
        with zipfile.ZipFile(a.fndds_zip) as z:
            extra=json.loads(z.read(next(n for n in z.namelist() if n.endswith('.json'))))['SurveyFoods']
        for f in extra:f['_source_dataset']='USDA FNDDS 2021-2023 October 2024'
        foods.extend(f for f in extra if f['foodNutrients'])
    supplemental=Path(__file__).with_name('usda_supplemental_foods.json')
    if supplemental.exists():foods.extend(json.loads(supplemental.read_text()))
    aliases=json.loads(Path(__file__).with_name('ingredient_usda_aliases.json').read_text())
    by_id={f['fdcId']:f for f in foods}
    index=collections.defaultdict(list)
    tokens=collections.defaultdict(set)
    for food in foods:
        for key in {v for k in food_keys(food['description']) for v in spelling_variants(k)}:
            index[key].append(food)
            for token in set(re.findall(r'[a-z]+',key)):tokens[token].add(key)
    estimates=json.loads(Path(__file__).with_name('ingredient_usda_estimates.json').read_text())
    matcher=FoodMatcher(foods,index,aliases,estimates)
    reviewed=json.loads(Path(__file__).with_name('ingredient_usda_reviewed_proxies.json').read_text())
    for entry in reviewed.values():
        ids=[c['fdc_id'] for c in entry.get('components',[])] or ([] if entry.get('non_food') else [entry['fdc_id']])
        if any(identity not in by_id for identity in ids):raise ValueError('Unknown reviewed USDA ID')
    with connection() as c, c.cursor() as q:
        q.execute('SELECT id,ingredient_name FROM public.nyt_recipe_ingredients ORDER BY id')
        groups=collections.defaultdict(list)
        for identity,name in q.fetchall():
            if name and name.strip():groups[normalize(name)].append((identity,name))
        print('Read',len(groups),'unique ingredients',flush=True)
        report=[]
        inserts=[]
        links=[]
        if a.apply:q.execute((Path(__file__).resolve().parents[2]/'DataBase/migrations/20261207_ingredient_nutrition.sql').read_text())
        for key,rows in sorted(groups.items()):
            exact=index.get(key,[])
            result=matcher.match(key)
            non_food=False
            if key in reviewed:
                chosen=reviewed[key]
                non_food=chosen.get('non_food',False)
                selected=reviewed_blend(by_id,chosen['components']) if 'components' in chosen else (None if non_food else by_id[chosen['fdc_id']])
                result=(selected,'non_food_heading' if non_food else 'reviewed_database_proxy_estimate',chosen['notes'])
            food,method,notes=result if result else (None,None,None)
            if food or non_food:
                candidates=[food] if food else []
            else:
                shortlist=set().union(*(tokens[t] for t in re.findall(r'[a-z]+',key) if t in tokens))
                query_tokens=set(re.findall(r'[a-z]+',key))
                ranked=sorted(shortlist,key=lambda k:(-len(query_tokens & set(re.findall(r'[a-z]+',k)))/max(len(query_tokens | set(re.findall(r'[a-z]+',k))),1),k))[:15]
                candidates=exact or [index[k][0] for k in difflib.get_close_matches(key,ranked,n=3,cutoff=.55)]
            status='matched' if food else ('needs_review' if candidates else 'unmatched')
            if not food and not non_food:
                notes='Ingredient name is missing or only a fragment.' if len(clean_name(key))<3 or not re.search('[a-z]',clean_name(key)) else 'No reviewed nutrition match; original source or a specific food substitute is needed.'
            choices=[{'fdc_id':f['fdcId'],'description':f['description']} for f in candidates[:3]]
            report.append(dict(name=rows[0][1],normalized_name=key,occurrences=len(rows),status='ignored_heading' if non_food else status,candidates=choices,canonical_name=clean_name(key),match_method=method,match_notes=notes))
            if not a.apply:continue
            nutrients=None
            if food:
                nutrients={str(n['nutrient']['id']):dict(name=n['nutrient']['name'],unit=n['nutrient']['unitName'],amount=n['amount']) for n in food['foodNutrients'] if 'amount' in n}
            insert_sql='''INSERT INTO public.ingredient_nutrition
              (normalized_name,name,match_status,usda_fdc_id,usda_description,source_url,source_dataset,nutrients,portions,candidates,match_method,canonical_name,match_notes,is_estimate,source_foods,is_non_food)
              VALUES (%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s::jsonb,%s::jsonb,%s,%s,%s,%s,%s::jsonb,%s)
              ON CONFLICT(normalized_name) DO UPDATE SET
                match_status=EXCLUDED.match_status,usda_fdc_id=EXCLUDED.usda_fdc_id,
                usda_description=EXCLUDED.usda_description,source_url=EXCLUDED.source_url,
                source_dataset=EXCLUDED.source_dataset,nutrients=EXCLUDED.nutrients,
                portions=EXCLUDED.portions,match_method=EXCLUDED.match_method,canonical_name=EXCLUDED.canonical_name,match_notes=EXCLUDED.match_notes,is_estimate=EXCLUDED.is_estimate,source_foods=EXCLUDED.source_foods,is_non_food=EXCLUDED.is_non_food,updated_at=now()
              WHERE (EXCLUDED.match_status='matched' OR EXCLUDED.is_non_food) AND
                (ingredient_nutrition.match_status <> 'matched' OR ingredient_nutrition.match_method IN
                ('unique_exact_name','explicit_alias_generic_estimate','cleaned_exact_name','documented_surrogate_estimate','alternative_default_estimate','preparation_alias_estimate','assumed_blend_estimate','described_food_proxy_estimate','database_food_proxy_estimate','reviewed_database_proxy_estimate'))
              '''
            inserts.append(
              (key,rows[0][1],status,food['fdcId'] if food else None,food['description'] if food else None,
               'https://fdc.nal.usda.gov/food-details/'+str(food['fdcId'])+'/nutrients' if food else None,
               food['_source_dataset'] if food else None,json.dumps(nutrients) if nutrients is not None else None,
               json.dumps(food.get('foodPortions',[])) if food else None,json.dumps(choices),method,clean_name(key),notes,bool(food and method != 'cleaned_exact_name'),json.dumps(food.get('_source_foods',[dict(fdc_id=food['fdcId'],description=food['description'],mass_fraction=1)])) if food else None,non_food))
            links.extend((r[0],key) for r in rows)
        if a.apply:
            q.executemany(insert_sql,inserts)
            q.executemany("""INSERT INTO public.nyt_ingredient_nutrition_links
              SELECT %s,id FROM public.ingredient_nutrition WHERE normalized_name=%s
              ON CONFLICT(recipe_ingredient_id) DO UPDATE SET ingredient_nutrition_id=EXCLUDED.ingredient_nutrition_id""",links)
        summary=dict(matched_recipe_ingredient_rows=sum(r['occurrences'] for r in report if r['status']=='matched'),estimated_descriptions=sum(r['status']=='matched' and r['match_method']!='cleaned_exact_name' for r in report),unique_ingredients=len(report),recipe_ingredient_rows=sum(len(r) for r in groups.values()),statuses=dict(collections.Counter(r['status'] for r in report)),applied=a.apply)
        a.report.write_text(json.dumps(dict(summary=summary,ingredients=report),indent=2)+'\n')
        print(json.dumps(summary))
if __name__=='__main__':main()
