

const axios = require("axios");
const http = require("http");
const https = require("https");

// 使用 keep-alive 的 axios 实例，减少 TCP 握手延迟
const axiosInstance = axios.create({
  httpAgent: new http.Agent({ keepAlive: true }),
  httpsAgent: new https.Agent({ keepAlive: true }),
  timeout: 30000,
});

// 控制台颜色工具
const colors = {
  reset: "\x1b[0m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  brightRed: "\x1b[91m",
  brightGreen: "\x1b[92m",
  brightYellow: "\x1b[93m",
  brightBlue: "\x1b[94m",
  brightMagenta: "\x1b[95m",
  brightCyan: "\x1b[96m",
  brightWhite: "\x1b[97m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
};

// 带颜色的日志函数
const log = {
  success: (msg) =>
    console.log(`${colors.brightGreen}✅ ${msg}${colors.reset}`),
  error: (msg) => console.log(`${colors.brightRed}❌ ${msg}${colors.reset}`),
  warn: (msg) => console.log(`${colors.brightYellow}⚠️ ${msg}${colors.reset}`),
  info: (msg) => console.log(`${colors.brightBlue}ℹ️ ${msg}${colors.reset}`),
  request: (msg) => console.log(`${colors.brightCyan}📤 ${msg}${colors.reset}`),
  response: (msg) =>
    console.log(`${colors.brightMagenta}📥 ${msg}${colors.reset}`),
  progress: (msg) =>
    console.log(`${colors.brightYellow}🔄 ${msg}${colors.reset}`),
  test: (msg) => console.log(`${colors.brightBlue}🧪 ${msg}${colors.reset}`),
  api: (msg) => console.log(`${colors.brightGreen}🚀 ${msg}${colors.reset}`),
  model: (msg) =>
    console.log(`${colors.brightMagenta}🤖 ${msg}${colors.reset}`),
  data: (msg) => console.log(`${colors.brightCyan}📊 ${msg}${colors.reset}`),
  title: (msg) =>
    console.log(`${colors.bold}${colors.brightWhite}${msg}${colors.reset}`),
  separator: (char = "=", length = 50) =>
    console.log(`${colors.dim}${char.repeat(length)}${colors.reset}`),
};

const { spawn, execSync } = require("child_process");
const ffmpeg = require("fluent-ffmpeg");
const ffmpegStatic = require("ffmpeg-static");
const ffprobeStatic = require("ffprobe-static");
const fs = require("fs");

// 定义全局路径变量，供子进程 spawn 使用
let resolvedFfmpegPath = "ffmpeg";

function initFFmpeg() {
  try {
    // 1. 优先尝试检测系统是否安装了 ffmpeg (KickPi 推荐通过 sudo apt install ffmpeg 安装)
    execSync("ffmpeg -version", { stdio: "ignore" });
    resolvedFfmpegPath = "ffmpeg";
    ffmpeg.setFfmpegPath(resolvedFfmpegPath);
    log.success("成功关联系统级 FFmpeg");
  } catch (e) {
    // 2. 如果系统没装，回退到静态包
    const staticPath =
      typeof ffmpegStatic === "string" ? ffmpegStatic : ffmpegStatic.path;

    if (staticPath) {
      resolvedFfmpegPath = staticPath;
      ffmpeg.setFfmpegPath(resolvedFfmpegPath);
      ffmpeg.setFfprobePath(ffprobeStatic.path);
      log.warn(
        `系统未安装 FFmpeg，正在尝试使用静态路径: ${resolvedFfmpegPath}`,
      );
    } else {
      log.error(
        "系统中未找到 FFmpeg，且 ffmpeg-static 加载失败。请运行: sudo apt install ffmpeg",
      );
    }
  }
}

// 初始化 FFmpeg 路径
// initFFmpeg();

// 检测真实采样率和格式
function getAudioInfo(buffer) {
  return new Promise((resolve, reject) => {
    const tempPath = `/tmp/audio_${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, buffer);

    ffmpeg.ffprobe(tempPath, (err, metadata) => {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch (e) {}

      if (err) return reject(err);

      const format = metadata.format.format_name;
      const stream = metadata.streams.find((s) => s.codec_type === "audio");
      const sampleRate = stream ? parseInt(stream.sample_rate, 10) : null;

      resolve({ format, sampleRate });
    });
  });
}

/**
 * 将任意音频 Buffer 转为 16k PCM (s16le) 并返回 Buffer
 */
function convertToPcm(inputBuffer) {
  return new Promise((resolve, reject) => {
    // 使用 initFFmpeg 确定的路径执行 spawn
    const ffmpegProc = spawn(resolvedFfmpegPath, [
      "-i",
      "pipe:0",
      "-f",
      "s16le",
      "-acodec",
      "pcm_s16le",
      "-ar",
      "16000",
      "-ac",
      "1",
      "pipe:1",
    ]);

    const chunks = [];
    let stderr = "";

    ffmpegProc.stdout.on("data", (chunk) => chunks.push(chunk));
    ffmpegProc.stderr.on("data", (chunk) => (stderr += chunk.toString()));

    ffmpegProc.on("error", (err) => {
      reject(new Error(`FFmpeg 启222动失败 (路径: ${resolvedFfmpegPath}): `));
    });

    ffmpegProc.on("close", (code) => {
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(`FFmpeg 转码失败，退出码 ${code}，详情: ${stderr}`));
      }
    });

    // 写入音频数据并结束输入
    if (inputBuffer) {
      ffmpegProc.stdin.write(inputBuffer);
      ffmpegProc.stdin.end();
    } else {
      reject(new Error("输入音频数据为空"));
    }
  });
}

const { ALI_API } = require("../model.config");
const { ALI_ACCESS_KEY_ID, ALI_ACCESS_KEY_SECRET } = process.env;
// 阿里 NLS Token 管理（异步获取、缓存与过期刷新）
let tokenObj = null;
let tokenExpiry = 0; // 毫秒时间戳
let _refreshing = false;

async function _fetchNlsToken() {
  if (!ALI_ACCESS_KEY_ID || !ALI_ACCESS_KEY_SECRET) {
    const err = new Error(
      "缺少 ALI_ACCESS_KEY_ID 或 ALI_ACCESS_KEY_SECRET 环境变量",
    );
    log.error(err.message);
    throw err;
  }

  try {
    const RPCClient = require("@alicloud/pop-core").RPCClient;

    const client = new RPCClient({
      accessKeyId: ALI_ACCESS_KEY_ID,
      accessKeySecret: ALI_ACCESS_KEY_SECRET,
      endpoint: ALI_API.NLS_TOKEN_API,
      apiVersion: "2019-02-28",
    });

    const result = await client.request("CreateToken");
    try {
      log.data(`获取到 NLS Token: ${JSON.stringify(result, null, 2)}`);
    } catch (e) {
      console.log(result);
    }
    tokenObj = result;

    // 尝试解析过期时间（兼容不同返回字段）
    if (result.ExpireTime) {
      const t = Date.parse(result.ExpireTime);
      tokenExpiry = isNaN(t) ? Date.now() + 55 * 60 * 1000 : t;
    } else if (result.Expiration) {
      const t = Date.parse(result.Expiration);
      tokenExpiry = isNaN(t) ? Date.now() + 55 * 60 * 1000 : t;
    } else if (result.ExpiresIn) {
      tokenExpiry = Date.now() + Number(result.ExpiresIn) * 1000;
    } else {
      tokenExpiry = Date.now() + 55 * 60 * 1000;
    }

    return tokenObj;
  } catch (err) {
    log.error(
      "获取阿里 NLS Token 失败: " + (err && err.message ? err.message : err),
    );
    throw err;
  } finally {
    _refreshing = false;
  }
}

// 返回缓存的 token；如果不存在或即将过期则触发刷新并等待
async function getNlsToken(force = false) {
  // 过期前 60s 开始刷新
  const willExpireSoon = Date.now() > tokenExpiry - 60 * 1000;

  if (!tokenObj || force || willExpireSoon) {
    if (_refreshing) {
      // 等待正在进行的刷新完成
      let waited = 0;
      while (_refreshing && waited < 5000) {
        // 最多等待 5s
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 200));
        waited += 200;
      }
      if (tokenObj && Date.now() <= tokenExpiry) return tokenObj;
    }

    _refreshing = true;
    await _fetchNlsToken();
  }

  return tokenObj;
}

// 启动时尝试异步获取一次（不阻塞模块加载）
getNlsToken().catch(() => {});

// 检验node版本是否符合要求
function isVersionLess(a, b) {
  const pa = String(a)
    .split(".")
    .map((v) => parseInt(v, 10) || 0);
  const pb = String(b)
    .split(".")
    .map((v) => parseInt(v, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na < nb) return true;
    if (na > nb) return false;
  }
  return false;
}

module.exports = {
  axiosInstance,
  log,
  colors,
  getAudioInfo,
  convertToPcm,
  getNlsToken,
  isVersionLess,
};
