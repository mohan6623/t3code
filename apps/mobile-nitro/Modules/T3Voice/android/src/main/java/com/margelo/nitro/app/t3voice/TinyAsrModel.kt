package com.margelo.nitro.app.t3voice

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.DigestInputStream
import java.security.MessageDigest
import java.util.zip.GZIPInputStream

/** Fork: the model files that go with the TinyASR revision in native/tinyasr/Cargo.toml. */
internal class TinyAsrModel(private val root: File) {
  private class Part(val name: String, val bytes: Long, val sha256: String)

  private val directory = File(root, REVISION)
  val recognizer = File(directory, RECOGNIZER.name)
  val voiceDetector = File(directory, VOICE_DETECTOR.name)

  fun isInstalled() = PARTS.all { File(directory, it.name).exists() }

  fun remove() {
    root.deleteRecursively()
  }

  /** `onProgress` gets 0 to 1, and throws to stop the download. */
  fun install(onProgress: (Double) -> Unit) {
    // Another revision's files would stay forever.
    root.listFiles()?.filter { it != directory }?.forEach { it.deleteRecursively() }
    if (!directory.isDirectory && !directory.mkdirs()) throw IOException("Could not create the model folder")
    val total = PARTS.sumOf { it.bytes }
    var done = 0L
    for (part in PARTS) {
      val target = File(directory, part.name)
      if (!target.exists()) download(part, target) { onProgress((done + it).toDouble() / total) }
      done += part.bytes
    }
  }

  private fun download(part: Part, target: File, onBytes: (Long) -> Unit) {
    val partial = File(directory, "${part.name}.partial")
    val connection = URL("$BASE_URL/${part.name}.gz").openConnection() as HttpURLConnection
    connection.connectTimeout = TIMEOUT_MS
    connection.readTimeout = TIMEOUT_MS
    // The files are gzip themselves; this keeps the connection from unpacking them unseen.
    connection.setRequestProperty("Accept-Encoding", "identity")
    try {
      if (connection.responseCode != HttpURLConnection.HTTP_OK) {
        throw IOException("The model download failed (${connection.responseCode})")
      }
      unpack(connection.inputStream, partial, part.sha256, onBytes)
      if (!partial.renameTo(target)) throw IOException("Could not save the model")
    } finally {
      connection.disconnect()
      partial.delete()
    }
  }

  companion object {
    private const val REVISION = "688bb321efd4609a4ff1378647faba0a6ce4e48e"
    private const val BASE_URL =
      "https://huggingface.co/TelegramMessenger/TinyASR/resolve/$REVISION/models"
    private const val TIMEOUT_MS = 30_000
    private val RECOGNIZER = Part(
      "en-ru-uk.tzf",
      33_400_935,
      "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53",
    )
    private val VOICE_DETECTOR = Part(
      "silero_vad.onnx",
      1_936_861,
      "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
    )
    private val PARTS = listOf(VOICE_DETECTOR, RECOGNIZER)

    /** Unpacks gzip `source` into `target`, and throws unless the packed bytes match `sha256`. */
    private fun unpack(source: InputStream, target: File, sha256: String, onBytes: (Long) -> Unit) {
      val digest = MessageDigest.getInstance("SHA-256")
      var read = 0L
      val counted = object : DigestInputStream(source, digest) {
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int =
          super.read(buffer, offset, length).also {
            if (it > 0) {
              read += it
              onBytes(read)
            }
          }
      }
      counted.use { packed ->
        target.outputStream().use { output -> GZIPInputStream(packed).copyTo(output) }
        // Gzip may stop short of the last bytes, which the checksum covers too.
        val rest = ByteArray(8 * 1024)
        while (packed.read(rest, 0, rest.size) != -1) Unit
      }
      val actual = digest.digest().joinToString("") { "%02x".format(it) }
      if (actual != sha256) {
        target.delete()
        throw IOException("The downloaded model is damaged")
      }
    }
  }
}
