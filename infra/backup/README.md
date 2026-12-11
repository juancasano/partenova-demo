# Copia completa y restauración de ParteNova

Una copia completa guarda en un ZIP el volcado de MariaDB y los archivos privados que ese volcado referencia. El manifiesto registra la clave de cada objeto, su tamaño, su huella SHA-256 y, si S3 la proporciona, su versión. Cada ZIP conserva sus propios archivos aunque se sustituyan en el bucket de la aplicación.

## Crear la copia

1. Genera un volcado con `mariadb-dump --single-transaction --quick --skip-lock-tables --skip-add-drop-table --hex-blob`. Comprime con gzip y comprueba el resultado con `gzip -t`. Usa `--ignore-table-data=partepro.pending_s3_deletions` para guardar la estructura de la cola de borrados y restaurarla vacía. Sustituye `partepro` si el esquema de origen tiene otro nombre.
2. Importa ese mismo volcado en una MariaDB de trabajo aislada. Da al usuario del inventario permiso `SELECT` sobre ese esquema. Así el inventario corresponde al volcado aunque la base de origen siga cambiando.
3. Ejecuta `archive.php pack` con el origen S3 y el esquema de trabajo. Si un objeto del volcado desaparece antes de poder copiarlo, el comando devuelve error y el ZIP definitivo no aparece. Conserva la última copia completa y repite con un nuevo volcado.

La [copia SQL breve](../production/backup.sh) también exporta los datos binarios en hexadecimal y conserva la estructura de `pending_s3_deletions` para restaurarla vacía.

El proceso usa la imagen PHP de ParteNova y las dependencias Composer ya instaladas. Ejecuta desde la raíz del proyecto. Define `$red` con la red Docker donde estén la MariaDB de trabajo y el almacenamiento de prueba. Define `$archivoPrivado` como una carpeta privada del PC que el servicio de aplicación no monte.

```powershell
$infraBackup = Join-Path (Get-Location).Path 'infra\backup'
# Define en esta terminal ARCHIVE_DB_DSN, ARCHIVE_DB_USER y ARCHIVE_DB_PASSWORD.
# Ejemplo de DSN: mysql:host=db;dbname=partepro_snapshot;charset=utf8mb4
# Define ARCHIVE_S3_ENDPOINT, ARCHIVE_S3_BUCKET, ARCHIVE_S3_KEY y ARCHIVE_S3_SECRET.
docker run --rm --network $red --mount "type=bind,source=$infraBackup,target=/tools,readonly" --mount "type=bind,source=$archivoPrivado,target=/archives" --mount "type=volume,source=partepro_php-vendor,target=/var/www/html/vendor,readonly" --env ARCHIVE_DB_DSN --env ARCHIVE_DB_USER --env ARCHIVE_DB_PASSWORD --env ARCHIVE_S3_ENDPOINT --env ARCHIVE_S3_BUCKET --env ARCHIVE_S3_KEY --env ARCHIVE_S3_SECRET partepro-api php /tools/archive.php pack /archives/partepro-YYYYMMDDThhmmssZ.zip /archives/snapshot.sql.gz
```

## Recuperar un expediente

Trabaja con una MariaDB nueva y un bucket vacío. La identidad de recuperación necesita listar el bucket de destino y escribir sus objetos. Monta las copias en solo lectura y define `$salidaRecuperacion` con la ruta de otra carpeta para extraer el SQL.

```powershell
# Apunta ARCHIVE_S3_ENDPOINT, ARCHIVE_S3_BUCKET, ARCHIVE_S3_KEY y ARCHIVE_S3_SECRET al destino.
docker run --rm --network $red --mount "type=bind,source=$infraBackup,target=/tools,readonly" --mount "type=bind,source=$archivoPrivado,target=/archives,readonly" --mount "type=bind,source=$salidaRecuperacion,target=/recovery" --mount "type=volume,source=partepro_php-vendor,target=/var/www/html/vendor,readonly" --env ARCHIVE_S3_ENDPOINT --env ARCHIVE_S3_BUCKET --env ARCHIVE_S3_KEY --env ARCHIVE_S3_SECRET partepro-api php /tools/archive.php restore /archives/partepro-YYYYMMDDThhmmssZ.zip /recovery/restored.sql.gz
```

El comando comprueba las huellas antes de escribir en S3 y evita sobrescribir objetos. Si falla después de iniciar las subidas, usa un bucket nuevo para reintentar. Descomprime `restored.sql.gz` e impórtalo con `mariadb` en el esquema nuevo. Apunta una instancia aislada de ParteNova al esquema y al bucket restaurados, abre el expediente y comprueba que el logo, los PDF, las fotos y la firma se pueden leer.

El proceso de copia necesita leer los objetos del origen. Su archivo privado queda fuera del alcance de la aplicación. El script independiente `infra/production/backup.sh` genera un volcado solo SQL. La copia completa de este procedimiento se ha ensayado con MariaDB y LocalStack locales.

## Copia diaria en EC2

El script [`infra/production/full-backup.sh`](../production/full-backup.sh) automatiza la copia completa y el ensayo de restauración. Necesita Bash, AWS CLI v2 con `aws configure export-credentials`, Docker Compose, OpenSSL, `flock`, `gzip` y los servicios `api` y `db` en marcha. Ejecútalo desde la instancia con un rol IAM que proporcione credenciales temporales. Usa buckets privados separados para la aplicación y las copias, ambos en la región del despliegue.

Define los nombres de tus buckets y la región. El ejemplo usa nombres ficticios. `PARTEPRO_ENV_FILE` permite usar otro archivo de configuración de Docker Compose. El valor predeterminado es `.env.production`.

```bash
export PARTEPRO_SOURCE_BUCKET=partepro-documentos-ejemplo
export PARTEPRO_BACKUP_BUCKET=partepro-copias-ejemplo
export PARTEPRO_BACKUP_REGION=eu-north-1
bash infra/production/full-backup.sh pack
```

El rol necesita listar y leer los objetos `users/*` del bucket de la aplicación y subir la copia a `historical/*` del bucket de copias. La aplicación conserva su identidad propia. Mantén el bucket de copias fuera de sus permisos. Configura una regla de retención en `historical/`. El script solicita cifrado en reposo AES-256 en la subida y registra `COPIA`, la clave del ZIP y su huella SHA-256. Programa `pack` a diario con un temporizador de systemd o un cron que ejecute el comando con esas variables.

Para probar la restauración, usa un bucket vacío y distinto de los dos anteriores. Concede al rol temporalmente lectura del ZIP seleccionado y permisos para listar, escribir y volver a leer los objetos en el bucket de ensayo. Sustituye el primer argumento por la clave que devolvió `COPIA`.

```bash
bash infra/production/full-backup.sh drill '<clave-del-ZIP-en-historical/>' partepro-recuperacion-ejemplo
```

El ensayo importa el SQL en una MariaDB aislada y vuelve a calcular las huellas de los objetos recuperados. `RESTAURACIÓN OK` confirma que el SQL y los objetos coinciden. Retira los permisos temporales tras la comprobación.
