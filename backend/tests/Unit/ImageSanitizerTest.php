<?php

namespace Tests\Unit;

use App\Services\ImageSanitizer;
use Illuminate\Http\UploadedFile;
use PHPUnit\Framework\TestCase;

class ImageSanitizerTest extends TestCase
{
    public function test_a_jpeg_is_oriented_and_its_exif_is_removed(): void
    {
        $source = UploadedFile::fake()->image('original.jpg', 40, 20)->getContent();
        $tiff = 'II'.pack('vV', 42, 8).pack('v', 1).pack('vvVvv', 0x0112, 3, 1, 6, 0).pack('V', 0);
        $exif = "Exif\0\0".$tiff;
        $withExif = substr($source, 0, 2)."\xFF\xE1".pack('n', strlen($exif) + 2).$exif.substr($source, 2);

        $file = UploadedFile::fake()->createWithContent('portrait.jpg', $withExif);
        $result = (new ImageSanitizer)->photoJpeg($file);

        $this->assertStringNotContainsString("Exif\0\0", $result);
        $this->assertSame([20, 40, IMAGETYPE_JPEG], array_slice(getimagesizefromstring($result), 0, 3));
    }
}
