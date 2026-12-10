// Throwaway demo server. Port 4100: production uses 4000, and its deploy health check uses 4001.
module.exports = {
  apps: [
    {
      name: "icp-staging",
      script: "/opt/icp-staging/current/apps/server/dist/index.js",
      cwd: "/opt/icp-staging/current/apps/server",
      exec_mode: "fork",
      instances: 1,
      wait_ready: true,
      listen_timeout: 10_000,
      kill_timeout: 10_000,
      max_memory_restart: "250M",
      autorestart: true,
      time: true,
      env: {
        // production keeps the passwordless dev-login route off; S3_ROOT in .env keeps files out of production/.
        NODE_ENV: "production",
        PORT: 4100,
      },
    },
  ],
};
