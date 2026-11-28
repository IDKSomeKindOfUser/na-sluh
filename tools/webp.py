import json,sys,os,hashlib
from PIL import Image
S,OUT=sys.argv[1],sys.argv[2]
d=json.load(open(S+'/raw.json',encoding='utf8')); m={}
for k,(fn,sz,u) in d.items():
    h=hashlib.md5(k.encode()).hexdigest()[:8]
    im=Image.open(fn).convert('RGB'); im.thumbnail((360,360),Image.LANCZOS)
    im.save(f'{OUT}/{h}.webp','WEBP',quality=72,method=6); m[k]=h
json.dump(m,open(S+'/imgmap.json','w',encoding='utf8'),ensure_ascii=False)
tot=sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)); print(len(m),'files',tot//1024,'KB')
