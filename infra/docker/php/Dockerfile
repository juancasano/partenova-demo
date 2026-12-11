FROM php:8.4-fpm AS development

RUN --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    apt-get update \
    && apt-get install -y --no-install-recommends \
        libfreetype6-dev libicu-dev libjpeg62-turbo-dev libpng-dev libwebp-dev libzip-dev unzip \
    && docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp \
    && docker-php-ext-install -j"$(nproc)" pdo_mysql gd zip bcmath intl exif

COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
COPY infra/docker/php/uploads.ini /usr/local/etc/php/conf.d/uploads.ini

WORKDIR /var/www/html

RUN mkdir -p bootstrap/cache storage/app/private storage/app/public \
    storage/framework/cache/data storage/framework/sessions storage/framework/views \
    storage/logs vendor \
    && chown -R www-data:www-data bootstrap/cache storage vendor

FROM development AS production

RUN cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY infra/docker/php/production.conf /usr/local/etc/php-fpm.d/zz-partepro.conf

COPY backend/artisan backend/composer.json backend/composer.lock ./
COPY backend/app ./app
COPY backend/bootstrap ./bootstrap
COPY backend/config ./config
COPY backend/database ./database
COPY backend/lang ./lang
COPY backend/public ./public
COPY backend/resources ./resources
COPY backend/routes ./routes

RUN composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-progress \
    && chown -R www-data:www-data bootstrap/cache storage
