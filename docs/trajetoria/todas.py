import json,os
from multiprocessing import Pool
from traj import *
from pyproj import Transformer
TR=Transformer.from_crs(31982,4326,always_xy=True)
os.makedirs('saida',exist_ok=True)
def melhor(c,i):
    b=None
    for mg in(350,1300,2800):
        try:v=calcula(c,i,mg)
        except AssertionError:
            if mg==2800 and b is None:raise
            continue
        if b is None or v[0]['km_isol']<b[0]['km_isol']-.1:b=v
        if b[0]['km_isol']<.3:break
    return b
def um(a):
    c,i=a
    try:
        r,seq,L,pol,pts,fora=melhor(c,i);ll=lambda p:[round(v,6) for v in TR.transform(p[0],p[1])][::-1]
        pas=[];jq=set()
        for s in seq:pas.append(dict(n=L[s[2]]['nome'],c=int(bool(s[4])),m=round(L[s[2]]['m']),s=int(L[s[2]]['sabe']),p=[ll(p) for p in pts(s)]))
        for k2 in('seg','iter','gap'):r.pop(k2)
        r={k2:(round(v,1) if isinstance(v,float) else v) for k2,v in r.items()}
        gs=getattr(pol,'geoms',[pol]);o=dict(**r,parte=i,poligono=[[ll(p) for p in g.exterior.coords] for g in gs],passos=pas,fora=[[ll(p) for p in e['p']] for e in fora])
        json.dump(o,open(f'saida/{c.replace(" ","_")}-{i+1}.json','w'),ensure_ascii=False,separators=(',',':'));return r
    except Exception as e:return dict(cod=c,nome=ROTAS[c][i][0],erro=f'{type(e).__name__} {e}'[:90])
if __name__=='__main__':
    A=[(c,i) for c in ROTAS if c for i in range(len(ROTAS[c]))]
    with Pool(2) as p:R=p.map(um,A,chunksize=1)
    json.dump(R,open('resumo.json','w'),ensure_ascii=False)
    ok=[r for r in R if 'erro' not in r];print(len(A),len(ok),'100%:',sum(r['trechos']==r['feitos'] for r in ok),'contra',sum(r['contramao'] for r in ok),'vias',sum(r['km_vias'] for r in ok),'tot',sum(r['km_total'] for r in ok),'isol',sum(r['km_isol'] for r in ok))
    for r in R:
        if 'erro' in r:print(r)
    for r in ok:
        if r['km_isol']>1.5:print(r)
