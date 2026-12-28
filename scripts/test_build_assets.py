import io
from pathlib import Path
import sys
import unittest

from PIL import Image, PngImagePlugin

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_assets import strip_png_metadata


class StripPngMetadataTests(unittest.TestCase):
    def test_removes_metadata_without_changing_pixels(self):
        image = Image.new('RGBA', (2, 1))
        image.putdata([(255, 0, 0, 255), (0, 128, 255, 80)])
        text = PngImagePlugin.PngInfo()
        text.add_text('Author', 'example')
        exif = Image.Exif()
        exif[315] = 'example'
        source = io.BytesIO()
        image.save(source, format='PNG', pnginfo=text, exif=exif)

        result = Image.open(io.BytesIO(strip_png_metadata(source.getvalue())))
        self.assertEqual(list(result.getdata()), list(image.getdata()))
        self.assertNotIn('Author', result.info)
        self.assertFalse(result.getexif())

    def test_preserves_animated_frames(self):
        first = Image.new('RGBA', (1, 1), 'red')
        second = Image.new('RGBA', (1, 1), 'blue')
        text = PngImagePlugin.PngInfo()
        text.add_text('Author', 'example')
        source = io.BytesIO()
        first.save(source, format='PNG', save_all=True, append_images=[second],
                   duration=[120, 240], loop=0, pnginfo=text)

        result = Image.open(io.BytesIO(strip_png_metadata(source.getvalue())))
        self.assertEqual(result.n_frames, 2)
        self.assertEqual(result.getpixel((0, 0)), (255, 0, 0, 255))
        self.assertEqual(result.info['duration'], 120)
        result.seek(1)
        self.assertEqual(result.getpixel((0, 0)), (0, 0, 255, 255))
        self.assertEqual(result.info['duration'], 240)
        self.assertNotIn('Author', result.info)

    def test_archive_urls_have_no_access_tokens(self):
        data = (Path(__file__).resolve().parent.parent / 'default-data.js').read_text(encoding='utf-8')
        self.assertNotRegex(data, r'https://(?:cdn\.discordapp\.com|media\.discordapp\.net)/attachments/[^"\\\s]*\?')

    def test_released_emoji_have_no_private_metadata(self):
        root = Path(__file__).resolve().parent.parent / 'assets' / 'emoji'
        private_keys = {'exif', 'xmp', 'XML:com.adobe.xmp', 'comment', 'Comment',
                        'Software', 'date:create', 'date:modify', 'Creation Time',
                        'Raw profile type exif'}
        for path in root.glob('*.png'):
            with self.subTest(path=path.name), Image.open(path) as image:
                self.assertFalse(private_keys.intersection(image.info))

    def test_rejects_invalid_or_truncated_png(self):
        with self.assertRaises(ValueError):
            strip_png_metadata(b'not a png')
        with self.assertRaises(ValueError):
            strip_png_metadata(b'\x89PNG\r\n\x1a\n')
        valid = io.BytesIO()
        Image.new('RGB', (1, 1)).save(valid, format='PNG')
        with self.assertRaises(ValueError):
            strip_png_metadata(valid.getvalue()[:-1])


if __name__ == '__main__':
    unittest.main()
