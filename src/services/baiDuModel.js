
const { axiosInstance, log, colors, convertToPcm } = require("../util/util");
const { BAIDU_API } = require("../model.config");

const { BAIDU_API_KEY, BAIDU_SECRET_KEY, BAIDU_API_TOKEN } = process.env;
// 用于存储访问令牌的变量
let accessToken = null;
let tokenExpiry = null;

/**
 * 获取百度API访问令牌
 * @returns {Promise<string>} 访问令牌
 */
async function getAccessToken() {
  // 检查令牌是否存在且未过期
  if (accessToken && tokenExpiry && Date.now() < tokenExpiry) {
    return accessToken;
  }

  try {
    const response = await axiosInstance.post(BAIDU_API.CHECK_TOKEN, null, {
      params: {
        grant_type: "client_credentials",
        client_id: BAIDU_API_KEY,
        client_secret: BAIDU_SECRET_KEY,
      },
    });

    const { access_token, expires_in } = response.data;
    accessToken = access_token;
    // 设置过期时间，提前10分钟刷新
    tokenExpiry = Date.now() + (expires_in - 600) * 1000;
    log.success(`获取新的百度API访问令牌: ${accessToken.substring(0, 20)}...`);
    return accessToken;
  } catch (error) {
    log.error(`获取百度API访问令牌失败: ${error.message}`);
    if (error.response) {
      log.error(
        `百度API响应错误: ${error.response.status} ${error.response.statusText}`,
      );
      console.error(
        `${colors.dim}响应详情:${colors.reset}`,
        error.response.data,
      );
      throw new Error(
        `获取百度API访问令牌失败: ${
          error.response.data.error_description || error.response.statusText
        }`,
      );
    } else if (error.request) {
      log.error("网络请求失败，请检查网络连接");
      throw new Error("获取百度API访问令牌失败: 网络请求超时或失败");
    }
    throw new Error(`获取百度API访问令牌失败: ${error.message}`);
  }
}

/**
 * 语音识别（ASR）
 * @param {Buffer} audioBuffer - 音频数据缓冲区
 * @param {number} dev_pid - 百度语音识别开发pid
 * @param {number} rate - 原始音频采样率
 * @returns {Promise<string>} 识别结果文本
 */
async function speechToTextWithParams(audioBuffer, dev_pid, rate) {
  const token = await getAccessToken();

  // 强制设置为16000Hz，这是convertToPcm函数处理后的采样率
  // 百度API要求必须使用实际处理后的音频采样率
  const actualRate = 16000;

  // 参数验证和详细日志
  log.info(`语音识别 - 参数验证:`);
  log.info(`- dev_pid: ${dev_pid}`);
  log.info(`- 原始采样率: ${rate}Hz`);
  log.info(`- 实际使用采样率: ${actualRate}Hz`);

  log.info(`API请求URL构建完成`);

  // 转换音频为PCM格式
  log.info(`开始转换音频为PCM格式...`);
  const pcmBuffer = await convertToPcm(audioBuffer);
  log.info(`音频转换完成，PCM数据大小: ${pcmBuffer.length}字节`);

  // 构建请求体，确保格式完全符合百度API要求
  const requestBody = {
    format: "pcm",
    rate: actualRate,
    channel: 1,
    token: token,
    cuid: "node-robot-device",
    dev_pid: dev_pid,
    speech: pcmBuffer.toString("base64"),
    len: pcmBuffer.length,
  };

  log.info(`准备发送API请求...`);

  try {
    const res = await axiosInstance.post(BAIDU_API.AUDIO_TO_TEXT, requestBody, {
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      timeout: 30000,
    });

    log.info(`API请求成功，响应状态码: ${res.status}`);

    if (res.data.err_no !== 0) {
      log.error(
        `百度API返回错误: ${res.data.err_msg} (错误码: ${res.data.err_no})`,
      );
      throw new Error(`百度API错误: ${res.data.err_msg} (${res.data.err_no})`);
    }
    log.info(res, "----");
    log.success(`语音识别成功，返回结果长度: ${res.data.result[0].length}`);
    return res.data.result[0];
  } catch (error) {
    log.error(`API请求失败: ${error.message}`);
    if (error.response) {
      log.error(`响应详情: ${JSON.stringify(error.response.data)}`);
    }
    throw error;
  }
}

/**
 * 调用ERNIE-Bot - 使用千帆平台V2接口
 * @param {string} prompt - 用户输入的文本
 * @param {string} model - 模型名称，默认为ernie-3.5-8k
 * @returns {Promise<string>} 模型回复
 */
async function callErnieBot(prompt, model = "ernie-3.5-8k") {
  log.api("使用千帆平台V2接口调用ERNIE-Bot");
  log.model(`使用模型: ${model}`);
  log.data(`输入文本: ${prompt}`);

  try {
    // 构建请求数据
    const messages = [{ role: "user", content: prompt }];
    const validatedMessages = validateAndConvertRoles(messages);

    const requestData = {
      model: model,
      messages: validatedMessages,
      temperature: 0.7,
      top_p: 0.95,
    };

    // 调用千帆平台V2接口
    const response = await axiosInstance.post(
      BAIDU_API.CHART_API,
      requestData,
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: BAIDU_API_TOKEN,
        },
      },
    );

    log.success(`ERNIE-Bot调用成功，响应状态码: ${response.status}`);
    console.log(
      `${colors.dim}${JSON.stringify(response.data, null, 2)}${colors.reset}`,
    );

    return response.data.result || response.data.choices?.[0]?.message?.content;
  } catch (error) {
    log.error("ERNIE-Bot调用失败");
    console.error(`${colors.dim}错误详情:${colors.reset}`, {
      status: error.response?.status,
      error_data: error.response?.data,
      message: error.message,
    });
  }
}

// 文字转语音（TTS，可选）
async function textToSpeech(text) {
  const token = await getAccessToken();
  const params = new URLSearchParams();
  params.append("tex", text);
  params.append("tok", token);
  params.append("cuid", "your-device-id");
  params.append("ctp", "1");
  params.append("lan", "zh");
  params.append("spd", "5"); // 语速
  params.append("pit", "5"); // 音调
  params.append("vol", "9"); // 音量
  params.append("per", "4"); // 发音人（4=小琪）

  const res = await axiosInstance.post(BAIDU_API.TEXT_TO_SPEECH, params, {
    responseType: "arraybuffer", // 返回音频二进制
  });

  log.data("文字转语音完成");
  console.log(
    `${colors.dim}音频数据大小: ${res.data.length} bytes${colors.reset}`,
  );
  return res.data;
}

/**
 * 验证和转换消息角色，确保符合百度千帆API要求
 * @param {Array} messages - 原始消息数组
 * @returns {Array} 处理后的消息数组
 */
function validateAndConvertRoles(messages) {
  const validRoles = ["system", "developer", "user", "assistant", "tool"];

  return messages.map((msg) => {
    let role = msg.role;

    // 转换不合法的角色
    if (role === "ai") {
      log.warn(`发现不合法角色'ai'，已自动转换为'assistant'`);
      role = "assistant";
    }

    // 验证角色是否合法
    if (!validRoles.includes(role)) {
      log.warn(`发现不支持的角色'${role}'，默认使用'user'`);
      role = "user";
    }

    return {
      ...msg,
      role: role,
    };
  });
}

/**
 * 调用百度大模型进行对话 - 使用千帆平台V2接口
 * @param {Object} options - 对话参数
 * @param {Array} options.messages - 消息数组
 * @param {string} options.model - 模型名称，默认为ernie-3.5-8k
 * @param {number} options.temperature - 温度参数
 * @param {number} options.top_p - top_p参数
 * @returns {Promise<Object>} 模型响应
 */
async function chatWithModel(options) {
  const {
    messages,
    model = "ernie-3.5-8k",
    temperature = 0.7,
    top_p = 0.95,
  } = options;

  try {
    log.api("使用千帆平台V2接口调用大模型");

    // 验证和转换消息角色
    const validatedMessages = validateAndConvertRoles(messages);
    log.info(`消息角色验证完成，处理消息数: ${validatedMessages.length}`);

    const requestData = {
      model: model,
      messages: validatedMessages,
      temperature: temperature,
      top_p: top_p,
    };

    // 调用千帆平台V2接口
    const response = await axiosInstance.post(
      BAIDU_API.CHART_API,
      requestData,
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: BAIDU_API_TOKEN,
        },
      },
    );
    console.log(
      `${colors.dim}${JSON.stringify(response.data, null, 2)}${colors.reset}`,
    );

    return response.data;
  } catch (error) {
    log.error("千帆平台API调用失败");
    console.error(`${colors.dim}错误详情:${colors.reset}`, {
      status: error.response?.status,
      error_data: error.response?.data,
      message: error.message,
      config: {
        url: error.config?.url,
        method: error.config?.method,
        data: error.config?.data,
      },
    });
  }
}

module.exports = {
  chatWithModel,
  getAccessToken,
  speechToTextWithParams,
  callErnieBot,
  textToSpeech,
};
