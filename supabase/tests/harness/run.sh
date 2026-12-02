#!/usr/bin/env bash
# Aplica las migraciones y ejecuta los tests SQL en una base DESECHABLE.
#   ./run.sh            migraciones 1..N y todos los tests SQL
#   ./run.sh upgrade    además, la prueba de actualización con datos heredados (migraciones 1-27, fixture, 28+)
# Requiere PostgreSQL 15 o superior y las variables habituales PGHOST, PGPORT, PGUSER, PGPASSWORD.
# Seguridad: solo opera sobre una base cuyo nombre empiece por «gym_test» (se BORRA y se recrea).
set -uo pipefail
MODE="${1:-all}"
DB="${GYM_TEST_DB:-gym_test_branches}"
case "$DB" in gym_test*) ;; *) echo "Rechazado: GYM_TEST_DB debe empezar por gym_test (valor: $DB)"; exit 2;; esac
HERE="$(cd "$(dirname "$0")" && pwd)"; SUPA="$(cd "$HERE/../.." && pwd)"
MIG="$SUPA/migrations"; TESTS="$SUPA/tests"
PSQL=(psql -q -v ON_ERROR_STOP=1)
fail=0

fresh() {
  dropdb --if-exists "$DB" >/dev/null 2>&1; createdb "$DB" || { echo "No se pudo crear $DB"; exit 2; }
  "${PSQL[@]}" -d "$DB" -f "$HERE/shim.sql" >/dev/null 2>&1 || { echo "Falló el simulador de Supabase"; exit 2; }
}
apply() { # argumentos = patrones de archivos a omitir (opcional)
  for f in "$MIG"/*.sql; do
    skip=0; for p in "$@"; do [[ "$(basename "$f")" == $p ]] && skip=1; done; [[ $skip -eq 1 ]] && continue
    out=$("${PSQL[@]}" -d "$DB" -f "$f" 2>&1) || { echo "MIGRACIÓN FALLÓ: $(basename "$f")"; echo "$out" | grep -i error | head -3; exit 1; }
  done
}
run_test() { # $1 = archivo
  out=$("${PSQL[@]}" -d "$DB" -f "$1" 2>&1) && echo "  ok    $(basename "$1")" || { echo "  FALLA $(basename "$1")"; echo "$out" | grep -i "error" | head -2 | sed 's/^/        /'; fail=1; }
}

echo "== Migraciones completas ($DB)"; fresh; apply
echo "== Tests SQL"
for t in "$TESTS"/*.sql; do
  case "$(basename "$t")" in branches_legacy_fixture.sql|branches_upgrade.sql) continue;; esac
  run_test "$t"
done

if [[ "$MODE" == "upgrade" ]]; then
  echo "== Actualización con datos heredados"; fresh; apply '20261129*' '20261201*'
  "${PSQL[@]}" -d "$DB" -f "$TESTS/branches_legacy_fixture.sql" >/dev/null 2>&1 || { echo "  FALLA fixture heredado"; exit 1; }
  for f in "$MIG"/20261129*.sql "$MIG"/20261201*.sql; do "${PSQL[@]}" -d "$DB" -f "$f" >/dev/null 2>&1 || { echo "  FALLA migración $(basename "$f") sobre datos heredados"; exit 1; }; done
  run_test "$TESTS/branches_upgrade.sql"; run_test "$TESTS/branches_schema.sql"
fi
[[ $fail -eq 0 ]] && echo "TODO OK" || echo "HAY FALLOS"
exit $fail
