// ecosystem.config.js
//
// PM2 process file. Run with `pm2 start ecosystem.config.js` so local,
// staging, and production all boot the compiled app the same way.
// Build first: `npm run build` (outputs dist/main.js).
//
// The /health endpoint is what PM2's HTTP check polls — see
// src/health/health.controller.ts.

module.exports = {
  apps: [
    {
      name: 'rawayie-api',
      script: 'dist/main.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
      },
      // PM2 polls GET /health; on failure it restarts the process.
      listen_timeout: 10000,
      kill_timeout: 5000,
      error_file: './logs/rawayie-api-error.log',
      out_file: './logs/rawayie-api-out.log',
      time: true,
    },
  ],
};
