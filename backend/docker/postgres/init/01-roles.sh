#!/bin/sh
# Creates least-privilege roles on first start of the local Postgres container
# (DATABASE_DESIGN §4). Managed databases (staging/prod) get the same roles via ops/IaC.
# puso_migrator owns the schema (DDL, used only by migrations);
# puso_app gets per-table DML grants written explicitly in each migration.
set -eu
: "${PUSO_MIGRATOR_PASSWORD:?set in .env}"
: "${PUSO_APP_PASSWORD:?set in .env}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v dbname="$POSTGRES_DB" -v migrator_pw="$PUSO_MIGRATOR_PASSWORD" -v app_pw="$PUSO_APP_PASSWORD" <<'SQL'
CREATE ROLE puso_migrator LOGIN CREATEDB PASSWORD :'migrator_pw';
CREATE ROLE puso_app      LOGIN PASSWORD :'app_pw';
CREATE ROLE puso_readonly NOLOGIN;

REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"dbname" TO puso_migrator, puso_app;
GRANT CREATE ON DATABASE :"dbname" TO puso_migrator;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO puso_migrator;
GRANT USAGE ON SCHEMA public TO puso_app, puso_readonly;
SQL
