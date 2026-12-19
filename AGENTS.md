# Agent operating guide

## Compile a project

1. Read README.md and examples/screen.json. Keep each private project outside the checkout. Confirm the design canvas, reference rights, text states, action IDs and target devices. Record assumptions.
2. Author screen.json first. Use earlier parents, local boxes, small independent assets, explicit text and separate button targets. Never bake the whole approved screenshot into a background. Keep circles square.
3. Run pnpm build, then pnpm ui plan SCREEN OUT. Review OUT/wireframe.svg, layout.json and jobs/images.json before generating art. Keep approved baselines outside OUT. Plan overwrites generated contracts.
4. Import assets alongside the screen under assets/. For missing art use generate with a trusted --provider. Dry-run first. Submit only authorized IDs within budget. Never print credentials, delete receipts or submit another job to work around an ambiguous provider response.
5. Run pnpm ui build SCREEN OUT. A nonzero exit blocks acceptance. Check inspection.json for alpha bounds, audit.json for failed IDs and the actual preview.png for art quality. Test ui-action IDs, keyboard activation, letterboxing and repeated input in preview.html.
6. Compare the independent approved layout with actual DOM boxes in Game UI QA. Normalize coordinates to the stage, excluding letterboxing. Inspect the original reference separately. Report device sizes, error counts, artifact paths and unresolved visual differences.
7. For repairs, adjust only the offending asset, geometry or renderer. Retry at most three times without paid regeneration. Stop on unchanged failures. Never rewrite expected data to make checks pass.

Review qa.json alongside layout.json. Freeze them with the approved image. Define checks in element-local coordinates and reserve explicit peers with avoidOverlapWith. Compare actual dom.json with that frozen layout and inspect fallback glyphs separately.

## Change the compiler

Use English TypeScript, strict types and pnpm. Keep pure validation separate from filesystem, provider and browser operations. Update both README files, synthetic tests and examples when changing contracts. Run pnpm verify and pnpm demo. Keep real game assets, secrets and run logs out of commits. Use PRs and wait for both Node checks. Do not tag without an explicit release request.
