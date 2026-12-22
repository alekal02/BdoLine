import json
import sqlite3
import struct

from pyproj import Transformer
from shapely import wkb
from shapely.geometry import mapping
from shapely.ops import transform

GPKG = r"C:/Projetos/RotaAoVivoPV/data/mapa-coleta-aparecida.gpkg"
LAYER = "MAPA COLETA RV03 - PARA CHUVA COM TRUCADO — mapa_coleta_rv03__para_chuva__geometrias_corrigidas"
SAIDA = r"c:/Projetos/BDOLine/backend/geo/rotas-aparecida.json"

transformer = Transformer.from_crs(31982, 4326, always_xy=True)


def gpkg_para_shapely(blob):
    flags = blob[3]
    envelope_tipo = (flags >> 1) & 7
    envelope_tam = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[envelope_tipo]
    return wkb.loads(blob[8 + envelope_tam :])


def para_wgs(geom):
    return transform(lambda x, y, z=None: transformer.transform(x, y), geom)


con = sqlite3.connect(GPKG)
rows = con.execute(f'SELECT "NOVO_CODIGO", "NOVO_CODINOME", "CODIGO COMPLETO", geom FROM "{LAYER}"').fetchall()
rotas = []
for codigo, nome, completo, blob in rows:
    if not blob or not codigo:
        continue
    geom = para_wgs(gpkg_para_shapely(blob))
    rotas.append({
        "codigo": str(codigo).strip(),
        "nome": str(nome or "").strip(),
        "completo": str(completo or "").strip(),
        "geometry": mapping(geom),
    })

with open(SAIDA, "w", encoding="utf-8") as f:
    json.dump(rotas, f, ensure_ascii=False)
print("rotas", len(rotas))
print("codigos", ",".join(sorted({r["codigo"] for r in rotas})[:20]), "...")
print("tem_02AD", any(r["codigo"] == "02AD" for r in rotas))
