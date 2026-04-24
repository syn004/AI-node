
module.exports = {
  apps: [
    {
      name: "node-robot",
      script: "index.js",
      cwd: "/home/kickpi/node-robot",
      instances: 2, // 若服务器CPU核心少，改为固定值（如2），而非max
      exec_mode: "cluster",
      env: {
        NODE_ENV: "production",
        PORT: 3000
      },
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      out_file: "/home/kickpi/node-robot/logs/out.log", // 绝对路径避免日志路径错误
      error_file: "/home/kickpi/node-robot/logs/error.log",
      merge_logs: true,
      autorestart: true,
      restart_delay: 3000,
      max_memory_restart: "512M", // 低配服务器降低内存阈值（如512M）
    },
  ],
};
