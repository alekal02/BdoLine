import sqlite3

con = sqlite3.connect(r"C:/Projetos/RotaAoVivoPV/data/mapa-coleta-aparecida.gpkg")
for (table,) in con.execute("SELECT table_name FROM gpkg_contents WHERE data_type='features'"):
    cols = [r[1] for r in con.execute(f'PRAGMA table_info("{table}")')]
    n = con.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
    print("layer", table)
    print("n", n)
    print("cols", cols)
    geom_col = con.execute("SELECT column_name FROM gpkg_geometry_columns WHERE table_name=?", (table,)).fetchone()
    print("geom", geom_col)
    row = con.execute(f'SELECT * FROM "{table}" LIMIT 1').fetchone()
    pares = list(zip(cols, row or []))
    print("sample", [(k, (f"<blob {len(v)}>" if isinstance(v, (bytes, bytearray)) else v)) for k, v in pares if k != (geom_col[0] if geom_col else "")])
