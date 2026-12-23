"""Trajetória que cobre todas as vias da rota (carteiro rural), respeitando mão única."""
import sys,json,math,time,collections,random

from rd import d,geom
import numpy as np, networkx as nx
from scipy.optimize import milp,LinearConstraint,Bounds
from scipy.sparse import lil_matrix
from shapely.geometry import LineString,Point
from shapely.ops import unary_union
from shapely.strtree import STRtree
T=[x for x, in d.execute("select table_name from gpkg_contents") if 'RV03' in x][0]
VIAS=[(geom(g),h,o,n) for g,h,o,n,a in d.execute('select geom,highway,oneway,name,access from "Vias Coleta Limpa RV01"') if len(geom(g).coords)>1 and h not in('proposed','construction') and a!='private']
ROTAS=collections.defaultdict(list)
for g,c,n in d.execute(f'select geom,"NOVO_CODIGO","NOVO_CODINOME" from "{T}"'):ROTAS[c].append((n,geom(g)))
TL=6
k=lambda p:(round(p[0],1),round(p[1],1))
def rede():
    uso=collections.Counter()
    for g,*_ in VIAS:
        c=[k(p) for p in g.coords]
        for p in set(c):uso[p]+=1
        uso[c[0]]+=1;uso[c[-1]]+=1
    E=[]
    for i,(g,h,o,n) in enumerate(VIAS):
        c=[k(p) for p in g.coords];ini=0
        for j in range(1,len(c)):
            if uso[c[j]]>1 or j==len(c)-1:
                p=c[ini:j+1]
                if len(p)>1 and LineString(p).length>.5:E.append(dict(u=p[0],v=p[-1],p=p,m=LineString(p).length,mao=o=='yes',sabe=o is not None,nome=n or ''))
                ini=j
    return E
E=rede()
def ang(a,b):return math.atan2(b[1]-a[1],b[0]-a[0])
def fala(s):print(s,flush=True)
def calcula(cod,idx=0,margem=350):
    t0=time.time();nome,pol=ROTAS[cod][idx];area=pol.buffer(margem)
    L=[e for e in E if area.intersects(LineString(e['p']))]
    G=nx.DiGraph()
    for e in L:
        G.add_edge(e['u'],e['v'])
        if not e['mao']:G.add_edge(e['v'],e['u'])
    comp=max(nx.strongly_connected_components(G),key=len)
    for e in L:
        l=LineString(e['p']);e['req']=l.intersection(pol).length>=.5*e['m']
    fora=[e for e in L if e['req'] and not(e['u'] in comp and e['v'] in comp)]
    L=[e for e in L if e['u'] in comp and e['v'] in comp];R=[e for e in L if e['req']]
    N={n:i for i,n in enumerate(sorted({x for e in L for x in(e['u'],e['v'])}))}
    # arcos de passagem + orientacao das obrigatorias + inicio/fim livres
    arcos=[]
    for i,e in enumerate(L):
        arcos.append((e['u'],e['v'],i,1))
        if not e['mao']:arcos.append((e['v'],e['u'],i,-1))
    na=len(arcos);rx=[e for e in R if not e['mao']];nr=len(rx);nos=list(N);nn=len(nos);reqn={x for e in R for x in(e['u'],e['v'])}
    ns=na+nr+2*nn;c=np.zeros(ns);c[:na]=[L[a[2]]['m']*(1 if a[0]!=a[1] else 9)+1 for a in arcos]
    lb=np.zeros(ns);ub=np.ones(ns);ub[:na]=6
    for n,i in N.items():
        if n not in reqn:ub[na+nr+i]=0;ub[na+nr+nn+i]=0
    A=lil_matrix((nn+2,ns));b=np.zeros(nn+2)
    for j,(u,v,_,_) in enumerate(arcos):
        if u!=v:A[N[u],j]+=1;A[N[v],j]-=1
    for e in R:
        if e['mao'] and e['u']!=e['v']:b[N[e['u']]]-=1;b[N[e['v']]]+=1
    for q,e in enumerate(rx):
        if e['u']!=e['v']:
            u,v=N[e['u']],N[e['v']];A[u,na+q]+=2;A[v,na+q]-=2;b[u]+=1;b[v]-=1
    for i in range(nn):A[i,na+nr+i]-=1;A[i,na+nr+nn+i]+=1;A[nn,na+nr+i]=1;A[nn+1,na+nr+nn+i]=1
    b[nn]=b[nn+1]=1;cortes=[]
    for it in range(4):
        cons=[LinearConstraint(A.tocsr(),b,b)]
        if cortes:
            C=lil_matrix((len(cortes),ns))
            for r,S in enumerate(cortes):
                for j,(u,v,_,_) in enumerate(arcos):
                    if (u in S)!=(v in S):C[r,j]=1
            cons.append(LinearConstraint(C.tocsr(),1,np.inf))
        s=milp(c,constraints=cons,bounds=Bounds(lb,ub),integrality=np.ones(ns),options=dict(time_limit=TL,mip_rel_gap=.03));assert s.x is not None,s.message
        x=np.round(s.x).astype(int);M=[]
        for j,(u,v,i,sg) in enumerate(arcos):M+=[(u,v,i,sg,0)]*x[j]
        q=0
        for i,e in enumerate(L):
            if not e['req']:continue
            if e['mao']:M.append((e['u'],e['v'],i,1,1))
            else:
                sg=1 if x[na+q]==1 else -1;q+=1;M.append((e['u'],e['v'],i,1,1) if sg==1 else (e['v'],e['u'],i,-1,1))
        0 and fala((it,len(L),len(R),round(time.time()-t0,1)));U=nx.Graph();U.add_edges_from((a[0],a[1]) for a in M);cc=list(nx.connected_components(U))
        if len(cc)==1:break
        0 and fala(('partes',len(cc)));cortes+=[set(q) for q in cc]
    # ainda separado: liga as partes pelo menor caminho de ida e volta
    W=nx.DiGraph()
    for u,v,i,sg in arcos:
        if not W.has_edge(u,v) or W[u][v]['w']>L[i]['m']:W.add_edge(u,v,w=L[i]['m'],i=i,sg=sg)
    while True:
        U=nx.Graph();U.add_edges_from((a[0],a[1]) for a in M);cc=sorted(nx.connected_components(U),key=len)
        if len(cc)==1:break
        A0=cc[0];B0=set().union(*cc[1:]);best=None
        dist,cam=nx.multi_source_dijkstra(W,A0,weight='w')
        for alvo in sorted((n for n in B0 if n in dist),key=dist.get)[:12]:
            o0=cam[alvo][0];volta=nx.shortest_path(W,alvo,o0,weight='w');vm=dist[alvo]+sum(W[p][q]['w'] for p,q in zip(volta,volta[1:]))
            if best is None or vm<best[0]:best=(vm,cam[alvo],volta)
        for cam0 in best[1:]:
            for p,q in zip(cam0,cam0[1:]):M.append((p,q,W[p][q]['i'],W[p][q]['sg'],0))
    ini=nos[int(np.argmax(x[na+nr:na+nr+nn]))];fim=nos[int(np.argmax(x[na+nr+nn:]))]
    # emparelha entrada/saida em cada no pelo giro mais facil e junta os ciclos
    pts=lambda a:L[a[2]]['p'] if a[3]==1 else L[a[2]]['p'][::-1]
    ent=collections.defaultdict(list);sai=collections.defaultdict(list)
    for j,a in enumerate(M):sai[a[0]].append(j);ent[a[1]].append(j)
    ent[ini].append('I');sai[fim].append('F')
    def giro(i,o):
        if i=='I' or o=='F':return 0
        p,q=pts(M[i]),pts(M[o]);g=math.degrees(ang(q[0],q[1])-ang(p[-2],p[-1]));g=(g+180)%360-180
        if M[i][2]==M[o][2] and M[i][3]!=M[o][3]:return 200
        return (0 if abs(g)<30 else 60 if g>0 else 25) if abs(g)<140 else 150
    from scipy.optimize import linear_sum_assignment
    prox={}
    for n in ent:
        I,O=ent[n],sai[n];w=np.array([[giro(i,o) for o in O] for i in I]);r,cx=linear_sum_assignment(w)
        for a,bb in zip(r,cx):prox[I[a]]=O[bb]
    while 1:
        cid={};q=0
        for s in ['I']+[z for z in prox if z!='I']:
            if s in cid:continue
            z=s
            while z not in cid and z!='F':cid[z]=q;z=prox[z]
            q+=1
        # 'I' pertence ao caminho; ciclos restantes entram por troca
        if q==1:break
        best=None
        for n in ent:
            I=ent[n]
            for a in range(len(I)):
                for bb in range(a+1,len(I)):
                    if cid[I[a]]!=cid[I[bb]]:
                        w=giro(I[a],prox[I[bb]])+giro(I[bb],prox[I[a]])-giro(I[a],prox[I[a]])-giro(I[bb],prox[I[bb]])
                        if best is None or w<best[0]:best=(w,I[a],I[bb])
        _,a,bb=best;prox[a],prox[bb]=prox[bb],prox[a]
    # melhora: troca pares no mesmo no se o giro ficar mais facil e o caminho continuar unico
    def unico():
        z,q='I',0
        while z!='F':z=prox[z];q+=1
        return q==len(prox)
    mudou=True;vez=0
    while mudou and vez<4:
        mudou=False;vez+=1
        for n in ent:
            I=ent[n]
            for a in range(len(I)):
                for bb in range(a+1,len(I)):
                    p1,p2=I[a],I[bb]
                    if giro(p1,prox[p2])+giro(p2,prox[p1])<giro(p1,prox[p1])+giro(p2,prox[p2])-1:
                        prox[p1],prox[p2]=prox[p2],prox[p1]
                        if unico():mudou=True
                        else:prox[p1],prox[p2]=prox[p2],prox[p1]
    seq=[];z=prox['I']
    while z!='F':seq.append(M[z]);z=prox[z]
    assert len(seq)==len(M)
    for a,bb in zip(seq,seq[1:]):assert a[1]==bb[0]
    fez={a[2] for a in seq if a[4]};mr=sum(e['m'] for e in R);mt=sum(L[a[2]]['m'] for a in seq)
    ret=[1 for a,bb in zip(seq,seq[1:]) if a[2]==bb[2] and a[3]!=bb[3]]
    grau=collections.Counter(x for e in L for x in(e['u'],e['v']))
    rm=sum(1 for a,bb in zip(seq,seq[1:]) if a[2]==bb[2] and a[3]!=bb[3] and grau[a[1]]>1)
    contra=sum(1 for a in seq if L[a[2]]['mao'] and a[3]!=1)
    r=dict(cod=cod,nome=nome,trechos=len(R),feitos=len(fez&{i for i,e in enumerate(L) if e['req']}),km_vias=mr/1000,km_total=mt/1000,repet=100*(mt-mr)/mt,retornos=len(ret),ret_meio=rm,contramao=contra,sem_sentido=sum(e['m'] for e in R if not e['sabe'])/mr*100,isolados=len(fora),km_isol=sum(e['m'] for e in fora)/1000,seg=round(time.time()-t0,1),iter=it+1,gap=getattr(s,'mip_gap',0))
    return r,seq,L,pol,pts,fora
if __name__=='__main__':
    for c in sys.argv[1:]:
        fala({a:(round(b,1) if isinstance(b,float) else b) for a,b in calcula(c)[0].items()})
