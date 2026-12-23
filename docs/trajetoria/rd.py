import sqlite3,collections
from shapely import wkb
def geom(b):
    f=b[3];e={0:0,1:32,2:48,3:48,4:64}[(f>>1)&7];return wkb.loads(b[8+e:])
import os
F=os.environ.get('GPKG','mapa-coleta-aparecida.gpkg')
d=sqlite3.connect(F)
if __name__=='__main__':
    print(d.execute("select table_name,srs_id from gpkg_geometry_columns").fetchall())
    q=d.execute('select geom,highway,oneway,name,access,surface from "Vias Coleta Limpa RV01"').fetchall()
    for i in(1,2,4,5):print(collections.Counter(r[i] for r in q).most_common(14))
    print(sum(1 for r in q if r[3]),geom(q[0][0]).wkt[:200],collections.Counter(geom(r[0]).geom_type for r in q))
    t=[x for x, in d.execute("select table_name from gpkg_contents") if 'RV03' in x][0]
    for r in d.execute(f'select geom,"NOVO_CODIGO","NOVO_CODINOME","KM DO SETOR","FREQUÊNCIA","CAMINHÃO" from "{t}"').fetchall()[:200]:
        if r[1] in('33BD','DF05','13AD') or 'QUINTA' in str(r[2]):print(r[1:],geom(r[0]).bounds)
