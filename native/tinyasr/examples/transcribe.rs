//! Prints the transcript of each PCM file, to try a model on a computer:
//! `cargo run --release --example transcribe -- <model.tzf> <silero_vad.onnx> <phrases|-> <file.pcm>...`

use std::path::Path;

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [model, vad, phrases, files @ ..] = args.as_slice() else {
        return Err("Expected <model.tzf> <silero_vad.onnx> <phrases|-> <file.pcm>...".to_owned());
    };
    let phrases: Vec<&str> = phrases
        .split(',')
        .map(str::trim)
        .filter(|p| *p != "-")
        .collect();
    let recognizer = t3tinyasr::Recognizer::load(Path::new(model), Path::new(vad), 4)?;
    for file in files {
        let pcm = std::fs::read(file).map_err(|error| error.to_string())?;
        println!("{}", recognizer.transcribe(&pcm, &phrases)?);
    }
    Ok(())
}
