# Desktop client experiment [#1177](https://github.com/BigOleHealz/Video-Game/issues/1177)

**Recommendation.** Keep the browser as the shipping client. If the owner approves a desktop pilot, use Electron for one Windows and one macOS build. Its value would be a predictable browser engine, installed assets and Steam distribution. The experiment does not establish a sustained frame-rate gain. No installer, deployment or server change is part of this study.

[Electron bundles Chromium](https://www.electronjs.org/docs/latest/tutorial/tutorial-prerequisites), which lets the game pin a tested renderer and makes the game team responsible for runtime updates. [Tauri's webviews](https://v2.tauri.app/reference/webview-versions/) use WebView2 on Windows and WebKit on macOS and Linux. Prefer a Tauri trial if runtime download size outweighs the cost of checking WebGPU, WebGL2, shader compilation and audio against each supported OS webview. Neither shell guarantees a GPU backend.

## Local experiment

Built commit `a113638d` from a clean worktree with Node 24.24.0 and pnpm 10.28.0. Reproduce the client with `pnpm install --frozen-lockfile`, `pnpm assets` and `pnpm --filter @game/client build`.

**Size.** Sum regular files recursively in `packages/client/dist`. The 1,933 files total 347.18 MiB. Each of the 541 `.br` files has an uncompressed counterpart. Dropping those sidecars saves 122.60 MiB. The remaining 1,392 files total **224.58 MiB**, including 213.23 MiB of game assets. A ZIP of those files alone (relative paths, DEFLATE level 6, CRC checked) measured **188.33 MiB**.

| Target | [Stock Electron 45.7.0 ZIP](https://github.com/electron/electron/releases/tag/v45.7.0) | Runtime ZIP plus client ZIP |
| --- | ---: | ---: |
| macOS arm64 | 115.41 MiB | 303.74 MiB |
| Windows x64 | 151.17 MiB | 339.50 MiB |
| Linux x64 | 118.27 MiB | 306.60 MiB |

These are transfer estimates. The macOS archive expands to 257.86 MiB of files, or 482.44 MiB with the raw client. Actual installer and Steam download sizes remain unmeasured. The macOS test used an ad hoc development runtime verified against its release SHA-256, with no signed release package.

**Smoke test.** On an Apple M5 with macOS 26.6, the stock macOS Electron runtime loaded this client directly from disk as `app://bundle/`. The origin was secure, Metal WebGPU initialized, the building kit loaded, the room list responded and a guest received live protocol 152 snapshots over a socket. A local server restricted origins to the app and loopback. We used the development `?server=` override to target it. No hosted session or user account was involved.

We compared three fresh processes against the same production build on a shared machine. Chrome ran headless and Electron ran in a hidden window with background throttling off. Each used Medium, Fast resolution, a 1280 × 720 canvas and Metal WebGPU. The local room was fixed at 21:30 without ambient traffic, pedestrians or police. Ready time runs from navigation to `load:done`. After switching to the [Lantern Point east avenue camera](../perf/slice.spec.ts) and warming the view, we sampled eight seconds of animation frame intervals.

| Runtime and asset source | Ready | Frames/s | Median interval | p95 interval |
| --- | ---: | ---: | ---: | ---: |
| Chrome 158, loopback HTTP | 10.24 s | 26.5 | 33.3 ms | 50.1 ms |
| Electron 45.7, disk | 10.72 s | 32.3 | 33.3 ms | 50.1 ms |
| Electron 45.7, loopback HTTP | 25.08 s | 31.7 | 33.3 ms | 50.0 ms |

All three median intervals were 33.3 ms and p95 was about 50 ms. The HTTP control joined in 9.96 s and then spent another 15 s behind the loading screen. Treat these one-off runs as compatibility evidence only. The Chrome versions differ (Electron used [Chromium 156](https://releases.electronjs.org/release/v45.7.0)), window visibility and host load can affect frame pacing, and loopback removes internet latency.

## Packaging and networking

1. Stage the [client output](../packages/client/vite.config.ts) under one read-only root. Keep `/assets/`, `/game-assets/`, `/basis/`, the manifest, audio and Wasm at their existing paths. Exclude the build cache, admin entry and redundant Brotli sidecars from a release serving raw files. Skip the optional [web download cache](../packages/client/src/offline/policy.ts) for installed data. Preserve the visible [credits](../CREDITS.md) and runtime notices.
2. Register a [standard, secure scheme with Fetch support](https://www.electronjs.org/docs/latest/api/protocol). Resolve only bundled files on the approved host. Test JS, Wasm MIME types, audio seeking and workers. Keep [renderer isolation and sandboxing](https://www.electronjs.org/docs/latest/tutorial/security), Node access off and navigation restricted. Remote game data never needs desktop privileges.
3. Set `VITE_SERVER_URL` to the approved HTTPS game origin. [server-origin.ts](../packages/client/src/server-origin.ts) currently lets a query parameter override it. Ignore that override in a release and constrain network destinations. [connection.ts](../packages/client/src/connection.ts) derives the WSS join URL. Add only the observed desktop origin to the existing [server allowlist](../packages/server/src/game-server.ts) (`ALLOWED_ORIGINS`) for both API and socket requests. Retain the invite and account checks. Installed content still needs an online server.
4. Ship the client and manifest together. Check the protocol from `/api/rooms` before joining and retain the [Miami data hash check](../packages/client/src/main.ts) on Hello. If a version mismatches, prompt for a package update. Reloading a local window cannot fetch a newer executable or manifest.
5. Start with guests. The current [web sign-in](../packages/client/src/account.ts) needs a separate system-browser handoff for desktop. [Google's OAuth policy](https://developers.google.com/identity/protocols/oauth2/policies) prohibits directing authorization through an embedded browser controlled by the app developer. Verify external checkout returns and consent-based microphone access independently before enabling those features.

## Pilot gates after owner approval

- **Install and patch.** Put shared assets and platform runtimes in separate [SteamPipe depots](https://partner.steamgames.com/doc/sdk/uploading). Measure a clean install, a one-asset patch and rollback on a private branch. Verify signed packages, runtime updates and a stale-client join.
- **Overlay and input.** Launch from Steam with hardware rendering. Toggle the [overlay](https://partner.steamgames.com/doc/features/overlay) during movement and text chat. Check focus, cursor lock, audio, microphone mute and stuck keys on return. Start with a [Steam Input keyboard/mouse layout](https://partner.steamgames.com/doc/features/steam_controller/legacy_mode). Test menus, movement, driving, reconnect and controller hot-plug before claiming controller support.
- **Performance.** Compare the signed build and regular Chrome on the same machine, window size, resolution, backend and power profile. Alternate at least five cold and warm runs per platform. Record launch to control, network bytes, p50/p95 frame intervals, memory and shader stalls. Include night, driving, Miami streaming and forced WebGL2. Keep the [existing perf limits](../perf/slice.spec.ts). Report overlay-on and overlay-off results separately.
