#!/usr/bin/env python3
"""Generate English chapter voiceover with synced subtitle timings, upbeat BGM, and mux 1080p MP4."""

import argparse
import asyncio
import json
import math
import os
import re
import struct
import subprocess
import wave
from pathlib import Path

import edge_tts
import imageio_ffmpeg


def get_audio_duration(ffmpeg_bin: str, media_path: str) -> float:
    proc = subprocess.run(
        [ffmpeg_bin, "-i", media_path],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", proc.stderr)
    if not match:
        return 0.0
    hours, mins, secs = int(match.group(1)), int(match.group(2)), float(match.group(3))
    return hours * 3600 + mins * 60 + secs


async def synthesize_segment_edge(text: str, out_mp3: Path, rate: str = "+6%") -> None:
    comm = edge_tts.Communicate(
        text,
        voice="en-US-AriaNeural",
        rate=rate,
        pitch="+4Hz",
    )
    await comm.save(str(out_mp3))


def synthesize_segment_fallback_say(ffmpeg_bin: str, text: str, out_mp3: Path) -> None:
    tmp_aiff = out_mp3.with_suffix(".aiff")
    subprocess.run(
        ["/usr/bin/say", "-v", "Samantha", "-r", "185", "-o", str(tmp_aiff), text],
        check=True,
    )
    subprocess.run(
        [ffmpeg_bin, "-y", "-i", str(tmp_aiff), "-codec:a", "libmp3lame", "-b:a", "192k", str(out_mp3)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=True,
    )
    tmp_aiff.unlink(missing_ok=True)


def synthesize_marimba_bgm(out_wav: Path, total_seconds: float, sample_rate: int = 44100) -> None:
    """Synthesize a bright, cheerful Duolingo-inspired marimba pentatonic loop."""
    pattern = [
        523.25, 659.25, 783.99, 1046.50,
        587.33, 783.99, 987.77, 1174.66,
        440.00, 523.25, 659.25, 880.00,
        349.23, 440.00, 523.25, 698.46,
    ]
    bass_notes = [261.63, 196.00, 220.00, 174.61]
    step_dur = 0.25
    total_samples = int(math.ceil(total_seconds * sample_rate))

    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)

        chunk_size = 4096
        for start in range(0, total_samples, chunk_size):
            end = min(total_samples, start + chunk_size)
            frames = bytearray()
            for i in range(start, end):
                t = i / sample_rate
                step_idx = int(t / step_dur)
                local_t = t - step_idx * step_dur
                freq = pattern[step_idx % len(pattern)]
                bass_freq = bass_notes[(step_idx // 4) % len(bass_notes)]

                env_m = math.exp(-local_t * 14.0) * min(1.0, local_t * 220.0)
                marimba = env_m * (
                    0.70 * math.sin(2 * math.pi * freq * t)
                    + 0.22 * math.sin(2 * math.pi * (freq * 2.0) * t)
                )

                bar_t = t - (step_idx // 4) * (step_dur * 4)
                env_b = math.exp(-bar_t * 3.2) * min(1.0, bar_t * 90.0)
                bass = env_b * 0.35 * math.sin(2 * math.pi * bass_freq * t)

                val_l = max(-0.9, min(0.9, marimba * 0.52 + bass * 0.48))
                val_r = max(-0.9, min(0.9, marimba * 0.48 + bass * 0.52))
                frames += struct.pack("<hh", int(val_l * 32767), int(val_r * 32767))
            wf.writeframes(bytes(frames))


def split_sentences(chapter: dict) -> list[str]:
    if chapter.get("segments"):
        return [s.strip() for s in chapter["segments"] if s.strip()]
    raw = chapter.get("text", "").strip()
    parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+", raw) if p.strip()]
    return parts if parts else [raw]


def cmd_tts(args: argparse.Namespace) -> None:
    ffmpeg_bin = imageio_ffmpeg.get_ffmpeg_exe()
    manifest_in = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    work_dir = Path(args.workdir)
    work_dir.mkdir(parents=True, exist_ok=True)

    timed_chapters = []
    chapter_wavs = []
    cursor = 0.0

    for idx, ch in enumerate(manifest_in):
        sentences = split_sentences(ch)
        seg_wavs = []
        subtitles = []
        ch_offset = 0.0

        # Lead-in silence before first spoken word in each chapter
        lead_wav = work_dir / f"ch_{idx:02d}_lead.wav"
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=r=44100:cl=stereo",
                "-t",
                "0.35",
                str(lead_wav),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
        )
        seg_wavs.append(lead_wav)
        ch_offset += 0.35

        for s_idx, sentence in enumerate(sentences):
            raw_mp3 = work_dir / f"ch_{idx:02d}_seg_{s_idx:02d}.mp3"
            try:
                asyncio.run(synthesize_segment_edge(sentence, raw_mp3))
            except Exception as exc:
                print(f"[warn] edge-tts failed on chapter {idx}.{s_idx}, falling back to macOS say: {exc}")
                synthesize_segment_fallback_say(ffmpeg_bin, sentence, raw_mp3)

            seg_dur = get_audio_duration(ffmpeg_bin, str(raw_mp3))
            padded_seg = work_dir / f"ch_{idx:02d}_seg_{s_idx:02d}.wav"
            seg_slot = round(seg_dur + 0.18, 2)
            subprocess.run(
                [
                    ffmpeg_bin,
                    "-y",
                    "-i",
                    str(raw_mp3),
                    "-af",
                    f"apad=whole_dur={seg_slot:.2f}",
                    "-ar",
                    "44100",
                    "-ac",
                    "2",
                    str(padded_seg),
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=True,
            )
            seg_wavs.append(padded_seg)
            subtitles.append(
                {
                    "text": sentence,
                    "offsetSec": round(ch_offset, 2),
                    "durationSec": seg_slot,
                }
            )
            ch_offset += seg_slot

        slot_dur = round(max(ch_offset + 0.85, float(ch.get("minSeconds", 12.0))), 2)
        tail_dur = round(max(0.10, slot_dur - ch_offset), 2)
        tail_wav = work_dir / f"ch_{idx:02d}_tail.wav"
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=r=44100:cl=stereo",
                "-t",
                f"{tail_dur:.2f}",
                str(tail_wav),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
        )
        seg_wavs.append(tail_wav)

        ch_concat = work_dir / f"ch_{idx:02d}_concat.txt"
        ch_concat.write_text("\n".join(f"file '{p.resolve()}'" for p in seg_wavs), encoding="utf-8")
        ch_wav = work_dir / f"ch_{idx:02d}_full.wav"
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(ch_concat),
                "-c:a",
                "pcm_s16le",
                str(ch_wav),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
        )

        chapter_wavs.append(ch_wav)
        timed_chapters.append(
            {
                "id": ch["id"],
                "title": ch["title"],
                "caption": ch["caption"],
                "startSec": round(cursor, 2),
                "speechSec": round(ch_offset, 2),
                "durationSec": slot_dur,
                "subtitles": subtitles,
            }
        )
        cursor += slot_dur

    if cursor > 177.0:
        raise RuntimeError(f"Narrated timeline ({cursor:.2f}s) exceeds 177s safety margin under 3 minutes.")

    concat_list = work_dir / "voice_concat.txt"
    concat_list.write_text("\n".join(f"file '{p.resolve()}'" for p in chapter_wavs), encoding="utf-8")
    voice_wav = work_dir / "voiceover_full.wav"
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_list),
            "-c:a",
            "pcm_s16le",
            str(voice_wav),
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=True,
    )

    out_manifest = work_dir / "manifest_timed.json"
    out_manifest.write_text(
        json.dumps(
            {
                "totalDurationSec": round(cursor, 2),
                "voiceoverPath": str(voice_wav.resolve()),
                "chapters": timed_chapters,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(json.dumps({"totalDurationSec": round(cursor, 2), "manifestPath": str(out_manifest.resolve())}))


def cmd_mux(args: argparse.Namespace) -> None:
    ffmpeg_bin = imageio_ffmpeg.get_ffmpeg_exe()
    work_dir = Path(args.workdir)
    video_dur = get_audio_duration(ffmpeg_bin, args.video)
    voice_dur = get_audio_duration(ffmpeg_bin, args.voiceover)
    target_dur = min(max(video_dur, voice_dur), 179.0)

    bgm_wav = work_dir / "bgm_loop.wav"
    synthesize_marimba_bgm(bgm_wav, target_dur + 2.0)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    filter_complex = (
        "[1:a]volume=1.10,aresample=48000[vo];"
        "[2:a]volume=0.09,aresample=48000[bgm];"
        f"[vo][bgm]amix=inputs=2:duration=first:dropout_transition=2,afade=t=out:st={max(0, target_dur - 1.5):.2f}:d=1.4[aout]"
    )

    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            args.video,
            "-i",
            args.voiceover,
            "-i",
            str(bgm_wav),
            "-filter_complex",
            filter_complex,
            "-map",
            "0:v:0",
            "-map",
            "[aout]",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-r",
            "30",
            "-s",
            "1920x1080",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-t",
            f"{target_dur:.2f}",
            "-movflags",
            "+faststart",
            str(out_path),
        ],
        check=True,
    )

    final_dur = get_audio_duration(ffmpeg_bin, str(out_path))
    size_mb = round(os.path.getsize(out_path) / (1024 * 1024), 2)
    print(json.dumps({"output": str(out_path), "durationSec": final_dur, "sizeMb": size_mb}))


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_tts = sub.add_parser("tts")
    p_tts.add_argument("--manifest", required=True)
    p_tts.add_argument("--workdir", required=True)

    p_mux = sub.add_parser("mux")
    p_mux.add_argument("--video", required=True)
    p_mux.add_argument("--voiceover", required=True)
    p_mux.add_argument("--workdir", required=True)
    p_mux.add_argument("--output", required=True)

    args = parser.parse_args()
    if args.cmd == "tts":
        cmd_tts(args)
    else:
        cmd_mux(args)


if __name__ == "__main__":
    main()
