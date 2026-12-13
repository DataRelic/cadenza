# Contributing to Cadenza

A useful playback report names the work, printed measure or timestamp, browser, operating system and audio device. Include the steps from a fresh page load, especially any seek, resize or change of piece. For a notation issue, link the edition and identify the part. Keep private details out of screenshots and traces.

## Working on a change

Follow the [setup instructions](README.md#run-locally). Keep a patch focused. Describe what a listener should hear or see, and include the checks you ran. For a new work, start with the [authoring guide](docs/adding-music.md). Use the [MIT licence](LICENSE) for original code and technical documentation and [CC BY 4.0](LICENSE-ASSETS.txt) for original creative contributions. Identify third-party material and its terms separately. Leave raw samples, generated audio, browser traces and build output out of commits.

### Fast checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:samples
uvx ruff@0.15.13 check tools tests
uvx ruff@0.15.13 format --check tools tests
```

The sample tests use Python 3.12 and its standard library. Biome checks both formatting and lint rules. Use `pnpm format` to apply fixes and review the diff. Vitest runs directly from the scores. When changing a score or painting, record its new SHA-256 in [PROVENANCE.md](PROVENANCE.md) and explain the change.

### Audio and browser checks

```sh
pnpm build
pnpm test:audio
pnpm exec playwright install chromium firefox webkit
pnpm test:e2e
```

The audio suite uses FFmpeg and ffprobe. It checks MP3 credits, duration, level, release tails and alignment against recorded attacks. The browser suite starts Vite preview on loopback port 4179. Chromium runs the full suite including accessibility checks and screenshot comparisons. Firefox and WebKit run the shared player tests.

On Linux, use `pnpm exec playwright install --with-deps chromium firefox webkit` if system libraries are missing. Headless audio may need a virtual sink. The [Ubuntu workflow](.github/workflows/check.yml) shows the packages and PulseAudio setup. Use the same Linux environment for visual comparisons. Review actual, expected and difference images before accepting changes. Regenerate only the affected cases. This command targets the home view.

```sh
pnpm exec playwright test visual.spec.ts --project=chromium --grep "repertoire home" --update-snapshots
```

Check a phone and a desktop layout, reduced motion, keyboard navigation and a seek across a page turn. Include a focused regression test for changes to timing or rendering.

### Full playback

Run `pnpm test:performance` separately on an idle machine after building. It plays the complete Prelude in Chromium and measures clock error, first highlighted frames, page coverage and missed heads. Select another work or engine in a POSIX shell with `CADENZA_PIECE=canon-in-d CADENZA_BROWSER=firefox pnpm test:performance`. These measurements exclude the physical display, speakers and wireless path.
