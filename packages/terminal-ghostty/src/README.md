# Ghostty web terminal

Share compiled WebAssembly modules, but give each terminal its own [instance](runtime.ts).
WASM memory cannot shrink. Release the instance when the terminal closes so its memory
can be reclaimed. Keep React state out of the render loop and transport in client-runtime.

Rebuild both read-only assets from the repository root with
`bash apps/web/scripts/build-libghostty-wasm.sh`. Web and mobile share the
[upstream revision and license](../../../native/libghostty-vt/).
The [web tests](../../../apps/web/src/terminal/ghostty/) check the embedded revision and ABI.
Keep the bundled symbols-only Nerd Font (MIT) for prompt glyphs.

Fork: [`shadeGlyphs.ts`](shadeGlyphs.ts) fills shade characters to the cell's edges, so shaded rows
join at any line height. `fonts/` also holds JetBrains Mono 2.304 (OFL), the default face. Its
variable files keep weights 400-700 and drop the ligature features, which would join characters
across cells.
