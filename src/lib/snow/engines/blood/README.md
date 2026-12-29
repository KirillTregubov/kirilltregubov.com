# Snow motion in Blood

`snow.wasm` is built from `snow.blood` with Blood 0.0.25. Rebuild it from this
folder after changing the source:

```sh
BLOOD_WASM_LD=<path to wasm-ld> blood build snow.root --emit cdylib \
  --target wasm32-unknown-unknown --release --opt 3 -o snow.wasm
```

Blood needs LLVM's `wasm-ld` 23 or newer. If it isn't installed, a symlink
named `wasm-ld` to the `rust-lld` inside a recent Rust toolchain works.
