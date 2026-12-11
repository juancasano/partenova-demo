<?php

namespace App\Services;

use GdImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Validation\ValidationException;

class ImageSanitizer
{
    public const MAX_SIGNATURE_BYTES = 512_000;

    public function logoPng(UploadedFile $file): string
    {
        return $this->sanitize($file->getContent(), 'logo', true);
    }

    public function photoJpeg(UploadedFile $file): string
    {
        $orientation = 1;

        if ($file->getMimeType() === 'image/jpeg') {
            $exif = @exif_read_data($file->getPathname(), 'IFD0', true);
            $orientation = (int) ($exif['IFD0']['Orientation'] ?? 1);
        }

        return $this->sanitize($file->getContent(), 'photo', false, $orientation);
    }

    public function signaturePng(string $contents): string
    {
        return $this->sanitize($contents, 'signature', true);
    }

    private function sanitize(string $input, string $field, bool $png, int $orientation = 1): string
    {
        $dimensions = @getimagesizefromstring($input);

        if ($dimensions === false || $dimensions[0] * $dimensions[1] > 16_000_000
            || ($field === 'signature' && ($dimensions[2] !== IMAGETYPE_PNG || strlen($input) > self::MAX_SIGNATURE_BYTES))) {
            throw $this->invalidImage($field);
        }

        $original = @imagecreatefromstring($input);

        if ($original === false) {
            throw $this->invalidImage($field);
        }

        $original = $this->orient($original, $orientation);
        $width = imagesx($original);
        $height = imagesy($original);
        $scale = min(1, 1600 / max($width, $height));
        $targetWidth = max(1, (int) round($width * $scale));
        $targetHeight = max(1, (int) round($height * $scale));

        $canvas = imagecreatetruecolor($targetWidth, $targetHeight);

        if ($png) {
            imagealphablending($canvas, false);
            imagesavealpha($canvas, true);
        } else {
            imagefill($canvas, 0, 0, imagecolorallocate($canvas, 255, 255, 255));
        }

        imagecopyresampled($canvas, $original, 0, 0, 0, 0, $targetWidth, $targetHeight, $width, $height);

        ob_start();

        try {
            $encoded = $png ? imagepng($canvas, null, 9) : imagejpeg($canvas, null, 80);
            $contents = (string) ob_get_contents();
        } finally {
            ob_end_clean();
        }

        if (! $encoded || $contents === '' || ($field === 'signature' && strlen($contents) > self::MAX_SIGNATURE_BYTES)) {
            throw $this->invalidImage($field);
        }

        return $contents;
    }

    private function orient(GdImage $image, int $orientation): GdImage
    {
        if (in_array($orientation, [2, 5, 7], true)) {
            imageflip($image, IMG_FLIP_HORIZONTAL);
        } elseif ($orientation === 4) {
            imageflip($image, IMG_FLIP_VERTICAL);
        }

        $angle = match ($orientation) {
            3 => 180,
            5, 8 => 90,
            6, 7 => -90,
            default => 0,
        };

        return $angle === 0 ? $image : (imagerotate($image, $angle, 0) ?: throw $this->invalidImage('photo'));
    }

    private function invalidImage(string $field): ValidationException
    {
        return ValidationException::withMessages([$field => match ($field) {
            'logo' => 'El logotipo debe ser una imagen válida de hasta 16 megapíxeles.',
            'photo' => 'La foto debe ser una imagen válida de hasta 16 megapíxeles.',
            'signature' => 'La firma debe ser un PNG válido de hasta 500 KB.',
        }]);
    }
}
