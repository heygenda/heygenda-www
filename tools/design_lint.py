"""Design-system checks for the public website (AL1-SPEC-0014 §11.3).

- The stylesheet uses colors only through design tokens: no hex, rgb(), hsl() or named color literals and no gradients,
  except the exceptions approved in the design system's DESIGN-CHANGE-POLICY (EXCEPTIONS below).
- One font stack (the design-system family); the only web font is the self-hosted Manrope (D-046), no imports.
- The pinned token copy carries the version in design/DESIGN_SYSTEM_VERSION.
- Text and control colors meet WCAG contrast in both themes.

    python -I tools/design_lint.py            # exit 1 with a list of problems
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STYLES = ROOT / "src" / "styles.css"
DESIGN = ROOT / "design"

# Approved exceptions (design-system DESIGN-CHANGE-POLICY.md): value -> reason.
EXCEPTIONS = {"#1B1A24": "phone bezel in .device (physical device color, not UI)"}
COLOR_LITERAL = re.compile(r"#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklch|oklab|color)\(")
NAMED = re.compile(r":\s*[^;{}]*\b(white|black|red|green|blue|gray|grey|silver|purple|orange|yellow|pink|navy|teal)\b", re.I)
GRADIENT = re.compile(r"gradient\(", re.I)


def strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.S)


# The one allowed @font-face: self-hosted Manrope (D-046, design/tokens/typography.json), same origin, WOFF2.
FONT_FACE = re.compile(r'@font-face\s*\{\s*font-family:\s*"Manrope";\s*src:\s*url\("/fonts/Manrope-VariableFont_wght\.woff2"\)'
                       r'\s*format\("woff2"\);[^{}]*\}')


def violations(css: str) -> list[str]:
    """Problems in a stylesheet (tokens only, no gradients, one font stack, only the self-hosted Manrope)."""
    problems = []
    css = FONT_FACE.sub(lambda m: "\n" * m.group(0).count("\n"), strip_comments(css), count=1)
    for n, line in enumerate(css.split("\n"), 1):
        for m in COLOR_LITERAL.finditer(line):
            if m.group(0).upper() not in EXCEPTIONS:
                problems.append(f"line {n}: color literal {m.group(0)!r} (use a design token)")
        if NAMED.search(line) and "currentColor" not in line and "transparent" not in line:
            problems.append(f"line {n}: named color (use a design token)")
        if GRADIENT.search(line):
            problems.append(f"line {n}: gradient (not part of the design system, L15)")
        if re.search(r"font-family\s*:", line) and "var(--font)" not in line:
            problems.append(f"line {n}: font-family other than var(--font)")
        if "@font-face" in line or "@import" in line:
            problems.append(f"line {n}: web fonts or imports are not allowed")
    return problems


def _lum(hex_color: str) -> float:
    h = hex_color.lstrip("#")
    rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def contrast(a: str, b: str) -> float:
    la, lb = sorted((_lum(a), _lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# (foreground, background, minimum) pairs that the stylesheet relies on, per theme.
PAIRS = [("text", "page", 4.5), ("text", "surface", 4.5), ("text", "surface-subtle", 4.5), ("text", "selected", 4.5),
         ("text-muted", "page", 4.5), ("text-muted", "surface", 4.5), ("text-muted", "surface-subtle", 4.5),
         ("link", "page", 4.5), ("link", "surface", 4.5), ("link", "selected", 4.5), ("on-brand", "brand", 4.5),
         ("success", "surface", 4.5), ("success", "surface-subtle", 4.5),
         ("danger", "surface", 4.5), ("focus", "page", 3.0), ("focus", "surface", 3.0), ("focus", "surface-subtle", 3.0),
         ("border", "page", 1.0)]


def contrast_problems(colors: dict) -> list[str]:
    out = []
    c = colors["color"]
    for theme in ("light", "dark"):
        pairs = PAIRS + [("on-brand", "brand-hover", 4.5), ("wordmark-accent", "surface", 4.5),
                         ("wordmark-accent", "page", 4.5)]
        for fg, bg, minimum in pairs:
            ratio = contrast(c[fg][theme], c[bg][theme])
            if ratio < minimum:
                out.append(f"{theme}: {fg} on {bg} is {ratio:.2f}:1, needs {minimum}:1")
        for name, cat in colors["category"].items():
            if name.startswith("$"):
                continue
            pair = cat[theme]
            for fg, bg in ((pair["strong"], pair["fill"]), (c["text"][theme], pair["fill"])):
                if contrast(fg, bg) < 4.5:
                    out.append(f"{theme}: category {name} text {fg} on {bg} is {contrast(fg, bg):.2f}:1")
    return out


def pinned_problems() -> list[str]:
    version = (DESIGN / "DESIGN_SYSTEM_VERSION").read_text(encoding="utf-8").strip()
    out = []
    for name in ("colors", "typography", "spacing", "components"):
        data = json.loads((DESIGN / "tokens" / f"{name}.json").read_text(encoding="utf-8"))
        if data.get("$version") != version:
            out.append(f"design/tokens/{name}.json is {data.get('$version')}, pinned version is {version}")
    return out


def main() -> int:
    colors = json.loads((DESIGN / "tokens" / "colors.json").read_text(encoding="utf-8"))
    problems = violations(STYLES.read_text(encoding="utf-8")) + contrast_problems(colors) + pinned_problems()
    for p in problems:
        print(p)
    print("design lint: ok" if not problems else f"design lint: {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
