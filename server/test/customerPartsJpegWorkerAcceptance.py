"""Explicit Linux acceptance suite; run with the candidate deployment interpreter."""
import io
import os
from pathlib import Path
import random
import subprocess
import sys
import unittest
from PIL import Image

WORKER = Path(__file__).resolve().parents[1] / 'src/services/customerPartsJpegWorker.py'
MAX_OUTPUT = 1_400_000
MARKER = b'TRAKSOS_PRIVATE_FIXTURE_20261204'


def encoded(image, fmt='JPEG', **options):
    stream = io.BytesIO()
    image.save(stream, format=fmt, **options)
    return stream.getvalue()


def noise(width, height):
    return Image.frombytes('RGB', (width, height), random.Random(731).randbytes(width * height * 3))


def invoke(payload):
    return subprocess.run(
        [sys.executable, '-I', '-B', str(WORKER)], input=payload,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        cwd='/', env={'LANG': 'C', 'LC_ALL': 'C'}, timeout=10, check=False,
    )


class CustomerPartsJpegWorkerAcceptance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if sys.platform != 'linux':
            raise RuntimeError('Linux worker acceptance must run on Linux')
        cls.normal = encoded(noise(320, 240), quality=90)

    def accepted(self, payload):
        result = invoke(payload)
        self.assertEqual(result.returncode, 0, 'worker rejected valid fixture')
        self.assertEqual(result.stderr, b'')
        self.assertTrue(1000 <= len(result.stdout) <= MAX_OUTPUT)
        self.assertTrue(result.stdout.startswith(b'\xff\xd8\xff'))
        self.assertTrue(result.stdout.endswith(b'\xff\xd9'))
        with Image.open(io.BytesIO(result.stdout), formats=['JPEG']) as image:
            image.load()
            self.assertEqual(image.mode, 'RGB')
            self.assertLessEqual(max(image.size), 1600)
            self.assertEqual(len(image.getexif()), 0)
            self.assertNotIn('icc_profile', image.info)
            self.assertNotIn('comment', image.info)
            return image.copy(), result.stdout

    def rejected(self, payload):
        result = invoke(payload)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, b'')
        self.assertEqual(result.stderr, b'')

    def test_normal_jpeg(self):
        image, _ = self.accepted(self.normal)
        self.assertEqual(image.size, (320, 240))

    def test_resize_high_detail(self):
        image, _ = self.accepted(encoded(noise(2400, 1800), quality=90))
        self.assertEqual(image.size, (1600, 1200))

    def test_orientation_and_metadata(self):
        source = Image.new('RGB', (400, 200), 'blue')
        source.paste('red', (0, 0, 200, 200))
        exif = Image.Exif()
        exif[274] = 6
        exif[270] = MARKER.decode('ascii')
        data = encoded(source, exif=exif, icc_profile=MARKER, comment=MARKER)
        image, output = self.accepted(data)
        self.assertEqual(image.size, (200, 400))
        self.assertNotIn(MARKER, output)
        top, bottom = image.getpixel((100, 50)), image.getpixel((100, 350))
        self.assertGreater(top[0], top[2])
        self.assertGreater(bottom[2], bottom[0])

    def test_trailing_payload_not_retained(self):
        _, output = self.accepted(self.normal + MARKER)
        self.assertNotIn(MARKER, output)

    def test_grayscale_and_cmyk_normalized(self):
        for mode in ('L', 'CMYK'):
            with self.subTest(mode=mode):
                image, _ = self.accepted(encoded(noise(320, 240).convert(mode)))
                self.assertEqual(image.size, (320, 240))

    def test_progressive_jpeg_reencoded(self):
        _, output = self.accepted(encoded(noise(320, 240), progressive=True))
        with Image.open(io.BytesIO(output)) as image:
            self.assertFalse(image.info.get('progressive', False))

    def test_non_jpeg_rejected(self):
        self.rejected(encoded(noise(120, 120), fmt='PNG'))

    def test_corrupt_and_truncated_rejected(self):
        self.rejected(b'\xff\xd8\xff' + b'x' * 2000)
        self.rejected(self.normal[:len(self.normal) // 2])

    def test_input_bounds(self):
        self.rejected(b'x' * 999)
        self.rejected(b'x' * 8_000_001)

    def test_pixel_limit(self):
        self.rejected(encoded(Image.new('RGB', (4000, 3100), 'white')))


if __name__ == '__main__':
    unittest.main(verbosity=2)
