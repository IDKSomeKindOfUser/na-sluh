import json,sys,re,urllib.request,concurrent.futures as cf
items=json.load(open(sys.argv[1],encoding='utf8'))
def og(u):
    try:
        r=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36','Accept-Language':'ru'}),timeout=20)
        t=r.read().decode('utf8','replace')
        m=re.search(r'<meta[^>]+property="og:image"[^>]+content="([^"]+)"',t) or re.search(r'<meta[^>]+content="([^"]+)"[^>]+property="og:image"',t)
        return (m.group(1).replace('&amp;','&') if m else 'NONE len=%d url=%s'%(len(t),r.url))
    except Exception as e: return 'ERR '+str(e)[:80]
todo=[x for x in items if not x.get("s") and (sys.argv[3] in x["u"])]
with cf.ThreadPoolExecutor(4) as ex: res=dict(zip([x['id'] for x in todo],ex.map(lambda x:og(x['u']),todo)))
json.dump(res,open(sys.argv[2],'w',encoding='utf8'),ensure_ascii=False,indent=1)
for k,v in res.items(): print(v[:70] if not v.startswith('http') else 'ok', '|', k[:30])
