# Game UI Compiler

[简体中文](README.zh-CN.md) · [Agent guide](AGENTS.md) · [CI](https://github.com/oddknack/game-ui-compiler/actions)

Define geometry **before** requesting art. Compile a screen to a wireframe, isolated art jobs, a portable interactive HTML preview, a PNG and a [Game UI QA](https://github.com/oddknack/game-ui-qa) layout. Runs locally. Only the optional generator needs a provider.

## Try it

Use Node 22.13+ or 24 with pnpm 11.5.1. On Linux add `--with-deps` to the browser install if needed.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install --only-shell chromium
pnpm build
pnpm demo
pnpm verify
```

Open `runs/demo/preview.html` and press Launch. Listen for `document.addEventListener('ui-action', e => console.log(e.detail.id))` to connect your game. The preview emits events and has no gameplay logic.

## Author a screen

Copy [screen.json](examples/screen.json) into a dedicated project directory. Store PNG, JPEG and WebP inputs under its sibling `assets/`. Use simple filenames without directories. Run `pnpm ui schema > screen.schema.json` for the structural JSON Schema. Planning also checks geometry, IDs and references.

- Set version 1, id, designSize [width, height], background (#RRGGBB or #RRGGBBAA), assets and elements. Optional style text prefixes every generation prompt.
- Each element has an id, role and box [left, top, width, height] in design pixels. A parent must appear first. Child positions are relative to its top left. Groups are flattened, with global z order and document order for ties. No inherited clipping or transforms. IDs start with a letter, followed by letters, digits, hyphens or underscores.
- Use asset to reference a declared asset id. Use fit contain (default) or cover, or slice [top, right, bottom, left] for nine-slice edges in source and design pixels. Circle requires a square box and clips the background. A square box cannot prove internal artwork is circular.
- Use fill, radius, text, fontSize, color, stroke, strokeWidth and shadow for decoration. Fonts are system dependent. Text is single line. Use role button and action for click targets. Keep hit targets large at the smallest viewport.
- The entire stage scales uniformly and centers with letterboxing. Allow space for device insets in your host. Compare screenshots with the same fonts, OS, browser and viewport.

```sh
pnpm ui plan examples/screen.json runs/demo
pnpm ui build examples/screen.json runs/demo
```

Plan writes wireframe.svg, assets.json, jobs/images.json, copied refs and layout.json (absolute design boxes). Build repeats planning, verifies sizes and nonempty alpha bounds, writes inspection.json and renders preview.html, preview.png and audit.json in Chromium. The audit checks bounds within one design pixel, text overflow and button center hits. Treat nonzero exit as failure even if files exist. Use a clean output directory per revision. Freeze an independently approved layout and reference screenshot for downstream acceptance.

## Check the rendered design

See [the example](examples/screen.json). Use the matching source checkout of Game UI QA with detail and typography support. Keep independently approved inputs outside the build directory. After `pnpm demo`, supply your own same-size reference as `approved.png`.

```sh
node ../game-ui-qa/dist/cli/index.js scan approved.png runs/demo/preview.png runs/check \
  runs/demo/qa.json --layout runs/demo/layout.json --dom runs/demo/dom.json
```

- Plan writes `qa.json` and `layout.json`. Build also writes `dom.json` with measured boxes and computed type. Use `audit.json` for the compiler's hit and bounds checks. For a live game, measure the game's own DOM.
- Text elements export `"noOverflow":"both"` in the QA layout. Check the measured horizontal and vertical CSS pixel excess in `dom.json`. The renderer allows one pixel of rounding.
- Set `avoidOverlapWith` to peer IDs. Touching edges are valid. A check uses the whole element unless `region` provides local [x, y, width, height] in design pixels. The compiler adds parent offsets. Set a percentage `limit` for each of `pixels`, `contour`, `font-weight` and `highlight`. Up to 256 checks fit in a plan.
- For consistent type, put a licensed WOFF2 in `assets/`, declare `"fonts":[{"id":"heading","file":"heading.woff2","weight":700}]` and add `"font":"heading"` to a text element. Each face has one weight. Explicit `fontWeight` must agree with the face. Sizes and `letterSpacing` use design pixels. The preview embeds the font. Verify glyph coverage and redistribution rights before sharing.
- Freeze approved contracts before changing the implementation. A preview compared to itself cannot establish fidelity to a separate design.

## Optional generate-image adapter

See [art.json](examples/art.json). Supply a trusted local generate.mjs compatible with the jobs CLI. Provider code and credentials are external. A fresh clone can run the demo and plan without either.

```sh
pnpm ui plan examples/art.json runs/art
pnpm ui generate examples/art.json runs/art --provider ../generate-image/generate.mjs --id moon
# Paid request, only after reviewing the plan and dry run
pnpm ui generate examples/art.json runs/art --provider ../generate-image/generate.mjs --env ../generate-image/.env --id moon --submit
pnpm ui build examples/art.json runs/art
```

Generated assets require prompt, file equal to id + .png and size [width, height] (64–3840, multiples of 16, aspect at most 3:1). Optional transparent requires visible and transparent pixels. List refs by filename under assets. Use --model to override the provider default. Generation defaults to dry-run. Submission requires one explicit ID. Retain the provider's .task.json receipt to resume with the identical command. For new art use a new ID and file. No automatic billing retries.

## Scope

This version compiles authored JSON. It does not infer a design from a screenshot, guarantee visual similarity, implement a game engine or export Godot scenes. See [contributing](CONTRIBUTING.md) and [security](SECURITY.md). MIT.
