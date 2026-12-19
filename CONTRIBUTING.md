# Contributing

Start from main and open a focused pull request. Write TypeScript and comments in English. Include a synthetic regression test and update both READMEs for interface changes. Use Bun with the committed lockfile. Run `bun run verify` and `bun run demo` before review. No private art, provider secrets or network calls in tests.

Main requires both Bun checks and resolved discussions. Maintainers may publish from a verified main commit by pushing an annotated vX.Y.Z tag matching package.json. The release job verifies SHA256SUMS and generates notes with contributor credits.
