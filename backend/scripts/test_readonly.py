import os

import psycopg

# Strip SQLAlchemy driver suffix so raw psycopg accepts the same DATABASE_URL_RO from .env.
url = os.environ['DATABASE_URL_RO'].replace('postgresql+psycopg://', 'postgresql://', 1)
conn = psycopg.connect(url)
cur = conn.cursor()

cur.execute('SELECT count(*) FROM gold.fact_sales')
print('SELECT ok:', cur.fetchone())

for sql in ['DELETE FROM gold.dim_store', 'CREATE TABLE gold.x (a int)']:
    try:
        cur.execute(sql)
        print('PELIGRO, se ejecuto:', sql)
    except Exception as error:
        print('BLOQUEADO:', sql, '->', type(error).__name__)
        conn.rollback()