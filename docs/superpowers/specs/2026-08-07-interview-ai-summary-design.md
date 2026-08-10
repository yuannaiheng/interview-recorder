# 面试 AI 总结设计

## 目标

每次本地转写完成后，使用可配置的 OpenAI-compatible Chat Completions API 自动生成中文面试总结，并在录音详情页展示。AI 总结失败不影响录音、转写和查看原始逐字稿。

## 总结内容

返回结构固定为：

```json
{
  "overview": "面试概览",
  "keyQuestions": ["关键问题"],
  "answerHighlights": ["我的回答亮点"],
  "improvementSuggestions": ["可改进点"],
  "followUps": ["后续跟进事项"],
  "generatedAt": "ISO 时间",
  "method": "ai"
}
```

## 配置与隐私

应用设置中提供 API 地址、模型名和 API Key；默认不启用云端总结。只有用户主动配置并启用后，才会把逐字稿发送到指定服务。API Key 仅保存到本机 Electron safeStorage 可用时的加密存储，否则给出明确提示。API 请求超时、鉴权失败或网络断开时，保留失败状态和可读错误，不阻塞后台转写。

## 触发与持久化

转写状态变为 completed 且有 segments 后自动触发一次总结；空音轨显示“没有声音，暂无总结内容”。总结保存到 transcript.summary，并支持详情页按钮重新生成。已有完成转写但没有 summary 的记录在打开详情时可手动生成。

## 非目标

本版本不新增本地大模型，不改变 FunASR 转写流程，不自动上传录音文件，只发送文本逐字稿。
