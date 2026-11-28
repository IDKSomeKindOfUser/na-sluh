import json,sys,os,hashlib,urllib.request,concurrent.futures as cf,io
from PIL import Image
S=sys.argv[1]
d={**json.load(open(S+'/og_other.json',encoding='utf8')),**json.load(open(S+'/og_yt.json',encoding='utf8'))}
def go(kv):
    k,u=kv
    fn=S+'/raw/'+hashlib.md5(k.encode()).hexdigest()[:10]
    try:
        b=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'}),timeout=30).read()
        open(fn,'wb').write(b); im=Image.open(io.BytesIO(b)); return k,fn,im.size
    except Exception as e: return k,fn,'ERR '+str(e)[:60]
with cf.ThreadPoolExecutor(6) as ex: r=list(ex.map(go,d.items()))
json.dump({k:[fn,str(sz),d[k]] for k,fn,sz in r},open(S+'/raw.json','w',encoding='utf8'),ensure_ascii=False,indent=1)
import collections;print(collections.Counter(str(sz) for _,_,sz in r))
