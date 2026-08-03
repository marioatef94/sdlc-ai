# Poimen brand assets

This directory contains the minimal raster asset set used by the generated documentation.

| File | Purpose | Canvas |
| --- | --- | --- |
| `poimen-wordmark-on-dark.png` | Header wordmark on dark surfaces | 1600 × 500 |
| `poimen-wordmark-on-light.png` | Header wordmark on light surfaces | 1600 × 500 |
| `poimen-favicon.png` | Browser favicon and compact product mark | 100 × 100 |

## Usage

- Keep filenames lowercase and kebab-case.
- Use the surface-specific wordmark; do not recolor the PNGs with CSS filters.
- Preserve the artwork's aspect ratio, clear space, and transparent background.
- Use semantic HTML text for the product name where it carries meaning. These images are decorative in the documentation header because the link already has an accessible name.
- UI actions use the shared inline-SVG icon system in `scripts/docs-lib.mjs`; raster brand files are not used as interface icons.

## Source and licensing

These files are curated exports supplied by the project owner. Editable vector source files are not included. The repository currently has no root `LICENSE` file, so a software license and any separate trademark policy should be added before public distribution. Inclusion of a brand mark does not by itself grant trademark rights.
