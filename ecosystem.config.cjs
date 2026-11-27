module.exports = {
  apps: [
    {
      name: 'restudy-api',
      cwd: './apps/api',
      script: 'dist/main.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: Number(process.env.PORT || 24382),
      },
    },
    {
      name: 'restudy-web',
      cwd: './apps/web',
      script: '.output/server/index.mjs',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: Number(process.env.WEB_PORT || 24381),
      },
    },
  ],
};
