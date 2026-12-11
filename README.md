# ParteNova

ParteNova ayuda a autónomos y gremios a preparar un presupuesto, convertirlo en un parte de trabajo y compartir un PDF con las fotos y la firma del cliente. Se puede instalar desde el navegador y tiene una versión para Android.

**[Probar ParteNova en el navegador](https://juancasano.github.io/partenova.html)**. Pulsa **Abrir la aplicación** y luego **Crear cuenta** para probarla sin instalar nada.

La web usa **Angular**, la app Android **Capacitor** y la API **Laravel y MariaDB**. La demo local se ejecuta con **Docker Compose** y usa LocalStack para guardar los documentos con enlaces temporales de descarga.

[Arrancar la demo local](#demo-local) · [Ver las pruebas en GitHub Actions](https://github.com/juancasano/partenova-demo/actions/workflows/ci.yml) · [Compilar para Android](#android) · [Despliegue en AWS](#despliegue-en-aws)

![Parte firmado con foto, desglose de importes y firma de prueba](docs/capturas/parte-firmado.png)

## Demo local

Requisitos para la web: Docker Desktop con Compose, Node.js 26 y npm. Desde la raíz del proyecto, en PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose build api
docker compose run --rm --no-deps api composer install
docker compose run --rm --no-deps api php artisan key:generate --show
```

En el primer arranque, guarda la clave generada en `APP_KEY` del archivo `.env`. Desde la raíz del proyecto, ejecuta:

```powershell
docker compose up -d --wait
docker compose exec -T api php artisan migrate
docker compose exec -T api php artisan migrate:status --pending=1
if ($LASTEXITCODE -ne 0) { throw 'Revisa las migraciones de ParteNova antes de iniciar la demo.' }
docker compose exec -T api php artisan db:seed --class=DemoSeeder
curl.exe -f http://localhost:8080/api/v1/health
Set-Location frontend
npm ci
npm start
```

Repite `docker compose exec -T api php artisan migrate:status --pending=1` antes de usar una demo local que ya estaba en marcha. El comando devuelve un código de salida distinto de cero si hay migraciones pendientes o falta la tabla que las registra. `/api/v1/health` comprueba la conexión a MariaDB y el acceso a S3.

Abre [ParteNova en localhost](http://localhost:4200). La cuenta de demostración es `demo@partenova.test` y su clave de ejemplo está definida en [DemoSeeder](backend/database/seeders/DemoSeeder.php). Encontrarás dos clientes, un presupuesto aceptado para convertir y un parte abierto para probar las fotos y la firma.

La demo usa datos ficticios y cubre el recorrido de un autónomo desde el alta del cliente hasta la entrega del parte firmado. El presupuesto desglosa los impuestos y puede convertirse en un parte. El parte reúne el trabajo realizado, las fotos y la firma del cliente en un PDF descargable.

## Arquitectura y decisiones

![Arquitectura de la demo de ParteNova en AWS, con la web y Android conectados a la API Laravel, MariaDB y un bucket privado de S3](docs/arquitectura.png)

- **Angular y Capacitor.** La web usa `/api/v1` bajo el mismo dominio. El perfil Android de desarrollo se conecta por USB con `adb reverse` para los puertos `8080` y `4566`.
- **Laravel, PHP y MariaDB.** El servidor calcula los importes en céntimos enteros. MariaDB bloquea la secuencia al asignar el número anual y las comprobaciones de propiedad acotan cada cliente, presupuesto y parte a su cuenta.
- **S3 y DomPDF.** Los archivos se guardan en un bucket privado. La app da enlaces firmados de diez minutos. Las fotos se vuelven a codificar sin EXIF y el PDF incrusta imágenes que el servidor ya ha leído de S3, con la carga remota desactivada.
- **Desarrollo y despliegue.** Docker Compose local usa LocalStack y Mailpit. PHP y MariaDB viven detrás de Nginx. El Compose de producción añade Caddy para servir la web Angular y reenviar la API con HTTPS.

LocalStack Community utiliza almacenamiento temporal. Al reiniciar el emulador puedes perder sus archivos de prueba aunque MariaDB conserve las referencias.

## Comprobaciones

```powershell
# En la raíz
docker compose exec -T api php artisan test --no-ansi

# En frontend/
npx ng test --watch=false
npx ng build
```

Laravel usa una base de datos de pruebas independiente. Las pruebas cubren autenticación, aislamiento entre cuentas, redondeos, conversión, fotos, firma y borrado de PDF antiguos.

[GitHub Actions](https://github.com/juancasano/partenova-demo/actions/workflows/ci.yml) ejecuta las suites de Laravel y Angular, recorre la demo con datos ficticios en Chromium y comprueba la compilación de Android.

Para comprobar la demo desde el navegador, entra con la cuenta de prueba y abre el presupuesto aceptado. Descarga su PDF, conviértelo en parte, añade una foto ficticia y firma. Recarga el parte y descarga el PDF firmado. Comprueba que conserva los importes del presupuesto, la foto y la firma.

En un presupuesto editable, si cambian los datos impresos o el PDF se generó antes de registrar su huella, la aplicación pide regenerarlo antes de abrirlo, compartirlo o enviarlo. Si el presupuesto está rechazado o convertido en parte, se conserva su PDF histórico. Si aún no tiene PDF, se puede generar el primero.

El Compose de producción se comprobó en local con HTTPS de Caddy y un bucket temporal de LocalStack. La prueba cubrió la PWA, el estado de MariaDB y S3, la descarga de un presupuesto y un parte firmado, y la restauración de una copia desde `backups/` en una base aislada.

## Android

Desde `frontend/`, prepara los recursos web y sincroniza Android:

```powershell
$env:NG_CLI_ANALYTICS = 'false'
$env:CAPACITOR_TELEMETRY = 'false'
$env:CAPACITOR_DEBUG = 'true'
npm ci
npm run build:mobile-dev
npm exec -- cap sync android
```

Compila con Docker, que proporciona JDK 21, SDK 36 y Build Tools 36.0.0. El volumen de Gradle conserva las dependencias. El volumen de Android conserva la clave local de depuración para instalar futuras versiones de la misma variante.

```powershell
docker build -t partepro-android-builder -f android-builder.Dockerfile .
$parteProFrontend = (Get-Location).Path
docker run --rm --mount "type=bind,source=$parteProFrontend,target=/workspace" --mount "type=volume,source=partepro-gradle-cache,target=/root/.gradle" --mount "type=volume,source=partepro-android-debug-home,target=/root/.android" partepro-android-builder bash gradlew --no-daemon :app:assembleDebug :app:testDebugUnitTest
Get-FileHash .\android\app\build\outputs\apk\debug\app-debug.apk -Algorithm SHA256
```

Con Docker Compose activo y un dispositivo autorizado por USB, conecta el móvil a la API y al almacenamiento locales:

```powershell
adb reverse tcp:8080 tcp:8080
adb reverse tcp:4566 tcp:4566
adb install -r .\android\app\build\outputs\apk\debug\app-debug.apk
```

Abre **ParteNova (pruebas)**. Usa el identificador `com.partepro.app.debug` y convive con la edición de entrega `com.partenova.app`. Para compilar los recursos móviles de entrega, define el origen HTTPS de la API antes de sincronizar Capacitor.

```powershell
$env:CAPACITOR_DEBUG = 'false'
$env:PARTEPRO_MOBILE_API_ORIGIN = 'https://partenova.example.com'
npm run build:mobile-prod
npm exec -- cap sync android
```

Gradle usa por defecto la versión `1.4` y el código `5`. Las propiedades `partenovaVersionName` y `partenovaVersionCode` permiten fijar otros valores al compilar.

## Despliegue en AWS

### Recursos y acceso

El despliegue de demostración en EC2 y S3 se verificó el **29/11/2026**. Puedes reproducir la aplicación con la demo local. Si preparas tu propio despliegue con **AWS Free Plan**, comprueba el saldo y la fecha de vencimiento del proyecto en [AWS Settings](https://settings.aws.com/projects). El ejemplo usa una EC2 `t3.micro` con Amazon Linux 2023 en modo CPU `Standard`, una IPv4 pública asociada, EBS `gp3` de 20 GiB y un bucket privado en `eu-north-1`. Configura 2 GiB de **swap** (espacio en disco que actúa como memoria adicional) y confirma su tamaño con `swapon --show`. Publica únicamente TCP 80 y 443. Para administración, limita SSH a la IP autorizada o usa EC2 Instance Connect con sus reglas de acceso. MariaDB escucha dentro de Docker.

Valida que el dominio elegido resuelva a la IPv4 de la instancia y que Caddy pueda obtener su certificado. El frontend se compila antes de transferirlo a la instancia. Así no necesita compilar Angular con la RAM de una `t3.micro`.

En una instancia nueva, comprueba que `/swapfile` esté disponible como nombre antes de preparar el swap:

```sh
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
swapon --show
```

### Bucket e IAM

Activa **Block Public Access** y usa el usuario `partepro-s3-app` con esta política, sustituyendo `NOMBRE_BUCKET` por el nombre elegido:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::NOMBRE_BUCKET"
    },
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::NOMBRE_BUCKET/*"
    }
  ]
}
```

Configura CORS para que el navegador pueda descargar archivos a través de enlaces firmados. Sustituye `https://partenova.example.com` por el origen HTTPS real:

```json
[
  {
    "AllowedMethods": ["GET"],
    "AllowedOrigins": ["https://partenova.example.com", "https://localhost", "capacitor://localhost"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["Content-Disposition"],
    "MaxAgeSeconds": 600
  }
]
```

Aplica esta regla de ciclo de vida al bucket privado de copias completas. El prefijo `historical/` corresponde a los ZIP del script de copia completa. Si usas además el volcado SQL, configura otra regla para `backups/` en su bucket.

```json
{
  "Rules": [
    {
      "ID": "retencion-backups-14-dias",
      "Status": "Enabled",
      "Filter": { "Prefix": "historical/" },
      "Expiration": { "Days": 14 }
    }
  ]
}
```

### Imágenes, arranque y comprobación

Construye las imágenes en el equipo de desarrollo. Desde la raíz:

```sh
docker build -f infra/caddy/Dockerfile -t partepro-web:production .
docker build -f infra/docker/php/Dockerfile --target production -t partepro-php:production .
docker save -o partepro-images.tar partepro-web:production partepro-php:production
```

En la instancia Linux, comprueba `docker compose version` y carga el fichero de imágenes con `docker load -i partepro-images.tar`. Copia al directorio de despliegue `compose.prod.yaml`, `infra/nginx/production.conf`, `infra/production/full-backup.sh`, `infra/backup/archive.php` y `.env.production.example`, respetando sus rutas. Crea `.env.production` a partir de la plantilla con permisos `600` y completa el dominio, una `APP_KEY` nueva, las contraseñas distintas de MariaDB y las credenciales del usuario IAM dedicado. Puedes generar la clave en el servidor con `docker run --rm --entrypoint php partepro-php:production artisan key:generate --show`. Mantén `APP_ENV=production`, `APP_DEBUG=false`, `AWS_ENDPOINT=`, `AWS_PUBLIC_ENDPOINT=` y `AWS_USE_PATH_STYLE_ENDPOINT=false`. Ajusta `CORS_ALLOWED_ORIGINS` al dominio real.

```sh
docker compose --env-file .env.production -f compose.prod.yaml config --quiet
docker compose --env-file .env.production -f compose.prod.yaml up -d --no-build --wait db
docker compose --env-file .env.production -f compose.prod.yaml run --rm --no-deps api php artisan migrate --force
docker compose --env-file .env.production -f compose.prod.yaml up -d --no-build --wait
```

Comprueba `/api/v1/health` por HTTPS. Crea un presupuesto con una cuenta de prueba, descarga su PDF, conviértelo en parte, sube una foto, fírmalo y descarga el PDF firmado. Verifica la descarga desde el navegador y la protección del bucket. Revisa la alarma de presupuesto y el consumo de créditos 48 horas después.

### Copias y salida del Free Plan

En el despliegue de demostración en AWS se probó la restauración de una **copia diaria cifrada en Amazon S3** que reúne MariaDB, los presupuestos y partes en PDF, las fotos y las firmas. El ensayo importó los datos en una base aislada y comparó las huellas de los archivos recuperados. Las copias se guardan 14 días en un bucket privado separado, al que la aplicación no tiene acceso.

El script [`full-backup.sh`](infra/production/full-backup.sh) automatiza la copia en EC2 y el ensayo de recuperación. Sigue la [guía de copia y restauración](infra/backup/README.md#copia-diaria-en-ec2) para configurar los buckets y el rol de AWS. El script independiente `infra/production/backup.sh` genera un volcado solo SQL en `s3://NOMBRE_BUCKET/backups/`.

Antes de que venza el plan, exporta un volcado de MariaDB y los objetos privados de S3, verifica que ambos se pueden leer y conserva la configuración segura para restaurarlos. Las imágenes, `compose.prod.yaml` y esos datos permiten volver a poner el servicio en marcha. Comprueba la web y la descarga de archivos desde el destino antes de retirar los recursos de AWS.

La firma de un parte genera su PDF histórico. Los borrados de objetos retirados se registran en MariaDB y se reintentan con `php artisan partepro:clean-storage`, también al terminar el backup diario. Para recuperar además los PDF, las fotos y las firmas, usa el [procedimiento de copia completa y restauración](infra/backup/README.md), verificado con MariaDB y LocalStack.

El código se publica con [licencia MIT](LICENSE).
