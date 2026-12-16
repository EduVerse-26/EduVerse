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

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@eduverse/api', '@eduverse/types', '@eduverse/validation', '@eduverse/config', '@eduverse/utils'],
};

module.exports = nextConfig;
