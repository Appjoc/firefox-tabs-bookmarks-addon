#!/usr/bin/env python3
"""Generate crisp anti-aliased PNG icons matching icons/icon.svg using stdlib only."""

from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "icons"
SIZES = [16, 32, 48, 96, 128]


def blend(dst, src):
    sr, sg, sb, sa = src
    if sa <= 0:
        return dst
    if sa >= 255:
        return src
    dr, dg, db, da = dst
    af = sa / 255.0
    inv = 1.0 - af
    out_a = sa + da * inv
    if out_a <= 0:
        return (0, 0, 0, 0)
    r = int(round((sr * af + dr * (da / 255.0) * inv) / (out_a / 255.0)))
    g = int(round((sg * af + dg * (da / 255.0) * inv) / (out_a / 255.0)))
    b = int(round((sb * af + db * (da / 255.0) * inv) / (out_a / 255.0)))
    return (
        max(0, min(255, r)),
        max(0, min(255, g)),
        max(0, min(255, b)),
        max(0, min(255, int(round(out_a)))),
    )


def in_rounded_rect(x, y, rx0, ry0, rx1, ry1, radius):
    if x < rx0 or x > rx1 or y < ry0 or y > ry1:
        return False
    cx = max(rx0 + radius, min(x, rx1 - radius))
    cy = max(ry0 + radius, min(y, ry1 - radius))
    dx = x - cx
    dy = y - cy
    return dx * dx + dy * dy <= radius * radius


def sample_pixel(nx, ny):
    """Evaluate icon color at normalized coordinates nx, ny in [0, 64]."""
    color = (0, 0, 0, 0)

    # Outer blue rounded card: x=6..58, y=10..54, rx=10
    if in_rounded_rect(nx, ny, 6.0, 10.0, 58.0, 54.0, 10.0):
        t = max(0.0, min(1.0, ((nx - 6.0) / 52.0 + (ny - 10.0) / 44.0) * 0.5))
        r = int(round(37 + (29 - 37) * t))
        g = int(round(99 + (78 - 99) * t))
        b = int(round(235 + (216 - 235) * t))
        color = (r, g, b, 255)

        # Inner card body: x=12..52, y=22..48, bottom radius 4
        if in_rounded_rect(nx, ny, 12.0, 18.0, 52.0, 48.0, 4.0) and ny >= 22.0:
            color = blend(color, (255, 255, 255, 48))

        # Active tab top shape: x=12..38, y=16..22, top rounded
        if 12.0 <= nx <= 38.0 and 16.0 <= ny <= 22.0:
            if in_rounded_rect(nx, ny, 12.0, 16.0, 38.0, 28.0, 4.5):
                color = blend(color, (255, 255, 255, 235))

        # Subtle content lines inside card
        if in_rounded_rect(nx, ny, 17.0, 29.0, 31.0, 32.5, 1.75):
            color = blend(color, (255, 255, 255, 230))
        if in_rounded_rect(nx, ny, 17.0, 36.5, 39.0, 40.0, 1.75):
            color = blend(color, (255, 255, 255, 165))

    # Bookmark ribbon with white outline:
    # Inner shape: x=36..52, y=12..42 with bottom notch at x=44, y=36.5
    def in_ribbon(x, y, pad=0.0):
        x0, x1 = 36.0 - pad, 52.0 + pad
        y0 = 12.0 - pad
        if not (x0 <= x <= x1 and y >= y0):
            return False
        if y <= 14.0:
            return in_rounded_rect(x, y, x0, y0, x1, 20.0, 2.0 + pad)
        # Bottom V-notch: left peak (36, 42), center (44, 36.5), right peak (52, 42)
        dist_from_mid = abs(x - 44.0)
        y_bottom = 36.5 + (42.0 - 36.5) * (dist_from_mid / 8.0) + pad * 1.25
        return y <= y_bottom

    if in_ribbon(nx, ny, pad=1.8):
        color = blend(color, (255, 255, 255, 255))
    if in_ribbon(nx, ny, pad=0.0):
        t = max(0.0, min(1.0, (ny - 12.0) / 30.0))
        rr = int(round(251 + (245 - 251) * t))
        rg = int(round(191 + (158 - 191) * t))
        rb = int(round(36 + (11 - 36) * t))
        color = (rr, rg, rb, 255)

    return color


def encode_png(width, height, rgba_rows):
    def chunk(tag, data):
        return (
            struct.pack("!I", len(data))
            + tag
            + data
            + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw = bytearray()
    for row in rgba_rows:
        raw.append(0)  # filter type 0
        raw.extend(row)

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", idat)
        + chunk(b"IEND", b"")
    )


def render_icon(size, ss=4):
    rows = []
    inv_ss2 = 1.0 / (ss * ss)
    for py in range(size):
        row = bytearray()
        for px in range(size):
            ar = ag = ab = aa = 0.0
            for sy in range(ss):
                for sx in range(ss):
                    nx = ((px + (sx + 0.5) / ss) / size) * 64.0
                    ny = ((py + (sy + 0.5) / ss) / size) * 64.0
                    r, g, b, a = sample_pixel(nx, ny)
                    af = a / 255.0
                    ar += r * af
                    ag += g * af
                    ab += b * af
                    aa += a
            aa_avg = aa * inv_ss2
            if aa_avg > 0.5:
                alpha_f = aa_avg / 255.0
                r_out = max(0, min(255, int(round((ar * inv_ss2) / alpha_f))))
                g_out = max(0, min(255, int(round((ag * inv_ss2) / alpha_f))))
                b_out = max(0, min(255, int(round((ab * inv_ss2) / alpha_f))))
                a_out = max(0, min(255, int(round(aa_avg))))
            else:
                r_out = g_out = b_out = a_out = 0
            row.extend((r_out, g_out, b_out, a_out))
        rows.append(bytes(row))
    return encode_png(size, size, rows)


def main():
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        out_path = ICONS_DIR / f"icon-{size}.png"
        out_path.write_bytes(render_icon(size, ss=4))
        print(f"Generated {out_path.relative_to(ROOT)} ({size}x{size})")


if __name__ == "__main__":
    main()
