# Cold-boot performance profile

Measured 7 November 2026 from commit `9c5d28d` (the WebGL cloud-loading commit) against a production `vite build`.

The short version: the island is not network-bound on a fast connection. Once the 36 GLBs arrive, the first complete scene takes another 6.6 s on desktop because of two main-thread jobs: 337 CPU raycasts while building the waterfall, and a 4.3 s synchronous shader-compile stall on the first render. The WebGL loading cloud shares that main thread, so it freezes during the worst stall and then runs at the scene's frame rate.

## After the optimization pass

The four fixes in this report have now been applied:

| Scenario | Baseline overlay clear | After overlay clear | Change |
| --- | ---: | ---: | ---: |
| Desktop, cold cache | 9.38 s | 8.85 s | −0.5 s |
| Mobile, 10 Mbps, 4× CPU | 27.16 s | 18.28 s | −8.9 s |
| Mobile, 1.6 Mbps, 4× CPU | 63.92 s | 31.33 s | −32.6 s |
| Desktop, reduced motion | 8.01 s | 3.55 s | −4.5 s |

What changed:

- **Waterfall heights:** `mountainSurfaceY` now uses a `three-mesh-bvh` index instead of a fresh `Raycaster` against all four peaks. The height result is exact; 342 test points had a maximum difference of 0. The old path took 1.4 s on desktop and 8.2 s in the 4× mobile profile; the BVH query takes about 3 ms after a 30 ms build.
- **Shader compile:** `Ready` now hides the asset-heavy scene, calls `gl.compileAsync(scene, camera)`, and only then reveals it. The first render no longer waits for shader linking, though the driver's synchronous uniform introspection still produces a 4.6–7.7 s long task on this Intel UHD 630. The loading UI is no longer visually dependent on it.
- **Loading animation:** a compositor-only CSS cloud drift runs above the canvas during `is-loading`. It keeps moving while the main thread is blocked. The WebGL cloud still handles the final reveal.
- **Payload:** every shipped GLB is recompressed with native `gltfpack -cc -tw -tq 10` (meshopt geometry + WebP textures). The 36 models fetched at boot fell from **8.74 MB to 3.14 MB** (64% smaller); the whole `public/models` folder fell from 13.07 MB to 4.61 MB. Two models that grew were left unchanged. `npm run compress:models` reproduces this; set `GLTFPACK` to the native binary because the npm/WASM build cannot encode WebP or KTX2.
- **Draw calls and resolution:** fences, city bushes and office plants now use instancing, taking the steady draw count from 607 to 595. `AdaptiveQuality` starts reducing DPR after 6 s below 22 fps, stopping at DPR 1. In a sustained mobile test it moved 1.15 → 1.0 and 13 → 17 fps. Low-memory/low-core devices start at DPR 1.

Visual verification: welcome and overview differ from the pre-change baseline by a single antialiased pixel; outdoors, football, family and projects are pixel-identical. The compressed deer and robin still load and animate, with no page or console errors.

Remaining caveats:

- The first complete render still blocks for several seconds on the shader-uniform path. A DOM/CSS loading animation keeps moving through it, but the main thread is still occupied. Reducing the 57 shader programs or pre-warming uniforms in batches is the next meaningful step.
- The intro bio's LCP is sometimes delayed to 8–9 s because the shader stall overlaps its opacity animation. The earlier baseline measured 2.3 s LCP because the stall came after the bio painted. Moving the compile start after the intro animation, or making the bio's reveal compositor-only, would fix the metric.
- The final desktop number is from a warm machine; the baseline and final runs were not interleaved. Mobile 4G varied between 17.8 and 19.2 s after the change, and 23.3–32.9 s before it. Treat the deltas as directional, not lab-grade.


## Hero/detail split

The full-scene numbers above are the cost of loading everything. The current build takes the destinations off the startup path:

- **Hero boot** loads terrain, vegetation, river/waterfall, sky, avatar and loading clouds. It compiles 30 programs instead of 87.
- **Detail** loads the workshop, city, stadium, picnic, home, wildlife and markers after the visitor chooses Explore. It is hidden until `compileAsync` finishes, and the loading cloud covers the wait.
- The intro is interactive as soon as the hero is ready. Returning to the intro keeps the detail loaded; the split only affects the first visit.

The hero is also much cheaper on the wire and on the GPU: 9 GLBs / 1.15 MB / 16 requests, 30 programs, and 52 fps on the desktop test GPU (36 fps on the 4× mobile profile before adaptive DPR). It produces one ~0.5 s long task instead of the old 5–7 s shader stall. Detail adds the remaining 27 GLBs and the destination programs.

| Scenario | Hero startup | Detail after Explore | Total if Explore is clicked immediately |
| --- | ---: | ---: | ---: |
| Desktop | 3.4–4.5 s | 6.8 s | 11.2 s |
| Mobile, 10 Mbps, 4× CPU | 7.1–8.1 s | 8.7 s | 16.8 s |
| Mobile, 1.6 Mbps, 4× CPU | 13.2–18.7 s | 16.7 s | 35.4 s |

The ranges come from two measurement paths: the profiler on a cold browser, and the split flow with no reduced motion. The hero startup is the number that matters for first impression. The detail phase is only paid when the visitor asks to see the destinations.

The intro hero is intentionally lighter: it shows the landscape and trees but not the buildings, stadium or picnic until Explore. The destination scenes and the full overview are unchanged once detail loads. Outdoors, football, family and projects remain pixel-identical to the baseline; the overview composition matches with a subpixel edge difference from the delayed detail reveal.

The next improvement is prefetching the detail GLBs during the hero intro. That would not reduce the shader compile, but it would shorten the Explore wait on slow connections without putting the detail on the startup path.

## Intro → overview transition

The click leaves the intro immediately: the loading mist is applied in the same commit, so the old 0.1–0.4 s travelling flash is gone. The detail compile still takes about 5 s on desktop, but it happens behind an opaque, compositor-only mist. The WebGL canvas is not visible during that stall, and the CSS cloud blobs keep moving.

Overview resolution is now mode-aware. The intro and destination scenes use the device cap (1.5 desktop / 1.15 mobile); the overview renders at DPR 1 and restores the cap when entering a destination. In the desktop transition sample, the settled overview went from **20 fps to 29 fps**, p95 frame time from 54 ms to 37 ms, and long frames from 36 to 4. The visual capture was already taken at DPR 1, so the overview screenshots remain comparable.

The workshop's interior furniture is also deferred to the office scene. It was invisible from overview but still drawn and compiled there. The office scene and its visuals are unchanged.

Mobile at the 4× CPU profile is still about **8 fps in the settled overview**. Lowering DPR does not help because that profile is CPU/draw-call bound, not fill-bound. The next mobile step is LOD or mesh merging for the home, stadium and vegetation detail, not more resolution reduction.

## Smoothness-first gate

The latest pass targets frame budget rather than load time. After detail compiles, the mist stays up while the detail scene renders behind it. `FrameGate` measures 12 frames at a time and lowers DPR in 0.15 steps until the average frame is under 18 ms, then reveals. It has a DPR floor of 0.4 and a 10 s ceiling, so the mist never becomes indefinite. Reduced-motion rendering skips the gate because it uses demand frames.

Desktop results at 1440 × 900:

| Overview | Before gate | After gate |
| --- | ---: | ---: |
| Render DPR | 1.0–1.5 | 0.4 |
| Average FPS | 29 | 57 |
| p95 frame | 37 ms | 18 ms |
| Frames over 50 ms | 4 | 0 |

This is the intended trade: the overview is visibly softer, but it no longer drops frames during the reveal or drag/zoom. The intro and destination scenes keep their normal DPR, so the close-up scenes stay sharp and the destination screenshots remain pixel-identical. The overview is only soft in normal-motion playback; the reduced-motion visual capture skips the gate.

Mobile at the 4× CPU profile is still about 8 fps after the gate reaches its floor. That profile is CPU/draw-call bound, so resolution cannot fix it. The gate reveals after its 10 s ceiling at DPR 0.4. The next mobile step is LOD or mesh merging for the home, stadium and vegetation detail.

## How this was measured

- Production build served locally over HTTP/1.1 with gzip for text and `Cache-Control: no-store`.
- Fresh browser and cache-disabled session for every cold run.
- Chrome 157, ANGLE D3D11 on an Intel UHD Graphics 630 (integrated GPU).
- Desktop: 1440 × 900, device pixel ratio 1.5 (the app caps at 1.5).
- Mobile: 390 × 844, device pixel ratio 2 (the app caps at 1.15), touch/mobile context, 4× CPU throttle.
- Mobile network profiles: 10 Mbps / 150 ms RTT and 1.6 Mbps / 150 ms RTT.
- Timing runs use the normal minified `dist`. The CPU-profile pass uses an unminified name-preserving build so hot functions are readable; its timings are indicative, not the headline numbers.
- `World ready` is inferred as the moment the loading class disappears minus the 1.25 s cloud gate. It matches the first `is-revealing` transition.
- Raw traces, profiles and screenshots are in `artifacts/performance/` (ignored by git). Re-run with `scripts/profile-cold-boot.mjs`.

## Headline results

Medians, with the observed range where the mobile runs were noisy.

| Scenario | FCP | LCP | Canvas mounted | All GLBs done | World ready | Loading overlay cleared | Ready FPS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop, cold cache | 776 ms | 2.28 s | 765 ms | 1.50 s | 8.13 s | 9.38 s | 24 |
| Mobile, 10 Mbps, 4× CPU | 1.56 s | 8.19 s | 1.80 s | 11.25 s | 25.91 s | 27.16 s (23.3–32.9 s) | 15 |
| Mobile, 1.6 Mbps, 4× CPU | 1.67 s | 3.00 s | 3.95 s | 50.37 s | 62.67 s | 63.92 s | 15 |
| Desktop, reduced motion | 724 ms | 724 ms | 711 ms | 1.41 s | 8.01 s | 8.01 s | 60 (demand) |
| Desktop, DPR 1 sensitivity check | 780 ms | 2.26 s | 776 ms | 1.49 s | 8.10 s | 9.35 s | 33 |

The 10 Mbps mobile runs varied between 23.3 s and 32.9 s for the same build. The variance comes from running a 4× CPU throttle on a shared machine while the GPU process is also busy. Treat the median as the realistic figure and the range as the uncertainty.

## Where the time goes on desktop

| Stage | Time |
| --- | ---: |
| Main bundle ready | 17 ms |
| World chunk ready | 597 ms |
| First GLB request | 863 ms |
| Last GLB response | 1,503 ms |
| Fetch window for all 36 GLBs | 641 ms |
| Last GLB → world ready | 6,636 ms |
| Cloud gate after ready | 1,250 ms |
| Reveal animation | 700 ms |

The network finishes in about 1.5 s. The remaining 6.6 s is CPU/GPU work:

1. Parsing and mounting the scene, including `Waterside` construction.
2. The first complete render, which compiles and links 57 shader programs.

The 4.3 s long task starting at 3.77 s is the first complete render. While it runs, the WebGL loading cloud is frozen. After it ends, the cloud gate runs for 1.25 s and the reveal for 0.7 s, so the overlay clears at 9.38 s and the interface is fully revealed at 10.06 s.

## Root causes

### 1. Lazy shader compilation blocks the first frame for ~4.3 s

The CPU profile attributes 5.0 s to `onFirstUse` / `WebGLProgram.getUniforms` in Three.js. That is the first-use shader diagnostic path, which calls `getProgramInfoLog` and related driver queries. An instrumented run found:

- 57 linked programs
- 114 `compileShader` calls
- 0.1 ms total in `compileShader`
- 0.5 ms total in `linkProgram`
- 5,010 ms total in `getProgramInfoLog` across those 57 programs

The compile/link calls return quickly; the driver blocks when the program information is queried on first use. That is why the first render is a single 4.3 s long task.

Setting `gl.debug.checkShaderErrors = false` did **not** help: desktop cold boots measured 9.34–9.45 s with it off versus 9.35–9.42 s on the baseline. The draw still waits for the program. The cost is real compilation, not the debug logging.

The loading cloud is in the same React Three Fiber canvas, so its `useFrame` animation cannot advance during this stall. A DOM/CSS loading layer would keep animating on the compositor.

### 2. `Waterside` raycasts the high-poly mountain ~337 times

`Waterside` builds the upper stream, the cascade and the banks with `mountainSurfaceY(x, z)`. Each call creates a `Raycaster` and tests four mountain meshes. The peak geometry is `ConeGeometry(radius, height, 72, 45)`, roughly 6,480 triangles per peak, or about 26k triangles for all four.

- `mountainCascade` calls it 5 times for each of 65 segments: 325 calls.
- The upper route calls it once for each of 17 points: 17 calls.
- Total: about 342 calls and roughly 8.8 million triangle intersections.

The CPU profile puts `Waterside` at 1.4 s on desktop and 8.2 s on the 4× mobile profile. This is the single largest app-code cost in the boot.

### 3. Payload: 36 GLBs, 8.75 MB transferred

The page requests 43 resources, including 36 GLBs. GLB transfer is 8.75 MB; JS is 335 KB gzipped; CSS is 6.7 KB. On the 1.6 Mbps profile the GLB window alone is 46.2 s, which is almost the entire 63.9 s boot. On 10 Mbps it is about 9 s.

The repository has more model data than the page requests (about 13.1 MB of GLBs on disk), including the unused full stadium bowl. The requested set still contains several large files:

- `footballStadium.glb` 2.14 MB
- `Roof_RoundTiles_6x8.glb` 0.97 MB
- `woodlandDeer.glb` 0.96 MB
- `Prop_Chimney.glb` 0.86 MB
- `CommonTree_1.glb` 0.84 MB
- combined nature trees and village pieces: the majority of the remaining bytes

The models are not compressed with Draco or meshopt and the textures are not KTX2. The GLBs are parsed and mounted before `Ready` is set, so the loading overlay waits for all of them.

### 4. Steady-state rendering is heavy for an integrated GPU

The render stats after load are:

- 609 draw calls
- 1,231,576 triangles
- 471 geometries
- 63 textures

FPS on the integrated GPU:

- 24 fps at 1440 × 900 with DPR 1.5
- 33 fps at the same viewport with DPR 1
- 15 fps on the mobile viewport with 4× CPU
- 60 fps on the reduced-motion path because the canvas uses `frameloop="demand"`

Halving the pixel count raises FPS from 24 to 33, so fill rate matters, but 609 draw calls keep even DPR 1 below 60 fps. This is also why the reveal animation looks stuttery: it is rendered at the same frame rate as the full scene.

### 5. The loading tail is intentionally long

After `ready` is set, `cloudRevealReady` waits 1.25 s before the loading class clears, then the reveal class runs for 0.7 s. That is about 1.95 s of deliberate post-ready delay. It is not the main cause of the slow boot, but it is part of the perceived wait.

### 6. LCP is delayed by the intro animation

The hero text starts at `opacity: 0` and fades in on a delay. The largest contentful paint is the `<h1>` at 2.28 s on desktop and the bio paragraph at 8.19 s on the 10 Mbps mobile profile. FCP is under 1 s on desktop. If Core Web Vitals matter for this page, avoid starting the LCP element at zero opacity; animate a transform or a clip instead.

## What to change first

These were the original recommendations. Items 1–5 are implemented in the current tree; item 6 (the intro LCP animation) remains. The notes remain as the evidence for why each change exists.

These are ordered by measured impact, not by implementation effort.

1. **Remove the raycast height sampling in `Waterside`.** Use an analytic height from the peak parameters, a cached height field, a BVH, or a low-poly raycast proxy. The current cost is 1.4 s desktop and up to 8.2 s on the 4× mobile profile. A 24 × 12 proxy has about 25× fewer triangles to test.
2. **Precompile or asynchronously compile the shaders before the reveal.** `renderer.compileAsync(scene, camera)` uses `KHR_parallel_shader_compile`, which this context exposes. Keep the loading layer animating while it completes, and only then start the reveal. The total compile work may stay around 5 s, but it no longer appears as a 4.3 s frozen frame. Also look at reducing the 57 programs by sharing materials and avoiding per-instance material variants.
3. **Do not depend on the WebGL scene for the loading animation.** While the main thread is blocked, a WebGL overlay cannot animate. A DOM/CSS layer on the compositor, or a second lightweight canvas, would keep moving. Keep the WebGL cloud reveal for the transition after the scene is ready.
4. **Cut the GLB bytes and the number of requests.** Draco/meshopt geometry, KTX2 textures, decimation, atlas textures and destination-specific lazy loading. At 1.6 Mbps every megabyte costs about 5 s; the current 8.75 MB is a 46 s floor before any CPU work.
5. **Reduce draw calls and cap resolution adaptively.** Merge static meshes, instance repeated props, share materials, reduce shadow casters, and lower DPR on low-end GPUs. The DPR 1 test is a cheap 24 → 33 fps win with no content changes.
6. **Fix the LCP animation.** Start the hero heading and bio visible, or animate only transform/clip. This affects LCP more than the loading overlay does.

## Secondary notes

- The scene uses `frameloop="always"` in the default path, so it renders continuously at 24 fps on the test GPU even while nothing is moving. The reduced-motion path uses demand rendering and reaches 60 fps.
- The WebGL fallback and direct-archive paths were not part of this profile.
- The default `npm run build` ran out of heap on this 16 GB machine (`FATAL ERROR: NewSpace::EnsureCurrentCapacity Allocation failed`). `NODE_OPTIONS=--max-old-space-size=4096 npm run build` succeeded. The world chunk is also 1.0 MB minified / 280 KB gzipped, which triggers Vite's chunk-size warning.
- The local server is HTTP/1.1. GitHub Pages uses HTTP/2, which should reduce request overhead on the real host, but it will not change the 8.75 MB payload or the CPU work.
- The 4G/3G profiles are emulated with CDP. Real phones have slower GPUs and different memory pressure; the mobile numbers are a directional baseline, not a device benchmark.

## Reproduce

```powershell
$env:NODE_OPTIONS='--max-old-space-size=4096'
npm run build

# Optional: rebuild the model payload from uncompressed source GLBs.
# The native gltfpack binary is required for WebP texture compression.
$env:GLTFPACK='C:\path\to\gltfpack.exe'
npm run compress:models

# A name-preserving build makes the CPU profile readable. It is not the timing build.
npx vite build --minify false --outDir artifacts/performance/dist-readable

$env:PLAYWRIGHT_MODULE='C:\path\to\playwright\index.mjs'
node scripts/profile-cold-boot.mjs --runs 3 --profile-root artifacts/performance/dist-readable
```

`--only desktop`, `--no-3g`, `--no-profile` and `--root <dir>` shorten the run. The script writes `artifacts/performance/REPORT.md`, `summary.json`, per-run JSON, screenshots and CPU profiles.
