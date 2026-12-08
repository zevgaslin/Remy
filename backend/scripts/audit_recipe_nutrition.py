#!/usr/bin/env python3
"""Read-only live recipe nutrition coverage audit; writes a local JSON report."""
import sys,json,argparse
from pathlib import Path
from populate_ingredient_nutrition import connection
parser=argparse.ArgumentParser();parser.add_argument('--report',type=Path,required=True);args=parser.parse_args()
with connection() as c,c.cursor() as q:
 q.execute('''SELECT r.id,r.name,count(i.id) FILTER(WHERE NOT coalesce(n.is_non_food,false)),count(i.id) FILTER(WHERE n.match_status='matched'),
 count(i.id) FILTER(WHERE NOT i.optional AND NOT coalesce(n.is_non_food,false)),count(i.id) FILTER(WHERE NOT i.optional AND n.match_status='matched'),
 count(i.id) FILTER(WHERE i.quantity IS NULL AND NOT coalesce(n.is_non_food,false)),
 coalesce(jsonb_agg(i.ingredient_name) FILTER(WHERE i.id IS NOT NULL AND NOT coalesce(n.is_non_food,false) AND n.match_status IS DISTINCT FROM 'matched'),'[]')
 FROM nyt_recipies r LEFT JOIN nyt_recipe_ingredients i ON i.recipe_id=r.id
 LEFT JOIN nyt_ingredient_nutrition_links l ON l.recipe_ingredient_id=i.id
 LEFT JOIN ingredient_nutrition n ON n.id=l.ingredient_nutrition_id GROUP BY r.id,r.name ORDER BY r.id''')
 rows=[dict(zip(['recipe_id','name','ingredients','matched','required','required_matched','missing_quantities','unmatched_names'],r)) for r in q.fetchall()]
 summary=dict(recipes=len(rows),all_ingredients_matched=sum(r['ingredients']>0 and r['ingredients']==r['matched'] for r in rows),all_required_matched=sum(r['required']>0 and r['required']==r['required_matched'] for r in rows),recipes_without_ingredients=sum(r['ingredients']==0 for r in rows),ingredient_rows=sum(r['ingredients'] for r in rows),matched_rows=sum(r['matched'] for r in rows))
 args.report.write_text(json.dumps(dict(summary=summary,recipes=rows),indent=2)+'\n')
 print(json.dumps(summary))
 q.execute("SELECT count(*) FROM ingredient_nutrition WHERE match_status='matched' AND (nutrients IS NULL OR usda_fdc_id IS NULL)");print('invalid_matched_profiles',q.fetchone()[0])
 q.execute("SELECT count(*) FROM ingredient_nutrition WHERE is_estimate AND match_status='matched' AND match_notes IS NULL");print('estimates_without_notes',q.fetchone()[0])
 q.execute("SELECT count(*) FROM ingredient_nutrition n, LATERAL jsonb_each(n.nutrients) v WHERE (v.value->>'amount')::numeric<0");print('negative_nutrient_amounts',q.fetchone()[0])
 print('Most frequent outstanding names:')
 q.execute("SELECT n.name,count(*) FROM ingredient_nutrition n JOIN nyt_ingredient_nutrition_links l ON l.ingredient_nutrition_id=n.id WHERE n.match_status<>'matched' AND NOT n.is_non_food GROUP BY n.name ORDER BY count(*) DESC LIMIT 40")
 print(q.fetchall())
