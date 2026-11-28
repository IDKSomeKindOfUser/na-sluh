import json,sys,re,urllib.request
S=sys.argv[1]; items=json.load(open(S+'/items.json',encoding='utf8')); og=json.load(open(S+'/og_other.json',encoding='utf8'))
for x in items:
    if 'books.yandex.ru/' in x['u'] and not x.get('s'):
        bid=x['u'].rstrip('/').split('/')[-1]
        t=urllib.request.urlopen(urllib.request.Request(x['u'],headers={'User-Agent':'Mozilla/5.0 Chrome/131'}),timeout=30).read().decode('utf8','replace')
        m=re.search(r'https://api\.bookmate\.ru/assets/[a-z-]+covers/[0-9a-f/]+/'+re.escape(bid)+r'-(?:large|ipad)\.jpe?g[^"\ ]*',t)
        og[x['id']]=m.group(0) if m else og[x['id']]; print('ok' if m else 'MISS', bid)
json.dump(og,open(S+'/og_other.json','w',encoding='utf8'),ensure_ascii=False,indent=1)
