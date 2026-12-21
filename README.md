# Game UI Compiler

[简体中文](README.zh-CN.md) · [Agent guide](AGENTS.md) · [CI](https://github.com/oddknack/game-ui-compiler/actions)

[v0.3.0](docs/releases/v0.3.0.md) · Build from source with Bun 1.5.0+. For automated cycles, build [Game UI QA v0.7.0](https://github.com/oddknack/game-ui-qa/releases/tag/v0.7.0) alongside this checkout. [Run the offline repair demo](#restore-measure-and-repair).

Define geometry **before** requesting art. Compile a screen to a wireframe, isolated art jobs, a portable interactive HTML preview, a PNG and a [Game UI QA](https://github.com/oddknack/game-ui-qa) layout. Runs locally. Only the optional generator needs a provider.

This checkout uses Bun. For a tagged archive follow the setup instructions shipped with that version.

## Try it

Use Bun 1.5.0+. On Linux add `--with-deps` to the browser install if needed.

```sh
bun install --frozen-lockfile
bun --bun playwright install --only-shell chromium
bun run build
bun run demo
bun run verify
```

Open `runs/demo/preview.html` and press Launch. Listen for `document.addEventListener('ui-action', e => console.log(e.detail.id))` to connect your game. The preview emits events and has no gameplay logic.

## Build a screen library

Author layout and text first. Generate independent sprites and compose the final UI image from those exact inputs. [The sample project](examples/project.json) exercises two states with no provider. All batch and unpack destinations must be fresh directories. A failed build may leave diagnostics. Only consume a successful run.

```sh
bun run ui batch examples/project.json runs/plan-01 --plan-only
bun run ui batch examples/project.json runs/build-01
bun run ui unpack runs/build-01/launch/atlas/atlas.json runs/restore-01
bun run ui schema project > runs/project.schema.json
bun run ui schema atlas > runs/atlas.schema.json
```

1. List up to 100 screens under `screens`. Each `file` is a relative JSON path under the project directory. Use simple directory names. For a second state, reuse the file, give it a unique `id` and override existing text slots in `text`. Keep art in the screen file's sibling `assets/` folder.
2. Review `generation.json` before generating. Each screen gets a wireframe, an agent contract and isolated generation jobs under `source/`. For requests targeting the same file, identical prompts and parameters share an owner. The owner lists the job. Other states list it under `reuse`. Resolve conflicts before spending. Use the provider adapter below for missing inputs. Batch never submits a paid request.
3. Build packs PNG sheets and immediately slices them back into independent PNGs. The browser renders from these slices. Open `index.html`, choose **Inspect**, then select a layer to see the source sprite and its design coordinates. **Play** opens the portable interactive preview. Keep fonts and art licensed. Keep the private source directory out of public exports.
4. To hand off, copy a screen's entire `atlas/` directory including its manifest, sheets and optional WOFF2 files. Unpack needs no source project or generator. Alternatively give an implementation agent `screen.json`, `assets/`, `agent.json`, `layout.json`, `qa.json` and an independently approved reference. Use `screen.json` for recompilation.

| File               | Purpose                                                                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent.json`       | Resolved draw order, absolute box, parent-local box, text, action, hit bounds, asset usage and typography. After build, nonsliced sprites have a centered drawBox and pre-clip alphaBox at alpha ≥ 8.                                                               |
| `atlas/atlas.json` | Runtime screen and source sheet rectangles in image pixels. Each frame has an ID and an RGBA digest.                                                                                                                                                                |
| `slices.json`      | Measured checksums of extracted sprites. Pixel integrity is checked separately from art quality.                                                                                                                                                                    |
| `suite.json`       | Browser recapture manifest for Game UI QA. Serve the completed output directory on 127.0.0.1 port 4173. This checks the compiled preview against a second capture. For game acceptance supply the real app routes, selectors, saved states and approved references. |

**Coordinates.** Boxes are [left, top, width, height]. With viewport W × H and design w × h, use `s = min(W/w, H/h)`, then add the centered origin `[(W-w*s)/2, (H-h*s)/2]` to positions scaled by s. Use absolute boxes once. Clip cover images to the element and preserve corner radii. Respect nine-slice insets independently. Keep text and state separate from artwork.

**Importing sheets.** Use `schema atlas` for another producer. Include a runtime screen with one sized `<id>.png` per sprite and no prompts or references. Give each PNG sheet a filename, size and nonoverlapping frames with unique IDs and integer boxes. The importer accepts optional `rgbaSha256` values. A missing digest cannot verify prior pixel identity. Place WOFF2 files beside the manifest. Limits are 32 million pixels per sheet and 128 million per screen. PNG conversion preserves decoded sRGB RGBA samples. Browser decoding of the original JPEG or WebP may differ slightly. A flat screenshot cannot recover occluded pixels, effects or editable labels.

## Author a screen

Copy [screen.json](examples/screen.json) into a dedicated project directory. Store PNG, JPEG and WebP inputs under its sibling `assets/`. Use simple filenames without directories. Run `bun run ui schema > screen.schema.json` for the structural JSON Schema. Planning also checks geometry, IDs and references.

- Set version 1, id, designSize [width, height], background (#RRGGBB or #RRGGBBAA), assets and elements. Optional style text prefixes every generation prompt.
- Each element has an id, role and box [left, top, width, height] in design pixels. A parent must appear first. Child positions are relative to its top left. Groups are flattened, with global z order and document order for ties. No inherited clipping or transforms. IDs start with a letter, followed by letters, digits, hyphens or underscores.
- Use asset to reference a declared asset id. Use fit contain (default) or cover, or slice [top, right, bottom, left] for nine-slice edges in source and design pixels. Circle requires a square box and clips the background. A square box cannot prove internal artwork is circular.
- Use fill, radius, text, fontSize, color, stroke, strokeWidth and shadow for decoration. Fonts are system dependent. Text is single line. Use role button and action for click targets. Keep hit targets large at the smallest viewport.
- The entire stage scales uniformly and centers with letterboxing. Allow space for device insets in your host. Compare screenshots with the same fonts, OS, browser and viewport.

```sh
bun run ui plan examples/screen.json runs/demo
bun run ui build examples/screen.json runs/demo
```

Plan writes wireframe.svg, assets.json, jobs/images.json, copied refs and layout.json (absolute design boxes). Build repeats planning, verifies sizes and nonempty alpha bounds, writes inspection.json and renders preview.html, preview.png and audit.json in Chromium. The audit checks bounds within one design pixel, text overflow and button center hits. Treat nonzero exit as failure even if files exist. Use a clean output directory per revision. Freeze an independently approved layout and reference screenshot for downstream acceptance.

## Check the rendered design

See [the example](examples/screen.json). Use the matching source checkout of Game UI QA with detail and typography support. Keep independently approved inputs outside the build directory. After `bun run demo`, supply your own same-size reference as `approved.png`.

```sh
bun ../game-ui-qa/dist/cli/index.js scan approved.png runs/demo/preview.png runs/check \
  runs/demo/qa.json --layout runs/demo/layout.json --dom runs/demo/dom.json
```

- Plan writes `qa.json` and `layout.json`. Build also writes `dom.json` with measured boxes and computed type. Use `audit.json` for the compiler's hit and bounds checks. For a live game, measure the game's own DOM.
- Text elements export `"noOverflow":"both"` in the QA layout. Check the measured horizontal and vertical CSS pixel excess in `dom.json`. The renderer allows one pixel of rounding.
- Set `avoidOverlapWith` to peer IDs. Touching edges are valid. A check uses the whole element unless `region` provides local [x, y, width, height] in design pixels. The compiler adds parent offsets. Set a percentage `limit` for each of `pixels`, `contour`, `font-weight` and `highlight`. Up to 256 checks fit in a plan.
- For consistent type, put a licensed WOFF2 in `assets/`, declare `"fonts":[{"id":"heading","file":"heading.woff2","weight":700}]` and add `"font":"heading"` to a text element. Each face has one weight. Explicit `fontWeight` must agree with the face. Sizes and `letterSpacing` use design pixels. The preview embeds the font. Verify glyph coverage and redistribution rights before sharing.
- Freeze approved contracts before changing the implementation. A preview compared to itself cannot establish fidelity to a separate design.

## Optional generate-image adapter

See [art.json](examples/art.json). Supply a trusted local generate.ts compatible with the jobs CLI. Provider code and credentials are external. A fresh clone can run the demo and plan without either.

```sh
bun run ui plan examples/art.json runs/art
bun run ui generate examples/art.json runs/art --provider ../generate-image/generate.ts --id moon
# Paid request, only after reviewing the plan and dry run
bun run ui generate examples/art.json runs/art --provider ../generate-image/generate.ts --env ../generate-image/.env --id moon --submit
bun run ui build examples/art.json runs/art
```

Generated assets require prompt, file equal to id + .png and size [width, height] (64–3840, multiples of 16, aspect at most 3:1). Optional transparent requires visible and transparent pixels. List refs by filename under assets. Use --model to override the provider default. Generation defaults to dry-run. Submission requires one explicit ID. Retain the provider's .task.json receipt to resume with the identical command. For new art use a new ID and file. No automatic billing retries.

## Scope

This version compiles authored JSON. It does not infer a design from a screenshot, guarantee visual similarity, implement a game engine or export Godot scenes. See [contributing](CONTRIBUTING.md) and [security](SECURITY.md). MIT.

## From generated sheets to live UI

1. Describe a transparent grid in [slices.json](examples/slices.json). Supply your own images relative to that file. Use row-major IDs. Run `bun run ui slice slices.json cut-01` and inspect the PNGs and crop coordinates in `cut-01/slices.json`. The cutter looks for fully clear gutters within 35% of one cell of each nominal boundary, treating alpha below 8 as clear by default. Set `alpha` per sheet if needed. It trims the outer margin, keeps aspect ratio and optionally limits width. Check which drawing belongs in each slot. It cannot infer the meaning of an icon.
2. Place approved files in the screen's `assets/`. Set `slice` to source pixels in top, right, bottom, left order. Set `sliceScale` to design units per source pixel (default 1). For fixed panel sizes, `bun run ui bake screen.json fixed-01` assembles individual 2× sprites so fractional browser scaling cannot split a panel. Point the project to `fixed-01/screen.json`. Only referenced assets are copied. Store alternate-state assets with their variants. Use fresh directories for both commands.
3. Add a [target](examples/devices.json) to the project and run `bun run ui batch project.json build-01`. The compiler renders local references at DPR 1 and projects centered, uniformly scaled layout and detail boxes into each viewport. It does not visit the game. Keep the generated game-suite.json and reference files together outside the implementation directory.
4. Import the generated runtime.js, agent.json and sprites. Use trusted compiler output. Pass the correct asset URL for each id, provide any custom fonts as `uiFont_<id>` and attach accessible names, localized text, focus styles and game actions. The game owns state and input. Example integration with a positioned, padding-free host with overflow hidden and background #090919:

```js
import { createStage } from './runtime.js'

export function mount(host, data, getAssetURL, labels, onAction) {
  const ui = createStage(data, getAssetURL, (node, layer) => {
    if (layer.action) {
      node.setAttribute('aria-label', labels[layer.action])
      node.onclick = () => onAction(layer.action)
    }
  })
  host.replaceChildren(ui.stage)
  const fit = () => ui.fit(host.clientWidth, host.clientHeight)
  const observer = new ResizeObserver(fit)
  observer.observe(host)
  fit()
  return { layers: ui.layers, dispose: () => observer.disconnect() }
}
```

5. Start the real game and run `game-ui-qa suite build-01/game-suite.json report-01` with a QA build supporting reference hashes. The game suite uses data-layer selectors. The separate suite.json exercises previews. Keep the same fonts and browser version, verify state and exercise every action. Mean visible error defaults to 1%. Check changed pixels, worst tiles, detail evidence, target sizes and overflow separately.

Target builds also emit `delivery/files.json` mapping asset IDs to filenames. Ship those files with the runtime. Opaque sprites use lossless WebP and sprites with alpha retain the reference PNG bytes. Re-encoding translucent edges can change browser rounding even when the decoded source colors match.

Use `target.clicks` for an ordered list of selectors from a real launch screen to the target, and `target.changedPct` for a second limit on the fraction of pixels with any visible change, in percent. These fields are passed to Game UI QA. Keep credentials and personal data out of targets.

For stateful screens, use `target.storage` with synthetic string key/value pairs and `target.timeoutMs` for the readiness timeout. These values travel in the generated game suite. Never include login tokens or real player data.

## Restore, measure and repair

Build both tools with Bun. Use a Game UI QA checkout with per-screen frame receipts. The offline demonstration creates a temporary local server, a synthetic sprite, an atlas, extracted layers, a design preview and a separate runtime stage. A simulated host style moves the icon by 42 px. The example adapter reads layout failures, restores the affected layer from agent.json and checks both sizes again. The demo fails unless both sizes first fail and then pass. Use a new output directory each time.

```sh
bun run build
QA=../game-ui-qa/dist/cli/index.js
mkdir -p runs
bun run demo:cycle "$QA" runs/first-cycle
bun run ui schema workflow
```

For a real project, use [examples/workflow.json](examples/workflow.json) with your own local routes. Supply `project` (relative batch manifest), `pairs` (live frames), or both. Static entries need targets unless used as source bundles for a paired run. Only configured targets and pairs count toward acceptance. Each pair uses two different localhost origins. Author the design route from frozen design inputs. Sharing component artwork or a renderer limits which regressions the comparison can detect.

```sh
bun run ui cycle ../studio/workflow.json runs/first --qa "$QA" --adapter ../studio/adapter.js
```

- Without an adapter the runner only measures the game. Pass trusted local Bun programs on the command line. They run with your permissions. See [the sample adapter](scripts/example-adapter.ts). The single argument is a request JSON with phase, attempt, IDs, optional bundle directory and prior summary path. Restore mounts layers and binds controls. Repair reads the prior failures and can invoke your own coding agent. Exit nonzero on unknown failures. Never modify the reference, clocks, selectors or limits.
- A project plans missing art first. Add `--provider PATH` for dry runs. Missing art blocks the build. Only after authorization, use a new output and append `--submit --id planet.moon,menu.coin` with exactly the missing owner IDs. Paid generation never repeats during repair. Existing source art is reused. Use `slice` first for external sprite sheets. The batch path packs and re-extracts authored sprites automatically.
- For live frames, each click advances stepMs. The design clock compensates for a different number of clicks to reach the same simulation time. CSS animation time is relative to the final input. Match the save, browser, fonts and event sequence. Use separate rows for each size and timestamp.
- Inspect frozen.json, suite.json, round-N/summary.json and cycle.json. Require exit zero, pass, full frames, every expected ID, successful audits, mean at most 1% and changed pixels at most 1%. Repeated failures, invalid evidence or exceeding maxFixes (0–3) block delivery. Rendering a single arbitrary screenshot cannot recover hidden layers, interactions or animation timing.

## Source layout

Separate layout contracts, asset processing, compilation, preview, export and repair workflows. Keep file helpers independent of planning and validate QA evidence separately.
