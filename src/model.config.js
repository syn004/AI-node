

const BAIDU_API = {
  CHECK_TOKEN: "https://aip.baidubce.com/oauth/2.0/token", // 模型访问令牌
  AUDIO_TO_TEXT: "https://vop.baidu.com/server_api", // 语音识别转文本
  CHART_API: "https://qianfan.baidubce.com/v2/chat/completions", // 大模型千帆平台V2接口
  TEXT_TO_SPEECH: "https://tsn.baidu.com/text2audio", // 文本转语音
};

const ALI_API = {
  CHECK_TOKEN: "https://nls-meta.cn-shanghai.aliyuncs.com/auth/v1/token", // 模型访问令牌
  CHART_API:
    "https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation", // 文本接口
  NLS_TOKEN_API: "https://nls-meta.cn-shanghai.aliyuncs.com", // nls 获取 token 接口
  WSS: "wss://dashscope.aliyuncs.com/api-ws/v1/inference/", // websocket 接口
  TTS_URL: "https://nls-gateway.cn-shanghai.aliyuncs.com/stream/v1/tts", // 实时 TTS
  COMPATIBLE_MODE_URL: "https://dashscope.aliyuncs.com/compatible-mode/v1", // 兼容模式接口
};

module.exports = {
  BAIDU_API,
  ALI_API,
};
