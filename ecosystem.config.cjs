module.exports = {
  apps: [
    {
      name: 'swimora-erp',
      script: 'server/index.mjs',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        HOST: '0.0.0.0',
        PORT: 4174,
        EMBEDDED_WORKER: 'true',
      },
    },
  ],
};
