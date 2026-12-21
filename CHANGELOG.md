# Changelog

## [0.4.0](https://github.com/oddknack/game-ui-compiler/releases/tag/v0.4.0) · 2026-12-21

- Batch builds no longer emit a navigation page or layer inspector. Read `bundle.json` and each screen’s `agent.json` instead. Chromium uses `preview.html` for automated rendering, input and QA.

## [0.3.0](https://github.com/oddknack/game-ui-compiler/releases/tag/v0.3.0) · 2026-12-21

- Move builds, tests and packaging to Bun 1.5.0+.
- Separate layout contracts, asset processing, compilation, preview, export and repair workflows. Keep file helpers independent of planning and validate QA evidence separately.

## [0.2.0](https://github.com/oddknack/game-ui-compiler/releases/tag/v0.2.0) · 2026-12-19

- Compile multi-screen projects and verify adapter repairs against frozen full-frame references with Game UI QA v0.6.0.
- Slice transparent grids, preassemble high-resolution nine-slice panels, emit a browser runtime and freeze viewport-specific game QA suites.
- Add batch planning, shared art job ownership, state variants, layer inspection, lossless sprite sheets, standalone unpacking and a QA suite export.
- Carry text overflow constraints and measured pixel excess across the compiler and QA boundary.
- Export QA rules and measured DOM data. Support embedded WOFF2 faces, type expectations, local detail regions and reserved space.
- Compile version 1 layouts into wireframes, provider jobs, HTML, PNG and Game UI QA contracts.
- Validate nested geometry, asset transparency, rendered bounds and button hits.
