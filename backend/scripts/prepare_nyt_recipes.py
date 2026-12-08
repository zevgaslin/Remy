#!/usr/bin/env python3
"""Convert a local NYT export to Remy's recipe document format (no network)."""
import argparse, datetime, json, re, unicodedata, uuid
from pathlib import Path
from fractions import Fraction

def ingredient(text):
    normalized=unicodedata.normalize('NFKC',re.sub(r'(?<=\d)(?=[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])',' ',text)).replace('⁄','/')
    match=re.match(r'^(\d+\s+\d+/\d+|\d+/\d+|\d+(?:\.\d+)?)\s+(.+)$',normalized)
    quantity=quantity_text=unit=None; name=text
    if match and not re.match(r'(?:to\b|or\b|and\b|\d|[-–])',match[2]):
        quantity=float(sum(Fraction(x) for x in match[1].split()));quantity_text=match[1];name=match[2]
        m=re.match(r'^(tablespoons?|teaspoons?|cups?|pounds?|ounces?|quarts?|pints?|liters?|milliliters?|grams?|kilograms?|tbsp|tsp|lbs?\.?|oz\.?)\s+(.+)$',name,re.I)
        if m:unit,name=m.groups()
    return dict(name=name,originalText=text,quantity=quantity,quantityText=quantity_text,unit=unit,preparation=None,section=None,optional=bool(re.search(r'\boptional\b',text,re.I)))

def prepare(source,output):
    output.mkdir(parents=True,exist_ok=True);docs=[];issues=[];seen=set()
    for path in sorted(source.glob('*.json')):
        if path.name=='index.json':continue
        r=json.loads(path.read_text());identity=str(uuid.uuid5(uuid.NAMESPACE_URL,r['url']))
        if identity in seen:raise ValueError('Duplicate URL: '+r['url'])
        seen.add(identity);steps=r['instructions'];raw_source=r['ingredients'];raw=[x for x in ([raw_source] if isinstance(raw_source,str) else raw_source) if isinstance(x,str) and x.strip()];adapted=False
        incomplete=not raw or any(s['text'] in ('@type','url','itemListElement','text','name') for s in steps)
        if incomplete:
            issues.append(dict(file=path.name,issue='Missing ingredients or scraper artifacts in directions.',resolution='Preserved source exactly; flagged in source.adaptationNotes.'))
        tags=r['tags'];split=lambda x:[v.strip() for v in (x or '').split(',') if v.strip()]
        serving=re.fullmatch(r'(\d+)(?:\s+(?:servings|Servings))?',r['servings'] or '')
        d=dict(schemaVersion=1,id=identity,name=r['title'],description=r['description'] or None,cuisine=tags['cuisine'] or None,mealType=(split(tags['category']) or [None])[0],difficulty=None,prepMinutes=r['prep_time_minutes'],cookMinutes=r['cook_time_minutes'],totalMinutes=r['total_time_minutes'],servings=int(serving[1]) if serving else None,yieldText=r['servings'] or None,ingredients=[ingredient(x) for x in raw],instructions=[dict(text=s['text'],section=s.get('section') or None) for s in steps],preferenceTags=[dict(name=k,value=v) for k,vs in [('category',split(tags['category'])),('diet',tags['diet'] or []),('method',split(tags['method']))] for v in dict.fromkeys(vs)],keywords=list(dict.fromkeys(split(tags['keywords']))),nutrition=None,imageUrl=(r['image'] or [None])[0],source=dict(kind='website',url=r['url'],siteName='NYT Cooking',author=r['author'] or None,importedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),originalInstructions='\n'.join(f"{s['step']}. {s['text']}" for s in r['instructions']),originalIngredients=raw,instructionsOrigin='adapted' if adapted else 'source',adaptationNotes='Source export is incomplete: missing ingredients or scraper artifacts in directions. Preserved as supplied; requires source correction.' if incomplete else None))
        (output/(identity+'.json')).write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n');docs.append(d)
    report=dict(files=len(docs),ingredients=sum(len(d['ingredients']) for d in docs),instructions=sum(len(d['instructions']) for d in docs),issues=issues)
    (output.parent/'report.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report))
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('source',type=Path);p.add_argument('output',type=Path);a=p.parse_args();prepare(a.source,a.output)
