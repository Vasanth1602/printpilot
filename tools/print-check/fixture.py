"""Create or inspect the synthetic Windows PDF printer test. Requires PyMuPDF."""
from pathlib import Path
import sys
import fitz

ROOT = Path(__file__).resolve().parents[2] / "local-print-test"
SOURCE = ROOT / "input.pdf"
OUTPUT = ROOT / "result.pdf"


def create():
    ROOT.mkdir(exist_ok=True)
    doc = fitz.open()
    for number in range(1, 11):
        page = doc.new_page(width=595, height=842)
        page.insert_text((55, 90), "PRINTPILOT    /    VIRTUAL PRINT CHECK", fontsize=16)
        page.insert_text((55, 240), f"Page {number:02d}", fontsize=84)
        page.insert_text((55, 310), "A4    /    Portrait    /    Synthetic sample", fontsize=18)
        for i, color in enumerate([(1, 0, 0), (0, .65, 0), (0, 0, 1)]):
            x = 55 + i * 165
            page.draw_rect((x, 360, x + 150, 480), color=None, fill=color)
        # One black square in a unique position identifies each rasterized page.
        x = 55 + 48 * (number - 1)
        page.draw_rect((x, 590, x + 40, 660), color=None, fill=(0, 0, 0))
        page.insert_text((55, 750), "Print pages 2-4 in grayscale. Expect three A4 pages.", fontsize=15)
    doc.save(SOURCE)
    print(SOURCE)


def inspect(path, expected, gray):
    doc = fitz.open(path)
    if len(doc) != len(expected):
        raise ValueError(f"Expected {len(expected)} pages, found {len(doc)}")
    ok = True
    for page, number in zip(doc, expected):
        pix = page.get_pixmap(colorspace=fitz.csRGB)
        size = abs(pix.width - 595) <= 3 and abs(pix.height - 842) <= 3
        if not size:
            print("Expected portrait A4, received", pix.width, pix.height)
            ok = False
            continue
        markers = [i + 1 for i in range(10) if max(pix.pixel(75 + i * 48, 625)) < 75]
        patches = [pix.pixel(x, 420) for x in (130, 295, 460)]
        mode = all(max(rgb) - min(rgb) <= 5 for rgb in patches)
        visible = all(max(rgb) < 250 for rgb in patches) if gray else True
        passed = markers == [number] and mode == gray and visible
        print(f"Expected page {number}, found {markers}, A4, patches {patches}, pass={passed}")
        ok &= passed
    if not ok:
        raise SystemExit("Output did not match the expected fixture.")


if __name__ == "__main__":
    if sys.argv[1:] == ["create"]:
        create()
        inspect(SOURCE, range(1, 11), False)
    else:
        inspect(Path(sys.argv[1]) if len(sys.argv) > 1 else OUTPUT, [2, 3, 4], True)
