
const { log, colors, isVersionLess } = require("./util/util");

log.title("🚀 启动 Node.js 机器人服务");
const nodeVersion = process.versions.node;
const requiredVersion = "22.0.0";

if (isVersionLess(nodeVersion, requiredVersion)) {
  log.error(`Node.js 版本过低，必须高于 ${requiredVersion}`);
  process.exit(1);
}

const express = require("express");
const bodyParser = require("body-parser");
const cors = require("./middleware/cors");
const baiDuApiRoutes = require("./routes/baiDuApi");
const aliApiRoutes = require("./routes/aliApi");
const http = require("http");
require("dotenv").config();
const { initWebSocket } = require("./services/aliModel");

const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// 中间件配置
app.use(bodyParser.json({ limit: "5mb" }));
app.use(bodyParser.urlencoded({ extended: true, limit: "5mb" }));
app.use(bodyParser.raw({ type: "application/octet-stream", limit: "10mb" }));
app.use(cors);

// 静态资源：暴露 src/public 下的资源到 /static 路径（例如 TTS 文件）
app.use("/static", require("express").static(path.join(__dirname, "public")));

// 路由配置
// app.use("/robot", baiDuApiRoutes);
// 阿里大模型路由，路径前缀 /robot/ali
app.use("/robot/", aliApiRoutes);

// 健康检查端点
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    message: "Node-Robot 服务运行正常",
    timestamp: new Date().toISOString(),
  });
});

// 错误处理中间件
app.use((err, req, res, next) => {
  log.error(`服务器错误: ${err.message}`);
  console.error(`${colors.dim}详细错误信息:${colors.reset}`, err);
  res.status(500).json({
    error: "内部服务器错误",
    message: err.message || "未知错误",
  });
});

// 启动服务器
const server = http.createServer(app);

initWebSocket(server);

server.listen(PORT, () => {
  log.separator();
  log.title("🚀 Node-Robot 服务已启动");
  log.info(`监听端口: ${colors.brightCyan}${PORT}${colors.reset}`);
  log.info(
    `运行环境: ${colors.brightMagenta}${process.env.NODE_ENV || "development"}${
      colors.reset
    }`,
  );
  const protocol = "http";
  log.info(
    `服务地址: ${colors.brightCyan}${protocol}://localhost:${PORT}${colors.reset}`,
  );
  log.separator();
});

module.exports = app;
