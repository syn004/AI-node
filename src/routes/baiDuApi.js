

const express = require("express");
const router = express.Router();
const multer = require("multer");
const storage = multer.memoryStorage();
const upload = multer({ storage });
const modelService = require("../services/baiDuModel");
const { log, colors, getAudioInfo } = require("../util/util");

// 转发到百度大模型的路由
router.post("/chat", async (req, res) => {
  try {
    const { messages, temperature = 0.7, top_p = 0.95 } = req.body;

    log.request(`收到聊天请求 - 消息数量: ${messages?.length || 0}`);

    if (!messages || !Array.isArray(messages)) {
      log.warn("参数错误: messages必须是一个数组");
      return res.status(400).json({
        error: "参数错误",
        message: "messages必须是一个数组",
      });
    }

    // 调用百度大模型服务
    const result = await modelService.chatWithModel({
      messages,
      temperature,
      top_p,
    });
    // 返回结果给前端（统一包装）
    res.json({ code: 200, data: result });
  } catch (error) {
    res
      .status(500)
      .json({ code: 500, data: { err_msg: error.message || "未知错误" } });
  }
});

// 主接口：接收语音 → ASR → 大模型 → 返回文本（或语音）
router.post("/chat/model", upload.single("audio"), async (req, res) => {
  try {
    log.request("收到语音聊天请求");

    if (!req.file) {
      log.warn("未上传音频文件");
      return res.status(400).json({ error: "未上传音频文件" });
    }

    log.info(`音频文件信息: ${req.file.originalname} (${req.file.size} bytes)`);

    // 1. 语音转文字（假设是 PCM 格式，16k）
    // 注意：uni-app 录音默认是 mp3 或 aac，需转为 pcm 或使用对应 dev_pid
    // 这里简化处理，假设你录的是 pcm；否则需用 ffmpeg 转码
    const text = await modelService.speechToTextWithParams(
      req.file.buffer,
      1537,
      16000,
    );
    log.info(`识别到的文字: ${text}`);

    // 2. 调用大模型
    log.info("调用大模型生成回复...");
    const reply = await modelService.callErnieBot(text);

    // 3. （可选）转为语音
    // const audioBuffer = await modelService.textToSpeech(reply);

    log.response("语音聊天处理完成");
    // 返回文本回复（统一包装）
    res.json({ code: 200, data: { text, reply } });

    // 如果要返回语音：
    // res.set('Content-Type', 'audio/mp3');
    // res.send(audioBuffer);
  } catch (err) {
    log.error(`语音聊天处理失败: ${err.message}`);
    console.error(`${colors.dim}详细错误:${colors.reset}`, err);
    res.status(500).json({ code: 500, data: { err_msg: err.message } });
  }
});

// 文字转成语音
router.post("/chat/text/audio", async (req, res) => {
  try {
    const { text } = req.body;

    if (!text) {
      log.warn("参数错误: text不能为空");
      return res.status(400).json({
        error: "参数错误",
        message: "text不能为空",
      });
    }
    // 调用文字转语音服务
    const audioBuffer = await modelService.textToSpeech(text);

    log.response("文字转语音处理完成");
    // 返回语音数据
    res.set("Content-Type", "audio/mp3");
    res.send(audioBuffer);
  } catch (err) {
    res.status(500).json({ code: 500, data: { err_msg: err.message } });
  }
});

// 语音转成文字
router.post("/chat/audio/text", async (req, res) => {
  try {
    const { audio } = req.body;
    if (!audio) {
      // 按前端校验格式返回
      return res
        .status(400)
        .json({ code: 400, data: { err_no: 3300, err_msg: "audio不能为空" } });
    }

    let audioBuffer = Buffer.from(audio, "base64");

    // 👇 自动检测真实采样率和格式
    const info = await getAudioInfo(audioBuffer);
    console.log("音频信息:", info); // 如 { format: 'wav', sampleRate: 44100 }

    // 根据真实采样率选择 dev_pid 和 rate
    let dev_pid, rate;
    if (info.sampleRate === 8000) {
      dev_pid = 1536;
      rate = 8000;
    } else if ([16000, 44100, 48000].includes(info.sampleRate)) {
      dev_pid = 1537;
      rate = 16000; // 百度要求：只要不是 8000，都用 16000 + dev_pid=1537
    } else {
      return res
        .status(400)
        .json({ error: "不支持的采样率: " + info.sampleRate });
    }

    // 调用语音识别（传入正确的 rate 和 dev_pid）
    const text = await modelService.speechToTextWithParams(
      audioBuffer,
      dev_pid,
      rate,
    );
    // 返回与百度接口兼容的结构，方便前端按 err_no 判定
    return res.json({ code: 200, data: { err_no: 0, result: [text] } });
  } catch (err) {
    // 如果是从百度代理来的错误对象（包含 err_no/err_msg），直接转发至前端 data
    if (err && err.response && err.response.data) {
      return res.json({ code: 200, data: err.response.data });
    }
    return res.status(500).json({ code: 500, data: { err_msg: err.message } });
  }
});

module.exports = router;
