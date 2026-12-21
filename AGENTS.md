# Agent operating guide

## Game Kit development principles

Apply these rules to every new feature and change in this tool.

- **Agent-first.** Design the workflow for an AI agent. Document required inputs, expected outputs and how to recover from failures.
- **CLI-first.** Expose every tool operation through a command. Accept arguments, files or standard input so an agent can run it without prompts.
- **Machine-readable results.** Prefer stable JSON for structured results. Document exit codes, keep diagnostics separate from machine-readable output and identify the failed input and corrective action in errors.
- **Headless execution.** Support unattended runs in CI. Test the complete command with synthetic inputs and verify its output and exit status without manual interaction.
- **Feature-based architecture.** Group implementation and tests by capability. Keep CLI entry points thin and share only code with a clear common purpose.
- **Bun and TypeScript.** Use Bun, strict TypeScript and the committed `bun.lock` for tool development, builds and tests. Preserve the host game's runtime and package manager.
- **No manual tool UI.** Do not add dashboards, editors, control panels, interactive report sites or generated pages for manual inspection. Keep game entry points, automated rendering targets and static evidence such as screenshots and diffs when the workflow needs them.

## Scope for this tool

Keep screen discovery in `bundle.json` and layer geometry and asset references in `agent.json`. Keep `preview.html` for Chromium rendering, capture and input checks. Do not restore the batch navigation page or layer inspector.

## Compile a project

1. Read README.md and examples/screen.json. Keep each private project outside the checkout. Confirm the design canvas, reference rights, text states, action IDs and target devices. Record assumptions.
2. Author screen.json first. Use earlier parents, local boxes, small independent assets, explicit text and separate button targets. Never bake the whole approved screenshot into a background. Keep circles square.
3. Run bun run build, then bun run ui plan SCREEN OUT. Review OUT/wireframe.svg, layout.json and jobs/images.json before generating art. Keep approved baselines outside OUT. Plan overwrites generated contracts.
4. Import assets alongside the screen under assets/. For missing art use generate with a trusted --provider. Dry-run first. Submit only authorized IDs within budget. Never print credentials, delete receipts or submit another job to work around an ambiguous provider response.
5. Run bun run ui build SCREEN OUT. A nonzero exit blocks acceptance. Check inspection.json for alpha bounds, audit.json for failed IDs and the actual preview.png for art quality. Test ui-action IDs, keyboard activation, letterboxing and repeated input in preview.html.
6. Compare the independent approved layout with actual DOM boxes in Game UI QA. Normalize coordinates to the stage, excluding letterboxing. Inspect the original reference separately. Report device sizes, error counts, artifact paths and unresolved visual differences.
7. For repairs, adjust only the offending asset, geometry or renderer. Retry at most three times without paid regeneration. Stop on unchanged failures. Never rewrite expected data to make checks pass.

Review qa.json alongside layout.json. Freeze them with the approved image. Define checks in element-local coordinates and reserve explicit peers with avoidOverlapWith. Compare actual dom.json with that frozen layout and inspect fallback glyphs separately.

## Batch handoff protocol

1. Read the project manifest. Create a screen specification and named text variants before art. Plan with `bun run ui batch PROJECT OUT --plan-only`. Inspect generation.json, source/agent.json, wireframe.svg and the jobs for each owner. Resolve shared-output conflicts. A reuse entry costs no additional generation.
2. Approve each sprite independently. Keep backgrounds free of controls and edit text through data. Run `bun run ui batch PROJECT NEW_OUT`. Require exit zero, bundle.json and an audit for every page.
3. Read layers in agent.json back to front. Use the absolute box once or compose localBox through the parent chain. Preserve aspect ratio, clipping, font files, action IDs, and the distinction between drawBox, alphaBox and hitBox. Never infer positions from preview.png when the data exists.
4. Deliver atlas/ or the runtime screen and cut assets. Restore in a new directory with `bun run ui unpack ATLAS_JSON NEW_OUT`. Compare the two rendered PNGs on the same browser with strict QA. Test button events and use the independent game captures for fidelity decisions. Record the build ID, viewport, font environment, uncovered states and any differences.

## Change the compiler

Use English TypeScript, strict types and Bun. Keep pure validation separate from filesystem, provider and browser operations. Update both README files, synthetic tests and examples when changing contracts. Run bun run verify and bun run demo. Keep real game assets, secrets and run logs out of commits. Use PRs and wait for both Bun checks. Do not tag without an explicit release request.

## Production handoff

- Split transparent sheets with `slice` and audit IDs and margins. Missing gutters block delivery. Bake only individual nine-slice controls before freezing a target. Keep originals and receipts.
- Add target.viewports, target.url and target.ready to each project entry. Keep reference hashes and game-suite.json outside the game. The preview suite cannot establish game fidelity.
- Mount the generated runtime with trusted data and asset URLs. Retain data-layer on every node. Keep text, scores, selected states, navigation, accessibility and input bound to the game. Never ship a screenshot as a screen.
- Run the independent game suite on at least two sizes and a non-default save. Report mean, peak, changed pixel share, hash failures and every audit failure. Confirm keyboard and touch activation before acceptance.

## Automated cycles

Use `bun run ui schema workflow` and examples/workflow.json. Run the offline cycle demo in README before integrating a new adapter. Keep private inputs, saves, URLs, job receipts and outputs outside public commits. Check owner IDs and authorization before any submission. Use separate local origins for design and game. Frame receipts and hashes must match. A static bundle without a target has no acceptance score. Scope the adapter to the implementation, keep gameplay and data bindings intact, and stop if a safe targeted edit is unavailable. Report both the original and final results, all missing states and any shared rendering code.

### Handoff checklist · 交接清单

1. Pair Compiler v0.4.0 with QA v0.9.0. Run the offline demo from [README](README.md#restore-measure-and-repair). Require two failed viewports followed by two passes. Use a new output path for every run.
2. Run `bun run ui cycle WORKFLOW OUT --qa PATH` with a trusted QA CLI. Add `--adapter PATH` only for authorized implementation changes. For every requested viewport verify IDs, full-frame coverage, frame receipts and SHA-256 references. Record cycle.json and the final round summary.
3. Use a host-specific functional test for input and persistence. Record any uncertainty caused by shared rendering code.

先运行[离线演示](README.zh-CN.md#自动还原检测和修复)，确认两个尺寸均先失败再通过。每次使用新输出目录。默认只测游戏，获准修改后才传入项目适配器。核对每个尺寸的状态编号、完整画面、定帧回执和参考哈希，交付 cycle.json 与末轮摘要。单独验证交互和存档，注明两端共用组件可能遗漏的问题。遇到付费任务状态不明、参考变化或修复停滞时，保留证据并停止。

## Local Bun workflow

Use Bun 1.5.0+, TypeScript and bun.lock. Start with `bun install --frozen-lockfile`, then `bun --bun playwright install --only-shell chromium`, `bun run verify` and `bun run demo`. Run scripts directly with Bun. Keep the host game’s package manager and build system intact. Tagged release notes describe their original release environment.
