---
name: Jay Liu Engineering Portfolio
version: 11
updated: 2026-12-26
---

# Design intent

A personal engineering portfolio for hiring teams. The first screen should show the level of the work before anything is read: one cloud of light points over black water that takes three shapes: New Zealand's silver fern, the network Jay trained and the board Jay designed. The name is small, at the owner's request; the headline carries the first screen. The rest of the page is quiet black and silver typography so the evidence stays easy to read.

Version 10 replaced the graphite, paper and orange system. Version 11 replaces the monochrome fern and the full-width name with the three-shape stage. Both at the owner's request.

## Colour tokens

| Token | Value | Role |
| --- | --- | --- |
| Ink | `#000000` | Background. Must match the canvas, which clears to pure black |
| Paper | `#e6ebec` | Main text |
| Muted | `#9aa5a8` | Secondary text |
| Accent | `#57c7c4` | Paua blue-green: actions, status, improved results |
| Silver sheet | `#dfe5e6` | Experience section, with ink `#0a0d0e`, muted `#4c585b`, accent `#0b6a72` |

Strong colour belongs to the first screen only: paua blue-green, violet and gold in the points, and two headline highlights, `#6ff0d2` while the network shows and `#ffc27d` while the board shows.

## Typography

Archivo variable (OFL, weight and width axes), self-hosted, preloaded. Name: weight 700 at 115% width, 20-26px. Headline: weight 600 at 108%, 28-54px. Headings: weight 600 at 110%. Body: weight 400 at 100%, 16-20px. Chinese, Japanese and Korean use platform sans-serif faces with looser tracking and line height. No monospace labels, no uppercase eyebrows, no section numbers.

## The stage

`src/lib/stage.ts` is a self-contained WebGL 2 renderer without dependencies. Any prefix of the points is a valid picture. Points accumulate in a half-float buffer, grow when out of focus, and are tone-mapped. The water is a second, rippled read of the same buffer.

- **Silver fern:** each vertex walks its own random sequence of four affine maps. Six fronds form the crown.
- **Neural network:** `public/data/network.bin` holds the 43,624 trained INT8 weights of the bird-call classifier. Each weight is one line, coloured by sign, with more points for stronger weights. Neurons sit on rings, one ring per layer.
- **Circuit board:** `public/data/board.bin` holds the copper, pads and silkscreen of Voice32 Rev A from its Gerber files, with module outlines from the assembly drawing. The layers are pulled apart.

`scripts/build-stage-data.py` packs both files. Between shapes, all points pass through one twisting ribbon.

`src/components/Stage.astro` places it. The canvas is fixed behind the page at `z-index: -1`. Transparent sections show it and solid sections cover it, so **hero, about, experience and contact must not create stacking contexts or gain backgrounds**.

| Section | What the canvas shows |
| --- | --- |
| Hero | The three shapes in turn, 7.5 seconds each. Buttons choose one; a pause button stops all motion |
| About | The same points settle into an engraved portrait of Jay. The original photo is in the caption |
| Experience | Black fern on silver (difference blend). The active role lights its part of the stem |
| Contact | A koru |

The phrase in the headline that belongs to a shape lights up with it (`stage.*.mark` in the locale files must be an exact part of `heroIntro`).

Drawing stops while a solid section covers the canvas or the tab is hidden. The point count adapts to the mean frame time, from 60,000 to 800,000 (400,000 on phones).

Without WebGL 2 or JavaScript, a still image takes its place and the original photo is shown larger. With reduced motion nothing moves by itself and the buttons switch shapes at once. Print and forced colours remove it.

## Layout

Shell: 1760px at most. Gutters: 56px, 36px below 1180px, 20px below 800px. Sections separate by space and hairlines, not cards. Navigation collapses below 1000px. Case rows, the models section and the open-source list share one two-column split (0.8 / 1.2).

The Transformer animation is unchanged and now sits in Capabilities, rendered in greyscale with a CSS filter.

## Models and hardware

Charts use real values only. The receipts chart is a table with bars, starting at zero, with 95% bootstrap intervals. The speech rows contain exactly 94 and 179 lines and fill in one second, so the animation runs at the measured speed. The network image holds one pixel per weight. The board drawing comes from the design files. State what has not been done: no garden test, no boards made yet.

## Components and states

Primary button: silver pill, 50px. Text links: underlined, 44px target. Focus: 2px accent outline, 5px offset. The header turns light over the silver section. The language disclosure and mobile menu work without JavaScript.

## Rules

Use concise, technically specific copy tied to reviewed work. Keep the FNZ role and personal projects distinct. Omit personal-business branding, links and promotional text. Preserve homepage titles and legacy anchor IDs. Never present generated mockups as actual screenshots. No percentage skill bars, auto-playing media or hiring availability claims.

The four measured results are described in [positioning and evidence](docs/positioning.md).
