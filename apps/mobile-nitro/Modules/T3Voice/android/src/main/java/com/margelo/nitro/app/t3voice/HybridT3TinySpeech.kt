package com.margelo.nitro.app.t3voice

import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** Fork: TinyASR, Telegram's on-device speech recognizer. */
class HybridT3TinySpeech : HybridT3TinySpeechSpec() {
  private val model by lazy { TinyAsrModel(File(AndroidHost.context.filesDir, "tinyasr")) }
  private val installing = Mutex()
  @Volatile private var progress = 0.0
  @Volatile private var cancelled = false

  override fun isInstalled(): Boolean = model.isInstalled()

  override fun installProgress(): Double = progress

  override fun cancelInstall() {
    cancelled = true
  }

  override fun install(): Promise<Unit> = Promise.async {
    if (!installing.tryLock()) throw IllegalStateException("The model is already downloading")
    try {
      cancelled = false
      progress = 0.0
      withContext(Dispatchers.IO) {
        model.install {
          if (cancelled) throw IOException("The download was cancelled")
          progress = it
        }
      }
    } finally {
      installing.unlock()
    }
  }

  override fun remove(): Promise<Unit> = Promise.async {
    withContext(recognizerThread) {
      unload()
      model.remove()
    }
  }

  override fun prepare(): Promise<Unit> = Promise.async {
    withContext(recognizerThread) {
      load()
      unloadLater()
    }
  }

  override fun transcribe(path: String, phrases: Array<String>): Promise<String> = Promise.async {
    withContext(recognizerThread) {
      val pcm = File(path).readBytes()
      try {
        TinyAsrNative.transcribe(load(), pcm, phrases)
      } finally {
        unloadLater()
      }
    }
  }

  private fun load(): Long {
    if (handle != 0L) return handle
    if (!model.isInstalled()) throw IllegalStateException("The speech model is not installed")
    try {
      handle = TinyAsrNative.load(model.recognizer.path, model.voiceDetector.path)
    } catch (error: IllegalStateException) {
      // Damaged files never load; without them Settings offers the download again.
      model.remove()
      throw error
    }
    return handle
  }

  companion object : HybridT3TinySpeechSpec.Companion {
    /** The loaded model holds about 120 MB, so it goes once dictation has paused. */
    private const val IDLE_UNLOAD_SECONDS = 120L

    // The recognizer is not thread-safe, so its one thread owns `handle` and `uses`.
    private val recognizerExecutor = Executors.newSingleThreadScheduledExecutor { task ->
      Thread(task, "t3-tinyasr").apply { isDaemon = true }
    }
    private val recognizerThread = recognizerExecutor.asCoroutineDispatcher()
    private var handle = 0L
    private var uses = 0

    private fun unload() {
      if (handle != 0L) TinyAsrNative.free(handle)
      handle = 0L
    }

    private fun unloadLater() {
      val use = ++uses
      recognizerExecutor.schedule({ if (use == uses) unload() }, IDLE_UNLOAD_SECONDS, TimeUnit.SECONDS)
    }

    override fun constructor() = HybridT3TinySpeech()
  }
}
