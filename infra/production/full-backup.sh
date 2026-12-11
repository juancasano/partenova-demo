#!/usr/bin/env bash
set -euo pipefail
umask 077

cd -- "$(dirname -- "$0")/../.."
: "${PARTEPRO_SOURCE_BUCKET:?Falta el bucket de la aplicación}"
: "${PARTEPRO_BACKUP_BUCKET:?Falta el bucket privado de copias}"
[[ "$PARTEPRO_SOURCE_BUCKET" != "$PARTEPRO_BACKUP_BUCKET" ]] || exit 1

mode="${1:-pack}"
if [[ "$mode" == drill ]]; then
    key="${2:?Falta la clave de la copia}"
    recovery="${3:?Falta el bucket de recuperación}"
    [[ "$key" =~ ^historical/partepro-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}\.zip$ &&
        "$recovery" != "$PARTEPRO_SOURCE_BUCKET" && "$recovery" != "$PARTEPRO_BACKUP_BUCKET" ]] || exit 1
elif [[ "$mode" != pack ]]; then
    exit 1
fi

exec 9>".partepro-full-backup.lock"
flock -n 9

region="${PARTEPRO_BACKUP_REGION:-eu-north-1}"
compose=(docker compose --env-file "${PARTEPRO_ENV_FILE:-.env.production}" -f compose.prod.yaml)
api_image=$(docker inspect --format '{{.Image}}' "$("${compose[@]}" ps -q api)")
db_image=$(docker inspect --format '{{.Image}}' "$("${compose[@]}" ps -q db)")
work=$(mktemp -d "${PARTEPRO_BACKUP_TMPDIR:-/var/tmp}/partepro-full.XXXXXXXX")
job="partepro-full-${work##*.}"
scratch="$job-db"
scratch_started=false
network_started=false

cleanup() {
    if "$scratch_started"; then docker stop "$scratch" >/dev/null || true; fi
    if "$network_started"; then docker network rm "$job" >/dev/null || true; fi
    rm -rf -- "$work"
}
trap cleanup EXIT

aws configure export-credentials --format env-no-export > "$work/aws.env"
grep -q '^AWS_SESSION_TOKEN=.' "$work/aws.env"

export MARIADB_ROOT_PASSWORD
MARIADB_ROOT_PASSWORD=$(openssl rand -hex 24)
export ARCHIVE_DB_PASSWORD
ARCHIVE_DB_PASSWORD=$(openssl rand -hex 24)

docker network create "$job" >/dev/null
network_started=true
docker run --detach --rm --name "$scratch" --network "$job" --network-alias snapshot \
    --memory 256m --memory-swap 512m -e MARIADB_ROOT_PASSWORD -e MARIADB_ROOT_HOST=localhost \
    -e MARIADB_DATABASE=partepro_snapshot "$db_image" --innodb-buffer-pool-size=48M \
    --innodb-log-file-size=32M --max-connections=8 --performance-schema=OFF >/dev/null
scratch_started=true

for attempt in {1..40}; do
    # Este cliente usa TCP para esperar al daemon definitivo, tras la inicialización.
    if docker exec "$scratch" healthcheck.sh --connect --innodb_initialized >/dev/null 2>&1; then
        break
    fi
    if [[ "$attempt" == 40 ]]; then
        echo 'La base aislada de copia no arrancó.' >&2
        exit 1
    fi
    sleep 1
done

db_query() {
    docker exec -i "$scratch" sh -ec \
        'export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"; exec mariadb -uroot partepro_snapshot "$@"' sh "$@"
}

load_snapshot() {
    gzip -t "$1"
    if ! gzip -dc "$1" | db_query 2>/dev/null; then
        echo 'No se pudo importar el volcado en la base aislada.' >&2
        exit 1
    fi
    db_query <<SQL
CREATE USER 'backup_reader'@'%' IDENTIFIED BY '$ARCHIVE_DB_PASSWORD';
GRANT SELECT ON partepro_snapshot.* TO 'backup_reader'@'%';
SQL
}

run_archive() {
    local bucket="$1"
    shift
    docker run --rm --network "$job" --env-file "$work/aws.env" --entrypoint php \
        -e AWS_EC2_METADATA_DISABLED=true -e "ARCHIVE_S3_REGION=$region" -e "ARCHIVE_S3_BUCKET=$bucket" \
        -e 'ARCHIVE_DB_DSN=mysql:host=snapshot;dbname=partepro_snapshot;charset=utf8mb4' \
        -e ARCHIVE_DB_USER=backup_reader -e ARCHIVE_DB_PASSWORD \
        --mount "type=bind,source=$work,target=/archives" \
        --mount "type=bind,source=$PWD/infra/backup,target=/backup,readonly" \
        "$api_image" /backup/archive.php "$@"
}

if [[ "$mode" == pack ]]; then
    "${compose[@]}" exec -T db sh -ec '
        export MYSQL_PWD="$MARIADB_PASSWORD"
        exec mariadb-dump --single-transaction --quick --skip-lock-tables \
            --skip-add-drop-table --hex-blob \
            --ignore-table-data="$MARIADB_DATABASE.pending_s3_deletions" \
            --user="$MARIADB_USER" "$MARIADB_DATABASE"
    ' | gzip -c > "$work/snapshot.sql.gz"
    load_snapshot "$work/snapshot.sql.gz"
    run_archive "$PARTEPRO_SOURCE_BUCKET" pack /archives/snapshot.zip /archives/snapshot.sql.gz

    key="historical/partepro-$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 6).zip"
    aws s3 cp "$work/snapshot.zip" "s3://$PARTEPRO_BACKUP_BUCKET/$key" \
        --region "$region" --checksum-algorithm SHA256 --sse AES256 --only-show-errors
    printf 'COPIA %s %s\n' "$key" "$(sha256sum "$work/snapshot.zip" | cut -d' ' -f1)"
    "${compose[@]}" exec -T api php artisan partepro:clean-storage
else
    aws s3 cp "s3://$PARTEPRO_BACKUP_BUCKET/$key" "$work/original.zip" \
        --region "$region" --checksum-mode ENABLED --only-show-errors
    run_archive "$recovery" restore /archives/original.zip /archives/restored.sql.gz
    load_snapshot "$work/restored.sql.gz"
    run_archive "$recovery" pack /archives/recovered.zip /archives/restored.sql.gz
    docker run --rm --network none --entrypoint php \
        --mount "type=bind,source=$work,target=/archives,readonly" "$api_image" -r '
        function manifest(string $path): array {
            $zip = new ZipArchive;
            if ($zip->open($path, ZipArchive::RDONLY) !== true) {
                throw new RuntimeException("No se pudo leer el manifiesto");
            }
            return json_decode($zip->getFromName("manifest.json"), true, flags: JSON_THROW_ON_ERROR);
        }
        function checksums(array $manifest): array {
            return array_map(
                static fn ($item) => [$item["sha256"], $item["bytes"], $item["content_type"]],
                array_column($manifest["objects"], null, "key")
            );
        }
        $original = manifest("/archives/original.zip");
        $recovered = manifest("/archives/recovered.zip");
        if ($original["database"] !== $recovered["database"] || checksums($original) !== checksums($recovered)) {
            throw new RuntimeException("Las huellas de la restauración difieren");
        }
        echo "RESTAURACIÓN OK: SQL y ".count($original["objects"])." objetos idénticos\n";
    '
    db_query --batch --skip-column-names -e \
        "SELECT CONCAT('Partes: ', COUNT(*), ', firmados: ', COALESCE(SUM(status='signed'), 0)) FROM work_orders"
fi
