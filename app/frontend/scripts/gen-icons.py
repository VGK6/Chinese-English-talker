"""Generate placeholder PWA icons (solid primary + white disc), no external deps."""
import struct
import zlib


def make_png(path: str, size: int) -> None:
    W = H = size
    cx = cy = (size - 1) / 2
    outer = size * 0.30
    inner = size * 0.22
    rows = []
    for y in range(H):
        row = bytearray([0])
        for x in range(W):
            dx, dy = x - cx, y - cy
            d2 = dx * dx + dy * dy
            if d2 <= inner * inner:
                px = (255, 255, 255, 255)  # white disc
            else:
                px = (91, 141, 239, 255)  # primary
            row += bytes(px)
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(typ: bytes, data: bytes) -> bytes:
        c = struct.pack(">I", len(data)) + typ + data
        return c + struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


make_png("public/icons/icon-192.png", 192)
make_png("public/icons/icon-512.png", 512)
print("icons generated: 192, 512")
