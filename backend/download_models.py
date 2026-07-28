import argparse
import json
import os
import time
from pathlib import Path


def write_state(path, progress, message):
    destination = Path(path)
    temporary = destination.with_suffix(destination.suffix + ".tmp")
    temporary.write_text(
        json.dumps(
            {
                "status": "running",
                "progress": progress,
                "message": message,
                "pid": os.getpid(),
                "updatedAt": time.time(),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    temporary.replace(destination)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--models-path", required=True)
    parser.add_argument("--state", required=True)
    args = parser.parse_args()

    os.environ["MODELSCOPE_CACHE"] = args.models_path
    from modelscope import snapshot_download

    write_state(args.state, 70, "DOWNLOADING_ASR_MODEL")
    snapshot_download(
        "iic/speech_paraformer-large-vad-punc_asr_nat-zh-cn-16k-common-vocab8404-pytorch",
        revision="master",
    )
    write_state(args.state, 82, "DOWNLOADING_VAD_MODEL")
    snapshot_download(
        "iic/speech_fsmn_vad_zh-cn-16k-common-pytorch",
        revision="master",
    )
    write_state(args.state, 88, "DOWNLOADING_PUNC_MODEL")
    snapshot_download(
        "iic/punc_ct-transformer_cn-en-common-vocab471067-large",
        revision="master",
    )
    write_state(args.state, 96, "VALIDATING_MODELS")
    model_root = Path(args.models_path) / "models"
    paths = {
        "asr": model_root
        / "iic--speech_paraformer-large-vad-punc_asr_nat-zh-cn-16k-common-vocab8404-pytorch"
        / "snapshots"
        / "master",
        "vad": model_root
        / "iic--speech_fsmn_vad_zh-cn-16k-common-pytorch"
        / "snapshots"
        / "master",
        "punc": model_root
        / "iic--punc_ct-transformer_cn-en-common-vocab471067-large"
        / "snapshots"
        / "master",
    }
    for name, model_path in paths.items():
        if not (model_path / "model.pt").exists():
            raise RuntimeError(f"{name} model is incomplete: {model_path}")

    marker = Path(args.models_path) / "models-ready.json"
    marker.write_text(
        json.dumps(
            {
                "ready": True,
                "model": "paraformer-zh",
                "paths": {name: str(value) for name, value in paths.items()},
                "createdAt": time.time(),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
