#!/usr/bin/env bash
# Rebuilds the committed jniLibs. Needs Rust (stable) and the NDK the app names in
# apps/mobile-nitro/android/app/build.gradle.kts, whose folder goes in ANDROID_NDK_HOME.
set -euo pipefail
cd "$(dirname "$0")"

bin="$(echo "${ANDROID_NDK_HOME:?}"/toolchains/llvm/prebuilt/*/bin)"
rustup target add --toolchain stable aarch64-linux-android x86_64-linux-android
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$bin/aarch64-linux-android26-clang"
export CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER="$bin/x86_64-linux-android26-clang"
# Leaves this computer's paths out of the library.
export RUSTFLAGS="--remap-path-prefix=$HOME=~ --remap-path-prefix=$PWD=tinyasr"
target="${CARGO_TARGET_DIR:-target}"
for pair in aarch64-linux-android:arm64-v8a x86_64-linux-android:x86_64; do
  cargo +stable build --release --locked --lib --target "${pair%%:*}"
  install -Dm644 "$target/${pair%%:*}/release/libt3tinyasr.so" "jniLibs/${pair##*:}/libt3tinyasr.so"
done
