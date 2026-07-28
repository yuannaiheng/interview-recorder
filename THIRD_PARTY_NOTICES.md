# 第三方组件声明

本项目自身代码采用 MIT License。安装和运行过程中还会使用以下第三方组件，它们分别受各自许可证约束：

| 组件 | 用途 | 项目与许可证 |
|---|---|---|
| Electron | Windows 桌面客户端 | https://github.com/electron/electron |
| FunASR | 语音识别框架 | https://github.com/modelscope/FunASR |
| Paraformer | 中文语音识别模型 | FunASR Model License Agreement |
| FSMN-VAD | 语音活动检测模型 | FunASR Model License Agreement |
| CT-Transformer | 标点恢复模型 | FunASR Model License Agreement |
| PyTorch / Torchaudio | CPU 模型推理 | https://github.com/pytorch/pytorch |
| imageio-ffmpeg / FFmpeg | 音频格式转换 | https://github.com/imageio/imageio-ffmpeg / https://ffmpeg.org |
| ModelScope | 首次下载模型 | https://github.com/modelscope/modelscope |

应用首次安装本地转写环境时，会从 Python、PyTorch 和 ModelScope 的官方分发地址下载上述运行组件。模型不会作为本仓库源码的一部分提交。

发布者和使用者应分别阅读并遵守上述项目当前附带的许可证与模型许可协议。本文件不是法律意见。

