package com.margelo.nitro.app.t3voice

/** Fork: native/tinyasr. Call from one thread; `load` pins that thread to the fast cores. */
internal object TinyAsrNative {
  init {
    System.loadLibrary("t3tinyasr")
  }

  @JvmStatic external fun load(modelPath: String, vadPath: String): Long

  /** `pcm` is 16 kHz mono signed 16-bit little-endian. */
  @JvmStatic external fun transcribe(handle: Long, pcm: ByteArray, phrases: Array<String>): String

  @JvmStatic external fun free(handle: Long)
}
