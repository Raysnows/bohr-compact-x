# Vendored DSH compaction packages

`compaction-bundle.js` is generated from `compaction-entry.js` with esbuild.
It contains:

- `@deepseek-ai/dsh-compaction-basic@0.2.2-rc.1` (MIT)
- `@deepseek-ai/dsh-compaction@0.2.2-rc.1` (MIT)
- `@deepseek-ai/dsh-util-values@0.2.2-rc.1` (MIT, transitive)

The following imports stay external and resolve to the SciX Host SDK at
runtime:

- `@deepseek-ai/cordis`
- `@deepseek-ai/schemastery`
- `@deepseek-ai/dsh-llm`
- `@deepseek-ai/dsh-session`

Rebuild from a temporary directory that has the build dependencies installed:

```sh
npm install --no-save esbuild@0.28.2 \
  @deepseek-ai/dsh-compaction@0.2.2-rc.1 \
  @deepseek-ai/dsh-compaction-basic@0.2.2-rc.1
npx esbuild compaction-entry.js --bundle --format=esm --platform=node \
  --target=node22 \
  --external:@deepseek-ai/cordis \
  --external:@deepseek-ai/schemastery \
  --external:@deepseek-ai/dsh-llm \
  --external:@deepseek-ai/dsh-session \
  --outfile=compaction-bundle.js
```
