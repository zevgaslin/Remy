#!/usr/bin/env python3
"""Calculate recipe estimates; --apply updates existing per-serving API fields.
Source ingredient quantities are preserved. A backup is required before writes.
"""
import argparse,json
from pathlib import Path
from populate_ingredient_nutrition import connection,normalize
from recipe_nutrition_calculation import calculate

def main():
 p=argparse.ArgumentParser();p.add_argument('--report',required=True,type=Path);p.add_argument('--backup',type=Path);p.add_argument('--apply',action='store_true');a=p.parse_args()
 if a.apply and (not a.backup or a.backup.exists()):raise ValueError('Provide a new --backup path before applying')
 with connection() as c,c.cursor() as q:
  q.execute('SELECT id,name,servings,document,calories,protein,carbs,fat FROM nyt_recipies ORDER BY id')
  recipes=q.fetchall()
  q.execute('''SELECT i.id,i.recipe_id,i.ingredient_name,i.quantity,i.unit,i.optional,
    n.nutrients,n.portions,n.is_estimate,n.is_non_food FROM nyt_recipe_ingredients i
    LEFT JOIN nyt_ingredient_nutrition_links l ON l.recipe_ingredient_id=i.id
    LEFT JOIN ingredient_nutrition n ON n.id=l.ingredient_nutrition_id ORDER BY i.id''')
  grouped={}
  for identity,rid,name,quantity,unit,optional,nutrients,portions,estimated,nonfood in q.fetchall():
   if nonfood:continue
   if nutrients is None:raise ValueError(f'Missing nutrition profile for recipe {rid}, ingredient {name}')
   grouped.setdefault(rid,[]).append((identity,dict(name=name,quantity=quantity,unit=unit,optional=optional),dict(nutrients=nutrients,portions=portions,is_estimate=estimated)))
  calculations=[];backup=[];updates=[]
  for rid,name,servings,document,*old_macros in recipes:
   doc=document or dict(name=name,servings=servings,ingredients=[],instructions=[])
   items=[]
   # Preserve repeated entries in the source document, even if SQL matching deduplicates names.
   for identity,item,profile in grouped.get(rid,[]):
    matches=[x for x in doc.get('ingredients',[]) if normalize(x.get('name',''))==normalize(item['name'])]
    for source in matches or [item]:items.append((identity,dict(item,**source),profile))
   if not items:raise ValueError(f'Recipe {rid} has no matched edible ingredients')
   previous=doc.get('nutritionCalculation') or {}
   original_servings=previous.get('originalServings') if previous and doc.get('servings')==previous.get('servings') else (doc.get('servings') or servings)
   result=calculate(dict(doc,name=name,servings=original_servings),items)
   backup.append(dict(recipe_id=rid,servings=servings,document=document,macros=old_macros))
   if any(v is None for v in result['perServing'].values()):raise ValueError(f'Incomplete macro profiles for {rid}: {result["perServing"]}')
   doc=dict(doc,nutrition=dict(basis='per-serving',estimated=True,**result['perServing']),nutritionCalculation=result)
   # Keep the original serving declaration in metadata, alongside the estimated count.
   result['originalServings']=original_servings
   doc['servings']=result['servings']
   calculations.append(dict(recipe_id=rid,name=name,**result))
   updates.append((result['servings'],result['perServing']['calories'],result['perServing']['protein'],result['perServing']['carbs'],result['perServing']['fat'],json.dumps(doc),rid))
  summary=dict(recipes=len(calculations),ingredient_estimates=sum(len(r['ingredients']) for r in calculations),missing_quantity_defaults=sum(d['method']=='missing_quantity_default' for r in calculations for d in r['ingredients']),estimated_servings=sum(r['servingsMethod']!='source_servings' for r in calculations),applied=a.apply)
  a.report.write_text(json.dumps(dict(summary=summary,recipes=calculations),indent=2)+'\n')
  if a.apply:
   a.backup.write_text(json.dumps(backup,indent=2,default=str)+'\n')
   q.execute((Path(__file__).resolve().parents[2]/'DataBase/migrations/20261207_recipe_nutrition_estimates.sql').read_text())
   q.executemany('''INSERT INTO recipe_nutrition_estimates(recipe_id,calculation) VALUES (%s,%s::jsonb)
     ON CONFLICT(recipe_id) DO UPDATE SET calculation=EXCLUDED.calculation,updated_at=now()''',[(r['recipe_id'],json.dumps(r)) for r in calculations])
   q.executemany('UPDATE nyt_recipies SET servings=%s,calories=%s,protein=%s,carbs=%s,fat=%s,document=%s::jsonb WHERE id=%s',updates)
  print(json.dumps(summary))
if __name__=='__main__':main()
