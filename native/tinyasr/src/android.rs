//! JNI functions of `com.margelo.nitro.app.t3voice.TinyAsrNative`. Kotlin calls them all from one thread.

use std::path::Path;

use jni::JNIEnv;
use jni::objects::{JByteArray, JClass, JObjectArray, JString};
use jni::sys::{jlong, jstring};

use crate::Recognizer;

#[unsafe(no_mangle)]
pub extern "system" fn Java_com_margelo_nitro_app_t3voice_TinyAsrNative_load<'a>(
    mut env: JNIEnv<'a>,
    _: JClass<'a>,
    model: JString<'a>,
    vad: JString<'a>,
) -> jlong {
    let result = (|| {
        let model: String = env.get_string(&model).map_err(text)?.into();
        let vad: String = env.get_string(&vad).map_err(text)?.into();
        Recognizer::load(Path::new(&model), Path::new(&vad), pin_to_big_cores())
    })();
    match result {
        Ok(recognizer) => Box::into_raw(Box::new(recognizer)) as jlong,
        Err(message) => {
            throw(&mut env, message);
            0
        }
    }
}

/// # Safety
/// `handle` must come from `load` and not have been freed.
#[unsafe(no_mangle)]
pub unsafe extern "system" fn Java_com_margelo_nitro_app_t3voice_TinyAsrNative_transcribe<'a>(
    mut env: JNIEnv<'a>,
    _: JClass<'a>,
    handle: jlong,
    pcm: JByteArray<'a>,
    phrases: JObjectArray<'a>,
) -> jstring {
    let recognizer = unsafe { &*(handle as *const Recognizer) };
    let result = (|| {
        let pcm = env.convert_byte_array(&pcm).map_err(text)?;
        let count = env.get_array_length(&phrases).map_err(text)?;
        let mut words: Vec<String> = Vec::new();
        for index in 0..count {
            let phrase = env
                .get_object_array_element(&phrases, index)
                .map_err(text)?;
            let phrase = env.auto_local(JString::from(phrase));
            words.push(env.get_string(&phrase).map_err(text)?.into());
        }
        let words: Vec<&str> = words.iter().map(String::as_str).collect();
        let transcript = recognizer.transcribe(&pcm, &words)?;
        env.new_string(transcript).map_err(text)
    })();
    match result {
        Ok(transcript) => transcript.into_raw(),
        Err(message) => {
            throw(&mut env, message);
            std::ptr::null_mut()
        }
    }
}

/// # Safety
/// `handle` must come from `load` and not have been freed.
#[unsafe(no_mangle)]
pub unsafe extern "system" fn Java_com_margelo_nitro_app_t3voice_TinyAsrNative_free<'a>(
    _: JNIEnv<'a>,
    _: JClass<'a>,
    handle: jlong,
) {
    drop(unsafe { Box::from_raw(handle as *mut Recognizer) });
}

fn text(error: jni::errors::Error) -> String {
    error.to_string()
}

fn throw(env: &mut JNIEnv, message: String) {
    // A Java exception is already pending when a JNI call failed; keep that one.
    if !env.exception_check().unwrap_or(false) {
        let _ = env.throw_new("java/lang/IllegalStateException", message);
    }
}

/// Keeps the calling thread, and the recognizer's threads it starts, on the fastest cores, as
/// tinyasr.h advises: its steps wait for their slowest thread. Returns how many threads to use.
fn pin_to_big_cores() -> usize {
    let capacities: Vec<u32> = (0..)
        .map_while(|cpu| {
            let path = format!("/sys/devices/system/cpu/cpu{cpu}/cpu_capacity");
            std::fs::read_to_string(path).ok()
        })
        .map(|capacity| capacity.trim().parse().unwrap_or(0))
        .collect();
    let fastest = capacities.iter().copied().max().unwrap_or(0);
    if fastest == 0 {
        return 1;
    }
    let big: Vec<usize> = (0..capacities.len())
        .filter(|&cpu| capacities[cpu] * 10 >= fastest * 9)
        .collect();
    unsafe {
        let mut set: libc::cpu_set_t = std::mem::zeroed();
        for &cpu in &big {
            libc::CPU_SET(cpu, &mut set);
        }
        libc::sched_setaffinity(0, size_of::<libc::cpu_set_t>(), &set);
    }
    big.len().min(4)
}
