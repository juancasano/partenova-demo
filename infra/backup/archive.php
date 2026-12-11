<?php

declare(strict_types=1);

use Aws\S3\S3Client;

require '/var/www/html/vendor/autoload.php';

function variable(string $name): string
{
    $value = getenv($name);
    if ($value === false || $value === '') {
        throw new RuntimeException("Falta {$name}.");
    }

    return $value;
}

function inventory(): PDOStatement
{
    // Esta conexión apunta a la copia aislada obtenida al importar el propio volcado.
    $database = new PDO(variable('ARCHIVE_DB_DSN'), variable('ARCHIVE_DB_USER'), variable('ARCHIVE_DB_PASSWORD'));

    return $database->query(<<<'SQL'
        SELECT logo_s3_key AS object_key FROM business_profiles WHERE logo_s3_key IS NOT NULL
        UNION SELECT pdf_s3_key FROM quotes WHERE pdf_s3_key IS NOT NULL
        UNION SELECT signature_s3_key FROM work_orders WHERE signature_s3_key IS NOT NULL
        UNION SELECT pdf_s3_key FROM work_orders WHERE pdf_s3_key IS NOT NULL
        UNION SELECT s3_key FROM work_order_photos
        ORDER BY object_key
        SQL);
}

function objectEntry(string $key): string
{
    if (! preg_match('~\Ausers/[0-9]+(?:/[A-Za-z0-9_-][A-Za-z0-9_.-]*)+\z~', $key)) {
        throw new RuntimeException('La copia contiene una clave de archivo no válida.');
    }

    return 'objects/'.hash('sha256', $key);
}

function fileInfoForArchive(string $path): array
{
    $sha256 = hash_file('sha256', $path);
    $bytes = filesize($path);
    if ($sha256 === false || $bytes === false) {
        throw new RuntimeException('No se pudo verificar un archivo de la copia.');
    }

    return ['sha256' => $sha256, 'bytes' => $bytes];
}

function packArchive(S3Client $s3, string $bucket, string $archive, string $sql, string $workspace): int
{
    if (! is_file($sql) || file_get_contents($sql, length: 2) !== "\x1f\x8b") {
        throw new RuntimeException('El volcado debe ser un archivo SQL comprimido con gzip.');
    }

    $lock = fopen($archive.'.lock', 'xb');
    if ($lock === false) {
        throw new RuntimeException('Ya hay una operación sobre esa copia.');
    }

    $partial = null;
    try {
        if (file_exists($archive)) {
            throw new RuntimeException('Ya existe una copia con ese nombre.');
        }

        $partial = tempnam(dirname($archive), '.partepro-');
        $zip = new ZipArchive;
        if ($partial === false || $zip->open($partial, ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('No se pudo crear la copia temporal.');
        }

        $manifest = [
            'format' => 1,
            'created_at' => gmdate(DATE_ATOM),
            'database' => fileInfoForArchive($sql),
            'objects' => [],
        ];
        if (! $zip->addFile($sql, 'database.sql.gz')) {
            throw new RuntimeException('No se pudo incluir el volcado.');
        }

        foreach (inventory()->fetchAll(PDO::FETCH_COLUMN) as $key) {
            $entry = objectEntry($key);
            $file = $workspace.'/'.basename($entry);
            // El volcado marca la versión del expediente. Si un objeto ya no se puede
            // leer, se cancela la copia completa en lugar de publicar un ZIP incompleto.
            $object = $s3->getObject(['Bucket' => $bucket, 'Key' => $key, 'SaveAs' => $file]);
            $manifest['objects'][] = fileInfoForArchive($file) + [
                'key' => $key,
                'content_type' => $object['ContentType'] ?? 'application/octet-stream',
                'version_id' => $object['VersionId'] ?? null,
            ];
            if (! $zip->addFile($file, $entry)) {
                throw new RuntimeException('No se pudo incluir un archivo de S3.');
            }
        }

        if (! $zip->addFromString('manifest.json', json_encode($manifest, JSON_THROW_ON_ERROR))
            || ! $zip->close() || ! rename($partial, $archive)) {
            throw new RuntimeException('No se pudo publicar la copia completa.');
        }

        return count($manifest['objects']);
    } finally {
        unset($zip);
        if (is_string($partial) && is_file($partial)) {
            unlink($partial);
        }
        fclose($lock);
        unlink($archive.'.lock');
    }
}

function verifyEntry(ZipArchive $zip, string $entry, string $path, array $expected): void
{
    $stream = $zip->getStream($entry);
    if ($stream === false) {
        throw new RuntimeException("Falta {$entry} en la copia.");
    }
    try {
        if (file_put_contents($path, $stream) === false) {
            throw new RuntimeException("No se pudo verificar {$entry}.");
        }
    } finally {
        fclose($stream);
    }

    $actual = fileInfoForArchive($path);
    if ($actual['sha256'] !== ($expected['sha256'] ?? null) || $actual['bytes'] !== ($expected['bytes'] ?? null)) {
        throw new RuntimeException("El archivo {$entry} no coincide con el manifiesto.");
    }
}

function restoreArchive(S3Client $s3, string $bucket, string $archive, string $sql, string $workspace): int
{
    if (file_exists($sql)) {
        throw new RuntimeException('Ya existe el archivo de salida del volcado.');
    }

    $zip = new ZipArchive;
    if ($zip->open($archive, ZipArchive::RDONLY | ZipArchive::CHECKCONS) !== true) {
        throw new RuntimeException('No se pudo leer la copia.');
    }
    try {
        $manifest = json_decode($zip->getFromName('manifest.json') ?: '', true, flags: JSON_THROW_ON_ERROR);
        if (($manifest['format'] ?? null) !== 1 || ! is_array($manifest['objects'] ?? null)
            || $zip->numFiles !== count($manifest['objects']) + 2) {
            throw new RuntimeException('El manifiesto de la copia no es válido.');
        }

        verifyEntry($zip, 'database.sql.gz', $workspace.'/database.sql.gz', $manifest['database']);

        $objects = [];
        foreach ($manifest['objects'] as $object) {
            $entry = objectEntry($object['key']);
            if (isset($objects[$entry])) {
                throw new RuntimeException('La copia contiene una clave repetida.');
            }
            verifyEntry($zip, $entry, $workspace.'/'.basename($entry), $object);
            $objects[$entry] = $object;
        }
    } finally {
        $zip->close();
    }

    if ($s3->listObjectsV2(['Bucket' => $bucket, 'MaxKeys' => 1])['KeyCount'] !== 0) {
        throw new RuntimeException('El bucket de restauración debe estar vacío.');
    }

    foreach ($objects as $entry => $object) {
        $s3->putObject([
            'Bucket' => $bucket,
            'Key' => $object['key'],
            'SourceFile' => $workspace.'/'.basename($entry),
            'ContentType' => $object['content_type'],
            'IfNoneMatch' => '*',
        ]);
    }

    $target = fopen($sql, 'xb');
    if ($target === false) {
        throw new RuntimeException('No se pudo crear el volcado de salida.');
    }
    $source = fopen($workspace.'/database.sql.gz', 'rb');
    $complete = false;
    try {
        if (stream_copy_to_stream($source, $target) !== $manifest['database']['bytes']) {
            throw new RuntimeException('No se pudo escribir el volcado completo.');
        }
        $complete = true;
    } finally {
        fclose($source);
        fclose($target);
        if (! $complete) {
            unlink($sql);
        }
    }

    return count($objects);
}

if ($argc !== 4 || ! in_array($argv[1], ['pack', 'restore'], true)) {
    fwrite(STDERR, "Uso: php archive.php pack|restore archivo.zip volcado.sql.gz\n");
    exit(1);
}

umask(0077);
$workspace = sys_get_temp_dir().'/partepro-archive-'.bin2hex(random_bytes(8));
if (! mkdir($workspace, 0700)) {
    exit(1);
}

try {
    $settings = [
        'region' => getenv('ARCHIVE_S3_REGION') ?: 'eu-north-1',
        'version' => 'latest',
    ];
    $endpoint = getenv('ARCHIVE_S3_ENDPOINT');
    if ($endpoint !== false && $endpoint !== '') {
        $settings['endpoint'] = $endpoint;
        $settings['use_path_style_endpoint'] = true;
        $settings['credentials'] = ['key' => variable('ARCHIVE_S3_KEY'), 'secret' => variable('ARCHIVE_S3_SECRET')];
    }
    $s3 = new S3Client($settings);
    $bucket = variable('ARCHIVE_S3_BUCKET');
    $count = $argv[1] === 'pack'
        ? packArchive($s3, $bucket, $argv[2], $argv[3], $workspace)
        : restoreArchive($s3, $bucket, $argv[2], $argv[3], $workspace);
    echo "{$count} objetos verificados.\n";
} catch (Aws\Exception\AwsException $exception) {
    fwrite(STDERR, 'S3 interrumpió la operación: '.($exception->getAwsErrorCode() ?? 'error de conexión').".\n");
    $failed = true;
} catch (Throwable $exception) {
    fwrite(STDERR, $exception->getMessage()."\n");
    $failed = true;
} finally {
    foreach (glob($workspace.'/*') as $file) {
        unlink($file);
    }
    rmdir($workspace);
}

exit(isset($failed) ? 1 : 0);
