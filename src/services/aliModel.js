const { axiosInstance, log, colors, getNlsToken } = require("../util/util");
const { ALI_API } = require("../model.config");
const WebSocket = require("ws");
const { writeVoiceLog } = require("../util/log");

const { ALI_API_KEY, ALI_APP_KEY } = process.env;

/**
 * 文本聊天接口
 * 使用阿里云通义千问API进行文本对话
 * @param {Object} options - 请求选项
 * @param {Array} options.messages - 对话消息数组
 * @param {string} options.model - 使用的模型名称，默认为"qwen-max"
 * @returns {Promise<Object>} API响应数据
 */
async function chatWithModel({ messages, model = "qwen-max" } = {}) {
  // 构建请求负载
  const payload = {
    model,
    input: { messages },
    parameters: { result_format: "message" }, // 返回格式为消息格式
  };

  // 发送POST请求到阿里云API
  const res = await axiosInstance.post(ALI_API.CHART_API, payload, {
    headers: { Authorization: `Bearer ${ALI_API_KEY}` }, // 设置认证头
  });

  // 记录API调用日志
  log.api(`调用千问大模型生成回复: ${JSON.stringify(res.data)}`);
  return res.data;
}

/**
 * 语音合成 (TTS)
 * 将文本转换为语音
 * @param {string} text - 要合成的文本
 * @returns {Promise<ArrayBuffer|null>} 合成的音频数据，失败时返回null
 */
async function synthesizeSpeech(text) {
  log.api(`正在合成语音(TTS): "${text.substring(0, 15)}..."`);
  try {
    // 获取NLS Token用于认证
    const tokenData = await getNlsToken();
    // 提取Token ID，兼容多种返回格式
    const token = tokenData.Token?.Id || tokenData.Id || tokenData.Token;

    // 验证Token有效性
    if (!token || typeof token !== "string") {
      throw new Error("无法获取有效的 NLS Token");
    }

    // 发送TTS请求到阿里云API
    const res = await axiosInstance.post(
      ALI_API.TTS_URL,
      {
        appkey: ALI_APP_KEY, // 应用密钥
        token: token, // 认证Token
        text: text, // 要合成的文本
        voice: "xiaobei", // 声音类型（小贝音色）
        format: "mp3", // 输出格式
        sample_rate: 16000, // 采样率
        volume: 80, // 音量
        // speech_rate: 20,       // 语速（已注释，可选）
        // pitch_rate: 110,       // 音调（已注释，可选）
      },
      {
        headers: { "Content-Type": "application/json" }, // 请求头
        responseType: "arraybuffer", // 响应类型为二进制数据
      },
    );
    log.success("TTS 合成成功，大小: " + res.data.length);
    return res.data;
  } catch (error) {
    // 处理错误响应
    const errMsg = error.response?.data
      ? Buffer.from(error.response.data).toString() // 如果响应是二进制数据，转换为字符串
      : error.message;
    log.error(`TTS 合成失败: ${errMsg}`);
    return null;
  }
}

/**
 * 初始化语音对话 WebSocket 服务
 * 创建WebSocket服务器，处理语音识别和合成
 * @param {Object} server - HTTP服务器实例
 */
function initWebSocket(server) {
  // 创建WebSocket服务器
  const wss = new WebSocket.Server({ server });

  // 监听客户端连接事件
  wss.on("connection", (clientWs, req) => {
    log.info("前端语音客户端已连接");

    // 存储客户端信息
    const clientInfo = {
      userAgent: req.headers["user-agent"], // 用户代理
      ip: req.socket.remoteAddress, // 客户端IP地址
    };

    // 客户端连接相关变量
    let aliAsrWs = null; // 阿里ASR WebSocket连接
    let currentTaskId = ""; // 当前任务ID
    let sessionText = ""; // 当前会话文本
    let lastIntermediateText = ""; // 最后一次中间文本
    let isWakeWordMode = false; // 是否为唤醒词模式

    // 存储前端传来的上下文
    let currentHistory = [];

    // 监听客户端消息
    clientWs.on("message", async (data, isBinary) => {
      // 处理音频流数据
      if (isBinary) {
        if (aliAsrWs && aliAsrWs.readyState === WebSocket.OPEN) {
          // 将音频数据转发给阿里ASR服务
          aliAsrWs.send(data);
        }
        return;
      }

      // 处理控制指令
      try {
        const msg = JSON.parse(data.toString());

        // 启动ASR语音识别
        if (msg.type === "start_asr") {
          sessionText = ""; // 清空会话文本
          lastIntermediateText = ""; // 清空中间文本
          currentTaskId = msg.taskId || Date.now().toString(); // 设置任务ID
          isWakeWordMode = msg.mode === "wake_word"; // 设置唤醒词模式

          // 保存前端传来的历史记录
          if (msg.history && Array.isArray(msg.history)) {
            currentHistory = msg.history;
            log.info(`收到上下文，长度: ${currentHistory.length}`);
          } else {
            currentHistory = [];
          }

          log.info(
            isWakeWordMode
              ? "进入唤醒监听模式: 等待 '小宋小宋'..." // 唤醒模式日志
              : "进入正常对话模式", // 对话模式日志
          );

          // 创建阿里ASR WebSocket连接
          aliAsrWs = new WebSocket(ALI_API.WSS, {
            headers: { Authorization: `bearer ${ALI_API_KEY}` }, // 设置认证头
          });

          // 监听ASR连接打开事件
          aliAsrWs.on("open", () => {
            log.info(`ASR 服务已连接`);

            // 发送开始任务命令
            const startCmd = {
              header: {
                action: "run-task", // 动作：运行任务
                task_id: currentTaskId, // 任务ID
                streaming: "duplex", // 双工流模式
              },
              payload: {
                task_group: "audio", // 任务组：音频
                task: "asr", // 任务：语音识别
                function: "recognition", // 功能：识别
                model: "paraformer-realtime-v2", // 模型：实时语音识别模型
                parameters: {
                  sample_rate: 16000, // 采样率
                  format: "pcm", // 音频格式
                },
                input: {}, // 输入参数
              },
            };
            aliAsrWs.send(JSON.stringify(startCmd)); // 发送开始命令
          });

          // 监听ASR服务消息
          aliAsrWs.on("message", async (aliData) => {
            const response = JSON.parse(aliData);

            // 处理识别结果生成事件
            if (response.header.event === "result-generated") {
              const { text, is_final: isFinal } =
                response.payload.output.sentence; // 获取识别文本和是否最终结果
              lastIntermediateText = text; // 更新中间文本

              // 如果是唤醒词模式
              if (isWakeWordMode) {
                // 检测唤醒词
                if (text.includes("小宋") || text.includes("晴晴")) {
                  log.success("💥 检测到唤醒词！");

                  // 发送唤醒成功消息给前端
                  clientWs.send(JSON.stringify({ type: "wake_success" }));

                  // 生成唤醒回复文本
                  const wakeUpText = "我在我在，请开始我们的对话吧";
                  // 合成唤醒回复语音
                  const audioBuffer = await synthesizeSpeech(wakeUpText);

                  // 记录唤醒日志
                  writeVoiceLog(clientInfo, {
                    event: "wake_word_detected", // 事件类型：唤醒词检测
                    trigger_word: text, // 触发词
                    ai_response: wakeUpText, // AI回复
                  });

                  // 发送音频数据给前端
                  if (audioBuffer) {
                    clientWs.send(audioBuffer);
                  } else {
                    log.warn("唤醒音频合成失败，发送强制跳转指令");
                    // 如果音频合成失败，发送强制跳转指令
                    clientWs.send(
                      JSON.stringify({ type: "force_conversation" }),
                    );
                  }

                  // 发送AI文本给前端
                  clientWs.send(
                    JSON.stringify({
                      type: "ai_text", // 消息类型：AI文本
                      text: wakeUpText, // 回复文本
                      isWakeUp: true, // 标识为唤醒回复
                    }),
                  );

                  if (aliAsrWs) aliAsrWs.close(); // 关闭ASR连接
                }
                return;
              }

              // 非唤醒模式：发送ASR实时识别结果
              clientWs.send(
                JSON.stringify({ type: "asr_text", text, isFinal }), // ASR文本消息
              );

              // 如果是最终结果，添加到会话文本
              if (isFinal) {
                sessionText += text;
                lastIntermediateText = "";
              }
            }
            // 处理任务完成事件
            else if (response.header.event === "task-finished") {
              if (isWakeWordMode) return; // 唤醒模式下不处理完成事件

              // 获取最终识别文本
              let finalText = sessionText || lastIntermediateText;
              log.info(`对话结束，内容: "${finalText}"`);

              // 如果有识别到文本
              if (finalText.trim().length > 0) {
                // 发送用户文本给前端
                clientWs.send(
                  JSON.stringify({ type: "user_text", text: finalText }),
                );

                // 调用自动聊天处理函数，传入当前历史记录
                await handleAutoChat(
                  finalText,
                  clientWs,
                  clientInfo,
                  currentHistory, // 传入历史记录
                );
              } else {
                // 没有识别到语音，发送无语音消息
                clientWs.send(JSON.stringify({ type: "no_voice" }));
              }
              if (aliAsrWs) aliAsrWs.close(); // 关闭ASR连接
            }
          });
        }
        // 停止ASR语音识别
        else if (msg.type === "stop_asr") {
          // 发送停止任务命令给ASR服务
          if (aliAsrWs && aliAsrWs.readyState === WebSocket.OPEN) {
            aliAsrWs.send(
              JSON.stringify({
                header: {
                  action: "finish-task", // 动作：完成任务
                  task_id: currentTaskId, // 任务ID
                  streaming: "duplex", // 双工流模式
                },
                payload: { input: {} }, // 输入参数
              }),
            );
          } else {
            // 如果ASR未连接且非唤醒模式，发送无语音消息
            if (!isWakeWordMode)
              clientWs.send(JSON.stringify({ type: "no_voice" }));
          }
        }
      } catch (e) {
        log.error("指令错误: " + e.message);
      }
    });

    /**
     * 处理自动聊天
     * 接收用户语音转文本的结果，生成AI回复并合成语音
     * @param {string} query - 用户输入的文本
     * @param {WebSocket} ws - 客户端WebSocket连接
     * @param {Object} clientInfo - 客户端信息
     * @param {Array} history - 对话历史记录
     */
    async function handleAutoChat(query, ws, clientInfo, history = []) {
      try {
        // 将历史记录和当前用户问题拼接成消息数组
        const messages = [...history, { role: "user", content: query }];

        log.info(`发送给大模型的消息数: ${messages.length}`);

        // 调用AI模型获取回复
        const aiResp = await chatWithModel({ messages });

        // 提取AI回复文本，兼容不同返回格式
        const assistantText =
          aiResp.output?.choices?.[0]?.message?.content ||
          aiResp.choices?.[0]?.message?.content ||
          "我没听清";

        // 记录对话日志
        writeVoiceLog(clientInfo, {
          event: "conversation", // 事件类型：对话
          user_speech_text: query, // 用户语音转文本
          ai_response: assistantText, // AI回复
        });

        // 发送AI文本给前端
        ws.send(JSON.stringify({ type: "ai_text", text: assistantText }));

        // 合成AI回复语音并发送给前端
        const audioBuffer = await synthesizeSpeech(assistantText);
        if (audioBuffer) ws.send(audioBuffer);
      } catch (err) {
        log.error("AI对话失败: " + err.message);
        // 发送默认错误回复
        ws.send(JSON.stringify({ type: "ai_text", text: "我暂时无法回答。" }));
      }
    }

    // 监听客户端断开连接事件
    clientWs.on("close", () => {
      if (aliAsrWs) aliAsrWs.close(); // 关闭ASR连接
    });
  });
}

// 导出模块函数
module.exports = {
  chatWithModel, // 文本聊天接口
  synthesizeSpeech, // 语音合成
  initWebSocket, // 初始化WebSocket服务
};
