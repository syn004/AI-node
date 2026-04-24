
const fs = require("fs");
const path = require("path");

const LOG_DIR = path.join(__dirname, "../logs");
if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

function writeLog(type, req, content) {
  try {
    const date = new Date();
    // 文件名：yyyy-mm-dd.json
    const fileName = `${date.toISOString().split("T")[0]}.json`;
    const filePath = path.join(LOG_DIR, fileName);
    if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, "[]");

    const logEntry = {
      timestamp: date.toISOString(),
      type: type, // 'text_chat' | 'voice_chat'
      client: {
        userAgent: req.headers["user-agent"] || "unknown",
        ip: req.ip || req.socket.remoteAddress,
      },
      content: content,
    };

    const logStr = JSON.stringify(logEntry, null, 2);
    fs.writeFileSync(filePath, logStr, (err) => {
      if (err) console.error("日志写入失败:", err);
    });
  } catch (e) {
    console.error("日志系统异常:", e);
  }
}

function writeVoiceLog(reqInfo, content) {
  try {
    const date = new Date();
    const fileName = `${date.toISOString().split("T")[0]}.json`;
    const filePath = path.join(LOG_DIR, fileName);
    if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, "[]");
    const logEntry = {
      timestamp: date.toISOString(),
      type: "realtime_voice_dialogue",
      client: {
        userAgent: reqInfo.userAgent || "unknown",
        ip: reqInfo.ip || "unknown",
      },
      content: content,
    };
    const logStr = JSON.stringify(logEntry, null, 2);

    fs.writeFileSync(filePath, logStr, (err) => {
      if (err) console.error("日志写入失败:", err);
    });
  } catch (e) {
    console.error("日志系统异常:", e);
  }
}

module.exports = { writeLog, writeVoiceLog };
