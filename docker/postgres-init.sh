#!/bin/bash
# Runs once, when the PostgreSQL data volume is created. Creates the owner role used by the application
# (it runs migrations and owns the schema) and the restricted role every user request switches to.
set -euo pipefail
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<SQL
create role systohm_owner login password '${SYSTOHM_DB_PASSWORD}';
create role systohm_app nologin;               -- requests run as this role; row-level security applies to it
grant systohm_app to systohm_owner;            -- lets the application SET LOCAL ROLE systohm_app
create database systohm owner systohm_owner;
SQL
