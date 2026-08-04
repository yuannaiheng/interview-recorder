import argparse
import difflib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import traceback
import wave
from pathlib import Path


CHUNK_SECONDS = int(os.getenv("FUNASR_CHUNK_SECONDS", "180"))


def normalize_text(text):
    text = re.sub(r"<\|[^>]+\|>", "", text or "")
    return re.sub(r"\s+", " ", text).strip()


def simplify_for_duplicate_check(text):
    value = normalize_text(text).lower()
    value = re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]+", "", value)
    value = re.sub(r"[嗯啊呃额]+", "", value)
    return value


def text_similarity(left, right):
    left_value = simplify_for_duplicate_check(left)
    right_value = simplify_for_duplicate_check(right)
    if len(left_value) < 8 or len(right_value) < 8:
        return 0.0
    return difflib.SequenceMatcher(None, left_value, right_value).ratio()


def containment_similarity(left, right):
    left_value = simplify_for_duplicate_check(left)
    right_value = simplify_for_duplicate_check(right)
    if len(left_value) < 4 or len(right_value) < 4:
        return 0.0
    matcher = difflib.SequenceMatcher(None, left_value, right_value)
    common = sum(block.size for block in matcher.get_matching_blocks())
    return common / max(1, min(len(left_value), len(right_value)))


def overlap_ratio(left, right):
    left_start = float(left.get("start", 0) or 0)
    left_end = float(left.get("end", left_start) or left_start)
    right_start = float(right.get("start", 0) or 0)
    right_end = float(right.get("end", right_start) or right_start)
    overlap = max(0.0, min(left_end, right_end) - max(left_start, right_start))
    shorter = max(0.1, min(left_end - left_start, right_end - right_start))
    return overlap / shorter


def interval_gap(left, right):
    left_start = float(left.get("start", 0) or 0)
    left_end = float(left.get("end", left_start) or left_start)
    right_start = float(right.get("start", 0) or 0)
    right_end = float(right.get("end", right_start) or right_start)
    if left_end < right_start:
        return right_start - left_end
    if right_end < left_start:
        return left_start - right_end
    return 0.0


def remove_cross_track_echoes(microphone_segments, system_segments):
    filtered_microphone = []
    removed = []
    for microphone in microphone_segments:
        duplicate = None
        for system in system_segments:
            start_gap = abs(float(microphone.get("start", 0) or 0) - float(system.get("start", 0) or 0))
            nearby = min(start_gap, interval_gap(microphone, system))
            if nearby > 12.0 and overlap_ratio(microphone, system) < 0.2:
                continue
            similarity = text_similarity(microphone.get("text", ""), system.get("text", ""))
            containment = containment_similarity(microphone.get("text", ""), system.get("text", ""))
            if similarity >= 0.58 or containment >= 0.62:
                duplicate = system
                break
        if duplicate:
            removed.append(microphone)
        else:
            filtered_microphone.append(microphone)
    return filtered_microphone, removed


def timestamps_to_segments(result, speaker, offset=0.0):
    if not result:
        return []
    item = result[0] if isinstance(result, list) else result
    text = normalize_text(item.get("text", ""))
    timestamps = item.get("timestamp") or item.get("timestamps") or []

    if not timestamps:
        return [{"start": offset, "end": offset, "speaker": speaker, "text": text}] if text else []

    words = []
    plain_tokens = re.findall(r"[\u4e00-\u9fff]|[A-Za-z0-9][A-Za-z0-9._+#/-]*|[，。！？；：,.!?;:]", text)
    for index, stamp in enumerate(timestamps):
        if not isinstance(stamp, (list, tuple)) or len(stamp) < 2:
            continue
        token = plain_tokens[index] if index < len(plain_tokens) else ""
        words.append({
            "start": offset + float(stamp[0]) / 1000,
            "end": offset + float(stamp[1]) / 1000,
            "text": token,
        })

    segments = []
    current = None
    for word in words:
        if current is None:
            current = {
                "start": word["start"],
                "end": word["end"],
                "speaker": speaker,
                "text": word["text"],
            }
        else:
            current["end"] = word["end"]
            current["text"] += word["text"]

        sentence_end = bool(re.search(r"[。！？!?]$", word["text"]))
        too_long = current["end"] - current["start"] >= 18
        if sentence_end or too_long:
            current["text"] = current["text"].strip()
            if current["text"]:
                segments.append(current)
            current = None

    if current and current["text"].strip():
        current["text"] = current["text"].strip()
        segments.append(current)

    if not segments and text:
        end = offset + (float(timestamps[-1][1]) / 1000 if timestamps else 0.0)
        segments.append({"start": offset, "end": end, "speaker": speaker, "text": text})
    return segments


def convert_to_wav(source, destination):
    import imageio_ffmpeg

    command = [
        imageio_ffmpeg.get_ffmpeg_exe(),
        "-y",
        "-i",
        str(source),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        str(destination),
    ]
    completed = subprocess.run(
        command,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if completed.returncode != 0:
        raise RuntimeError(f"音频转换失败：{completed.stderr[-800:]}")


def split_wav(source, chunk_directory, chunk_seconds=CHUNK_SECONDS):
    chunks = []
    with wave.open(str(source), "rb") as reader:
        params = reader.getparams()
        rate = reader.getframerate()
        frames_per_chunk = max(1, int(rate * chunk_seconds))
        index = 0
        while True:
            frames = reader.readframes(frames_per_chunk)
            if not frames:
                break
            chunk_path = Path(chunk_directory) / f"{Path(source).stem}-{index:04d}.wav"
            with wave.open(str(chunk_path), "wb") as writer:
                writer.setparams(params)
                writer.writeframes(frames)
            chunks.append((chunk_path, index * chunk_seconds))
            index += 1
    return chunks


def transcribe_chunks(model, chunks, speaker, progress, start_progress, end_progress, label):
    segments = []
    total = max(1, len(chunks))
    for index, (chunk_path, offset) in enumerate(chunks, start=1):
        step_progress = start_progress + int((end_progress - start_progress) * (index - 1) / total)
        progress(step_progress, f"{label}（{index}/{total}）")
        result = model.generate(
            input=str(chunk_path),
            batch_size_s=60,
            hotword=os.getenv("FUNASR_HOTWORDS", ""),
        )
        segments.extend(timestamps_to_segments(result, speaker, offset=offset))
    progress(end_progress, f"{label}完成")
    return segments


def atomic_write_json(file_path, value):
    destination = Path(file_path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(destination)


def create_progress_writer(state_path):
    history = []
    if state_path and Path(state_path).exists():
        try:
            previous = json.loads(Path(state_path).read_text(encoding="utf-8"))
            history = previous.get("history", [])
        except Exception:
            history = []

    def update(progress, message, status="running", **extra):
        if not state_path:
            return
        now = time.time()
        if not history or (
            history[-1].get("progress") != progress
            or history[-1].get("message") != message
            or history[-1].get("status") != status
        ):
            history.append({"time": now, "progress": progress, "message": message, "status": status})
        atomic_write_json(
            state_path,
            {
                "status": status,
                "progress": progress,
                "message": message,
                "pid": os.getpid(),
                "updatedAt": now,
                "history": history,
                **extra,
            },
        )

    return update


def resolve_models():
    cache_root = Path(os.getenv("MODELSCOPE_CACHE", ""))
    marker = cache_root / "models-ready.json"
    if marker.exists():
        try:
            configured = json.loads(marker.read_text(encoding="utf-8")).get("paths", {})
            if all(Path(configured[name]).exists() for name in ("asr", "vad", "punc")):
                return configured["asr"], configured["vad"], configured["punc"], True
        except Exception:
            pass

    model_root = cache_root / "models"
    candidates = {
        "asr": model_root
        / "iic--speech_paraformer-large-vad-punc_asr_nat-zh-cn-16k-common-vocab8404-pytorch"
        / "snapshots"
        / "master",
        "vad": model_root / "iic--speech_fsmn_vad_zh-cn-16k-common-pytorch" / "snapshots" / "master",
        "punc": model_root / "iic--punc_ct-transformer_cn-en-common-vocab471067-large" / "snapshots" / "master",
    }
    if all((value / "model.pt").exists() for value in candidates.values()):
        return str(candidates["asr"]), str(candidates["vad"]), str(candidates["punc"]), True
    return (
        "iic/speech_paraformer-large-vad-punc_asr_nat-zh-cn-16k-common-vocab8404-pytorch",
        "fsmn-vad",
        "ct-punc",
        False,
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--microphone", required=True)
    parser.add_argument("--system", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--state")
    args = parser.parse_args()
    progress = create_progress_writer(args.state)
    progress(2, "正在初始化 FunASR 环境")

    try:
        from funasr import AutoModel
    except ImportError:
        message = "FunASR 未安装，请先完成本地转写环境安装。"
        print(message, file=sys.stderr)
        progress(0, "FunASR 未安装", status="failed", error=message)
        return 2

    try:
        progress(3, "后台任务已启动")
        print("正在使用本地 FunASR 模型。", flush=True)
        asr_model, vad_model, punc_model, offline = resolve_models()
        model_name = "paraformer-zh-local" if offline else asr_model
        progress(10, "正在加载 FunASR 模型")
        model = AutoModel(
            model=asr_model,
            vad_model=vad_model,
            punc_model=punc_model,
            device=os.getenv("FUNASR_DEVICE", "cpu"),
            disable_update=True,
        )

        with tempfile.TemporaryDirectory(prefix="interview-audio-") as temporary_directory:
            temporary_path = Path(temporary_directory)
            microphone_wav = temporary_path / "microphone.wav"
            system_wav = temporary_path / "system.wav"
            progress(45, "正在准备双音轨音频")
            print("正在准备双音轨音频...", flush=True)
            convert_to_wav(args.microphone, microphone_wav)
            convert_to_wav(args.system, system_wav)

            microphone_chunks = split_wav(microphone_wav, temporary_path)
            system_chunks = split_wav(system_wav, temporary_path)

            print("正在识别麦克风音轨...", flush=True)
            microphone_segments = transcribe_chunks(
                model, microphone_chunks, "我", progress, 55, 75, "正在识别麦克风音轨"
            )
            print("正在识别系统声音音轨...", flush=True)
            system_segments = transcribe_chunks(
                model, system_chunks, "面试官", progress, 76, 90, "正在识别系统声音音轨"
            )

        progress(92, "正在合并转写结果")
        microphone_segments, suppressed_echo_segments = remove_cross_track_echoes(
            microphone_segments,
            system_segments,
        )
        segments = sorted(
            microphone_segments + system_segments,
            key=lambda segment: (segment["start"], segment["end"]),
        )
        empty_tracks = []
        if not microphone_segments:
            empty_tracks.append("microphone")
        if not system_segments:
            empty_tracks.append("system")

        output = {
            "model": model_name,
            "segments": segments,
            "empty": not segments,
            "emptyTracks": empty_tracks,
            "message": "没有声音，暂无转写内容" if not segments else None,
            "suppressedEchoSegments": len(suppressed_echo_segments),
            "tracks": {"microphone": microphone_segments, "system": system_segments},
        }
        atomic_write_json(args.output, output)
        progress(
            100,
            "没有声音，暂无转写内容" if not segments else "转写完成",
            status="completed",
            empty=not segments,
        )
        print("转写完成。", flush=True)
        return 0
    except Exception as error:
        message = str(error) or error.__class__.__name__
        traceback.print_exc()
        progress(0, "转写失败", status="failed", error=message)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
