const fs = require('fs');
const path = require('path');

// Fallback: if apps/web/.env.local is absent, load .env* from monorepo root
if (!fs.existsSync(path.join(__dirname, '.env.local'))) {
  const { loadEnvConfig, updateInitialEnv } = require('@next/env');
  const monorepoRoot = path.resolve(__dirname, '../..');
  const silentLog = { info: () => {}, warn: console.warn, error: console.error };
  const { parsedEnv } = loadEnvConfig(
    monorepoRoot,
    process.env.NODE_ENV === 'development',
    silentLog,
    true
  );
  if (parsedEnv) updateInitialEnv(parsedEnv);
}

// Dev only: let a phone running the EduVerse app load this dev server over Wi-Fi
// (npm run dev:lan, then EDUVERSE_URL=http://<this computer's IP>:3000 in apps/mobile).
const lanAddresses = Object.values(require('os').networkInterfaces())
  .flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal)
  .map((a) => a.address);

/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: lanAddresses,
  transpilePackages: ['@eduverse/api', '@eduverse/types', '@eduverse/validation', '@eduverse/config', '@eduverse/utils'],
};

module.exports = nextConfig;
