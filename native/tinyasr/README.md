# TinyASR for Android

Fork only. Connects [TinyASR](https://github.com/dkaraush/tinyasr), Telegram's on-device speech
recognizer, to the Nitro app (`TinyAsrNative.kt` in `T3Voice`). The app downloads the model itself.

The built libraries in `jniLibs/` are committed, so building the app needs no Rust. After changing
the Rust code or the TinyASR revision, run `./build-android.sh` and commit the result. A new revision
may need newer model files: update the revision, sizes and checksums in `TinyAsrModel.kt` with it.
