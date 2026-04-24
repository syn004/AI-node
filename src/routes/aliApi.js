

const express = require("express");
const router = express.Router();
const aliService = require("../services/aliModel");
const { log } = require("../util/util");
const { writeLog } = require("../util/log");

// 文本聊天接口
router.post("/chat", async (req, res) => {
  try {
    const { messages, model, temperature = 0.7, top_p = 0.95 } = req.body;

    log.request(`收到阿里聊天请求 - 消息数量: ${messages?.length || 0}`);

    if (!messages || !Array.isArray(messages)) {
      return res
        .status(400)
        .json({ code: 400, data: { err_msg: "messages 必须为数组" } });
    }

    const result = await aliService.chatWithModel({
      messages,
      model,
      temperature,
      top_p,
    });

    // 规范并简化返回格式
    const tryParseJson = (text) => {
      if (!text || typeof text !== "string") return null;
      const s = text.trim();
      if (!(s.startsWith("{") || s.startsWith("["))) return null;
      try {
        return JSON.parse(s);
      } catch (e) {
        return null;
      }
    };

    const extractFromChoice = (choice) => {
      if (!choice) return null;
      const msg = choice.message;
      if (msg && typeof msg.content === "string") return msg.content;
      if (choice.text && typeof choice.text === "string") return choice.text;
      return null;
    };

    const extractContent = (resp) => {
      if (!resp) return "";
      if (resp.output && resp.output.choices && resp.output.choices[0]) {
        const c = resp.output.choices[0];
        if (c.message && typeof c.message.content === "string")
          return c.message.content;
        if (c.text) return c.text;
      }
      if (resp.choices && resp.choices[0]) {
        let content = extractFromChoice(resp.choices[0]);
        const parsed = tryParseJson(content);
        if (parsed) {
          const inner =
            parsed.output?.choices?.[0]?.message?.content ||
            parsed.choices?.[0]?.message?.content ||
            parsed.result ||
            parsed.content;
          if (typeof inner === "string") return inner;
        }
        if (content) return content;
      }
      if (resp.result) {
        if (typeof resp.result === "string") return resp.result;
        if (Array.isArray(resp.result) && resp.result[0]) {
          const first = resp.result[0];
          if (typeof first === "string") return first;
          return first?.content || first?.text || "";
        }
        return resp.result.content || resp.result.text || "";
      }
      if (resp.data) {
        if (typeof resp.data === "string") return resp.data;
        if (Array.isArray(resp.data) && resp.data[0])
          return resp.data[0].text || "";
        return resp.data.text || "";
      }
      return resp.message || resp.answer || "";
    };

    const extractRole = (resp) => {
      return (
        resp.output?.choices?.[0]?.message?.role ||
        resp.choices?.[0]?.message?.role ||
        resp.result?.role ||
        resp.message?.role ||
        "assistant"
      );
    };

    const extractFinish = (resp) => {
      return (
        resp.output?.choices?.[0]?.finish_reason ||
        resp.choices?.[0]?.finish_reason ||
        null
      );
    };

    const extractTokens = (resp) => {
      const usage = resp.usage || (resp.raw && resp.raw.usage) || {};
      const total = usage.total_tokens ?? usage.totalTokens ?? null;
      const output = usage.output_tokens ?? usage.outputTokens ?? null;
      const inputT = usage.input_tokens ?? usage.inputTokens ?? null;
      const cached =
        usage.prompt_tokens_details?.cached_tokens ??
        usage.promptTokensDetails?.cachedTokens ??
        0;
      return {
        input_tokens: inputT ?? 0,
        output_tokens: output ?? 0,
        cached_tokens: cached ?? 0,
        total_tokens: total ?? (inputT ?? 0) + (output ?? 0),
      };
    };

    const content = extractContent(result);
    const roleResp = extractRole(result);
    const finish = extractFinish(result);
    const tokens = extractTokens(result);

    const simplified = {
      content: content || "",
      role: roleResp || "assistant",
      finish_reason: finish,
      input_tokens: tokens.input_tokens,
      output_tokens: tokens.output_tokens,
      cached_tokens: tokens.cached_tokens,
      total_tokens: tokens.total_tokens,
    };

    // 记录日志
    const lastUserMessage = messages[messages.length - 1];
    writeLog("text_chat", req, {
      user_query: lastUserMessage ? lastUserMessage.content : "unknown",
      ai_response: simplified.content,
      tokens: tokens,
    });

    return res.json({ code: 200, data: simplified });
  } catch (err) {
    log.error(`阿里聊天接口错误: ${err.message}`);
    return res.status(500).json({ code: 500, data: { err_msg: err.message } });
  }
});

// 语音识别接口
router.post("/voice/asr", async (req, res) => {
  try {
    const audioBuffer = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(req.body);
    if (!audioBuffer || audioBuffer.length === 0) {
      return res
        .status(400)
        .json({ code: 400, data: { err_msg: "音频数据为空" } });
    }

    log.request("收到语音识别请求");
    const text = await aliService.recognizeAudio(audioBuffer);

    writeLog("voice_asr_only", req, {
      recognized_text: text,
    });

    return res.json({ code: 200, data: { text } });
  } catch (err) {
    log.error(`语音识别失败: ${err.message}`);
    return res.status(500).json({ code: 500, data: { err_msg: err.message } });
  }
});

// 文本转语音接口
router.post("/voice/tts", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) {
      return res
        .status(400)
        .json({ code: 400, data: { err_msg: "文本不能为空" } });
    }

    log.request(`收到文本转语音请求: ${text.substring(0, 50)}`);
    const audioBuffer = await aliService.synthesizeSpeech(text);

    writeLog("voice_tts_only", req, {
      text_to_speech: text,
    });

    res.setHeader("Content-Type", "audio/wav");
    return res.send(audioBuffer);
  } catch (err) {
    log.error(`文本转语音失败: ${err.message}`);
    return res.status(500).json({ code: 500, data: { err_msg: err.message } });
  }
});

module.exports = router;
