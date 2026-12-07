"""P11-01 candidate private JPEG worker. No files, network or metadata output."""
import io
import resource
import sys
import warnings

# Linux worker only. Fail closed if resource controls are unavailable.
resource.setrlimit(resource.RLIMIT_CPU, (4, 5))
resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024, 512 * 1024 * 1024))
resource.setrlimit(resource.RLIMIT_CORE, (0, 0))

from PIL import Image, ImageFile, ImageOps

MAX_INPUT = 8_000_000
MAX_OUTPUT = 1_400_000
MAX_PIXELS = 12_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS
ImageFile.LOAD_TRUNCATED_IMAGES = False
warnings.simplefilter("error", Image.DecompressionBombWarning)

def run():
    data = sys.stdin.buffer.read(MAX_INPUT + 1)
    if not 1000 <= len(data) <= MAX_INPUT:
        raise ValueError("input size")
    # Only JPEG is supported. Never choose a decoder from a client MIME string.
    with Image.open(io.BytesIO(data), formats=["JPEG"]) as source:
        if source.format != "JPEG" or getattr(source, "n_frames", 1) != 1:
            raise ValueError("format")
        w, h = source.size
        if w < 1 or h < 1 or w * h > MAX_PIXELS:
            raise ValueError("dimensions")
        source.load()
        upright = ImageOps.exif_transpose(source)
        rgb = upright.convert("RGB")
        rgb.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
        # Fresh pixel-only image: do not copy source.info, EXIF, ICC or comments.
        clean = Image.new("RGB", rgb.size)
        clean.paste(rgb)
        for quality in (85, 72, 60, 48):
            output = io.BytesIO()
            clean.save(output, format="JPEG", quality=quality, optimize=False,
                       progressive=False, subsampling=2)
            result = output.getvalue()
            if 1000 <= len(result) <= MAX_OUTPUT:
                sys.stdout.buffer.write(result)
                return
    raise ValueError("output size")

if __name__ == "__main__":
    try:
        run()
    except Exception:
        # No diagnostic containing image data or paths to the API log.
        sys.exit(2)
