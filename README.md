# It was already like this

[![make.fun](https://make.fun/badge/competition/u-bryanphan-deny-everything-the-golden-retriever-sofa-a1738a9f)](https://make.fun/c/u-bryanphan-deny-everything-the-golden-retriever-sofa-a1738a9f)
[![make.fun entry](https://make.fun/badge/entry/u-bryanphan-deny-everything-the-golden-retriever-sofa-a1738a9f)](https://make.fun/c/u-bryanphan-deny-everything-the-golden-retriever-sofa-a1738a9f)

Entry for the make.fun competition
[Deny Everything: The Golden Retriever Sofa Cushion Contest](https://make.fun/c/u-bryanphan-deny-everything-the-golden-retriever-sofa-a1738a9f):
one editorial cartoon of a golden retriever sitting proudly in the fluff of an
exploded sofa cushion, denying everything — speech bubble included.

## How it works

`main.ts` is a dependency-free Node program. It rasterizes the scene with
signed-distance shapes (ellipses, rounded rectangles, capsules, polygons)
with analytic anti-aliasing into an RGBA buffer, then encodes a PNG by hand
(CRC32 + zlib deflate level 9). A fixed-seed RNG scatters the stray fluff
tufts, so every run produces the identical image:

- warm cream wall, crooked picture frame knocked askew, wood floor, rust rug
- deep teal sofa with the centre cushion blown apart: torn fabric flaps,
  split cushion halves with jagged cream lining, dangling stuffing strands
- golden retriever dead centre in the fluff crater — fluff wig on its head,
  fluff on its nose, shoulder and paws, red collar with a gold tag
- the denial face: half-lidded eyes with pupils slid sideways, raised
  innocent brows, flat mouth with one upturned smirk end, pink blush
- hand-lettered stroke-font speech bubble: "IT WAS ALREADY LIKE THIS."

## Run

```sh
MAKEFUN_OUTPUT_DIR=/output node main.ts   # writes /output/entry.png
```

Node 22.18+ runs the TypeScript directly; no dependencies to install.

## Verification

- Output: `entry.png`, 1024x1024 PNG, 154,565 bytes (gate: <=1024x1024, <=1 MiB)
- Determinism: two consecutive runs are byte-identical,
  sha256 `16b1d4d712b5a08384d09a9c10d47dac7e427c2eaf3075fc6fdf973ed527e5b1`
- Previewed and refined over three rounds (speech-bubble fit, cushion
  explosion readability, expression) before submitting.
