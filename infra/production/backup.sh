#!/usr/bin/env bash
set -euo pipefail
umask 077

cd -- "$(dirname -- "$0")/../.."
compose=(docker compose --env-file "${PARTEPRO_ENV_FILE:-.env.production}" -f compose.prod.yaml "$@")
backup=$(mktemp "${PARTEPRO_BACKUP_TMPDIR:-/tmp}/partepro-backup.XXXXXXXX")
trap 'rm -f -- "$backup"' EXIT

"${compose[@]}" exec -T db sh -ec '
    export MYSQL_PWD="$MARIADB_PASSWORD"
    exec mariadb-dump --single-transaction --quick --skip-lock-tables --hex-blob \
        --ignore-table-data="$MARIADB_DATABASE.pending_s3_deletions" \
        --user="$MARIADB_USER" "$MARIADB_DATABASE"
' | gzip -c > "$backup"

gzip -t "$backup"

"${compose[@]}" exec -T api php -r '
    require "vendor/autoload.php";
    $app = require "bootstrap/app.php";
    $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

    $archive = tmpfile();
    if ($archive === false || !stream_copy_to_stream(STDIN, $archive)) {
        throw new RuntimeException("No se pudo leer la copia de seguridad.");
    }

    rewind($archive);
    $key = "backups/partepro-".gmdate("Ymd\THis\Z")."-".bin2hex(random_bytes(4)).".sql.gz";
    $app->make(App\Services\S3StorageService::class)->put($key, $archive, "application/gzip");

    fclose($archive);
    echo "s3://".config("filesystems.disks.s3.bucket")."/".$key.PHP_EOL;
' < "$backup"

"${compose[@]}" exec -T api php artisan partepro:clean-storage
