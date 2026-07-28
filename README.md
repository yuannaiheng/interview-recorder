# 写在前面

这是我利用开源的FunASR做的一款专门服务于线上面试场景的录音和语音转写小工具，适配于Windows系统。
具体识别原理是：电脑网页出来的声音默认是面试官的说话音轨，电脑麦克风输入的声音默认是面设者自己，把这两条音轨分别做语音转文字的识别，然后再合并。工具支持新建面试录音，查看过往录音列表，查看录音详情，查看录音转写过程。
首次安装后需要联网下载FunASR到本地，文件挺大的，需要耐心等待一下。后面再使用的时候就不需要联网了，可以实现离线语音转写文字。
<img width="1788" height="1194" alt="huiyizhuanxie" src="https://github.com/user-attachments/assets/80b79958-ce16-44a9-9ed8-ea549fa00184" />
<img width="1811" height="1221" alt="huiyizhuanxie2" src="https://github.com/user-attachments/assets/41509280-051e-402e-9c5d-a0810b9739d6" />
<img width="1797" height="1208" alt="huiyizhuanxie3" src="https://github.com/user-attachments/assets/2beeed9d-568f-4868-ac36-772703a208a2" />




# 面试录音助手

Windows 本地双音轨面试录音与 FunASR 转写客户端。

它会分别录制麦克风和 Windows 系统声音，在录音结束后使用本地 FunASR 分别识别两条音轨，再按照时间戳合并为面试逐字稿。音频和文字默认只保存在本机。

## 功能

- 开始、暂停、继续和结束录音
- 同时捕获麦克风与 Windows 系统回放声音
- 分别显示两条音轨的实时音量
- 录音结束后自动启动本地 FunASR 转写
- 麦克风标记为“我”，系统声音标记为“面试官”
- 按时间戳合并双轨逐字稿
- 后台转写、进度显示和可读日志
- 关闭客户端后继续转写，重新打开自动恢复
- 录音列表、搜索、详情、双轨播放和删除
- 静音音轨正常完成并显示友好提示
- 首次启动自动安装隔离的本地转写环境
- 完成首次安装后支持断网录音和转写

## 系统要求

- Windows 10 或 Windows 11，64 位
- 建议至少 8 GB 内存
- 首次安装建议预留约 5 GB 磁盘空间
- 首次安装需要联网；完成后可以离线运行
- 推荐佩戴耳机，避免系统声音再次进入麦克风

## 普通用户

从 GitHub Releases 下载 `InterviewRecorder-Setup-0.1.0-x64.exe` 并安装。

第一次打开应用时，安装向导会自动完成：

1. 下载隔离的 Python 3.11。
2. 安装 CPU 版 PyTorch、FunASR 和内置 FFmpeg。
3. 下载 Paraformer、FSMN-VAD 和标点模型。
4. 验证模型并进入主界面。

这一过程只需完成一次，速度取决于网络和电脑性能。安装完成后不会把录音上传到云端。

## 开发运行

```powershell
npm.cmd install
powershell -ExecutionPolicy Bypass -File .\setup-funasr.ps1
npm.cmd start
```

本机已经完成依赖安装时，也可以双击 `启动面试录音助手.cmd`。

运行测试：

```powershell
npm.cmd test
```

生成 Windows 安装包：

```powershell
npm.cmd run dist
```

安装包输出到 `release` 目录。

## GitHub 自动发布

- 推送到 `main` 或创建 Pull Request 时，`.github/workflows/ci.yml` 会运行测试。
- 推送 `v0.1.0` 等版本标签时，`.github/workflows/release.yml` 会构建 Windows 安装包并创建 GitHub Release。
- 也可以在 GitHub Actions 页面手动运行发布工作流，仅生成构建产物。

## 本地数据

默认录音目录：

```text
文档/面试录音助手
```

首次安装的本地运行环境位于用户主目录下的 `.interview-recorder/runtime`。卸载应用时默认保留录音和本地模型，防止误删用户数据。

## 可选设置

- `FUNASR_DEVICE=cuda`：自行配置兼容环境后使用 NVIDIA GPU。
- `FUNASR_HOTWORDS="React 20 FastAPI 20"`：添加技术热词。
- `INTERVIEW_PYTHON=C:\path\to\python.exe`：开发时指定 FunASR Python。

## 隐私与录音授权

录音前必须取得所有参与者同意，并遵守所在地法律、公司制度和保密义务。请勿录制无权保存的敏感或机密内容。

详见 [PRIVACY.md](PRIVACY.md)。

## 开源许可

项目自身代码采用 MIT License。FunASR、Paraformer、PyTorch、FFmpeg 等第三方组件适用各自的许可证和模型许可协议，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
