#!/usr/bin/env python3
"""Recover two known single-ingredient recipes corrupted into character arrays.
Writes a full local backup before any mutation. Retains unspecified egg count.
"""
import argparse,json
from pathlib import Path
from populate_ingredient_nutrition import connection
REPAIRS={
 '1poundbacon':dict(name='bacon',originalText='1 pound bacon',quantity=1,unit='pound',optional=False),
 'Upto12eggs(seenote)':dict(name='eggs',originalText='Up to 12 eggs (see note)',quantity=None,unit=None,optional=False),
}
def main():
 p=argparse.ArgumentParser();p.add_argument('--backup',required=True,type=Path);p.add_argument('--apply',action='store_true');a=p.parse_args()
 with connection() as c,c.cursor() as q:
  q.execute('SELECT id,name,document FROM nyt_recipies WHERE document IS NOT NULL')
  changes=[]
  for identity,name,doc in q.fetchall():
   original=doc.get('source',{}).get('originalIngredients',[])
   if not original or not all(isinstance(x,str) and len(x)<=1 for x in original):continue
   joined=''.join(original)
   if joined not in REPAIRS:continue
   q.execute('SELECT id,ingredient_name,normalized_name,quantity,unit,optional FROM nyt_recipe_ingredients WHERE recipe_id=%s ORDER BY id',(identity,))
   rows=q.fetchall()
   if not rows or not all(len(r[1])<=1 for r in rows):raise ValueError(f'Unexpected ingredient rows for {identity}')
   changes.append(dict(recipe_id=identity,name=name,document=doc,ingredient_rows=rows,recovered=REPAIRS[joined]))
  if a.backup.exists():raise ValueError('Backup already exists; choose a new path')
  a.backup.write_text(json.dumps(changes,indent=2,default=str)+'\n')
  if a.apply:
   for change in changes:
    identity=change['recipe_id'];food=change['recovered'];doc=change['document']
    doc['ingredients']=[food]
    doc['source']['originalIngredients']=[food['originalText']]
    previous=doc['source'].get('adaptationNotes') or ''
    doc['source']['adaptationNotes']=(previous+' Recovered a single ingredient that the source importer split into characters. Egg count remains unspecified because the source says up to 12.').strip()
    first=change['ingredient_rows'][0][0]
    q.execute('UPDATE nyt_recipe_ingredients SET ingredient_name=%s,normalized_name=%s,quantity=%s,unit=%s WHERE id=%s',(food['name'],food['name'],food['quantity'],food['unit'],first))
    q.execute('DELETE FROM nyt_recipe_ingredients WHERE recipe_id=%s AND id<>%s',(identity,first))
    q.execute('UPDATE nyt_recipies SET document=%s::jsonb WHERE id=%s',(json.dumps(doc),identity))
  print(json.dumps(dict(repaired=len(changes) if a.apply else 0,recipes=[r['name'] for r in changes],backup=str(a.backup))))
if __name__=='__main__':main()
