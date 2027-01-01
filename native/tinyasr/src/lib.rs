//! Fork: the Android bridge to TinyASR, Telegram's on-device speech recognizer.

#[cfg(target_os = "android")]
mod android;

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;

use tinyasr::{DEFAULT_BEAM, Models, Transcription};

const LANGUAGE: &str = "en";

pub struct Recognizer(Models);

impl Recognizer {
    pub fn load(model: &Path, vad: &Path, threads: usize) -> Result<Self, String> {
        guarded(|| {
            let mut models = Models::load_file(model, vad).map_err(str::to_owned)?;
            models.set_threads(threads);
            Ok(Self(models))
        })
    }

    /// Transcribes 16 kHz mono signed 16-bit little-endian PCM. `phrases` are words to favour.
    pub fn transcribe(&self, pcm: &[u8], phrases: &[&str]) -> Result<String, String> {
        guarded(|| {
            let samples: Vec<f32> = pcm
                .chunks_exact(2)
                .map(|bytes| f32::from(i16::from_le_bytes([bytes[0], bytes[1]])) / 32768.0)
                .collect();
            let mut transcription = Transcription::new(&self.0, LANGUAGE, DEFAULT_BEAM)?;
            transcription.set_context_phrases(phrases, 0.0);
            transcription.push(&samples);
            transcription.finish();
            let mut text = String::new();
            for word in transcription.by_ref().flatten() {
                if !word.join && !text.is_empty() {
                    text.push(' ');
                }
                text.push_str(&word.text);
            }
            Ok(text)
        })
    }
}

fn guarded<T>(body: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    catch_unwind(AssertUnwindSafe(body))
        .unwrap_or_else(|_| Err("The speech recognizer stopped unexpectedly".to_owned()))
}
