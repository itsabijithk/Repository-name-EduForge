import { access, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = dirname(fileURLToPath(import.meta.url));
const outputRoot = process.env.NODE_ENV === 'test' && process.env.EDUFORGE_BUILD_OUTPUT_DIR
  ? resolve(process.env.EDUFORGE_BUILD_OUTPUT_DIR)
  : join(frontendRoot, 'dist');
const markerName = '.eduforge-generated';
const markerValue = 'EduForge static build output; safe for build replacement.\n';
const sdkRelativePath = 'node_modules/@supabase/supabase-js/dist/umd/supabase.js';

function requiredEnvironment(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required Vercel build variable: ${name}`);
  return value;
}

function exactHttpsOrigin(value, name) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be an HTTPS origin`);
  }
  const normalizedInput = value.replace(/\/$/, '');
  if (
    parsed.protocol !== 'https:' ||
    parsed.origin !== normalizedInput ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(`${name} must be an exact HTTPS origin without a path`);
  }
  return parsed.origin;
}

async function browserConfigSource() {
  if (process.env.VERCEL !== '1') {
    return readFile(join(frontendRoot, 'js/supabase-config.js'), 'utf8');
  }

  const supabaseUrl = requiredEnvironment('EDUFORGE_SUPABASE_URL');
  let parsedSupabaseUrl;
  try {
    parsedSupabaseUrl = new URL(supabaseUrl);
  } catch {
    throw new Error('EDUFORGE_SUPABASE_URL must be a valid HTTPS project origin');
  }
  if (parsedSupabaseUrl.protocol !== 'https:' || parsedSupabaseUrl.origin !== supabaseUrl.replace(/\/$/, '')) {
    throw new Error('EDUFORGE_SUPABASE_URL must be an HTTPS project origin');
  }

  const publishableKey = requiredEnvironment('EDUFORGE_SUPABASE_PUBLISHABLE_KEY');
  const apiBase = exactHttpsOrigin(requiredEnvironment('EDUFORGE_API_BASE'), 'EDUFORGE_API_BASE');
  const trustedApiOrigins = requiredEnvironment('EDUFORGE_TRUSTED_API_ORIGINS')
    .split(',')
    .map((origin) => exactHttpsOrigin(origin.trim(), 'EDUFORGE_TRUSTED_API_ORIGINS'));
  if (!trustedApiOrigins.includes(apiBase)) {
    throw new Error('EDUFORGE_TRUSTED_API_ORIGINS must include EDUFORGE_API_BASE');
  }

  const safeJson = (value) => JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  return `/* Generated at build time from public Vercel configuration. */\n` +
    `(function (global) {\n` +
    `  global.EDUFORGE_SUPABASE_URL = ${safeJson(parsedSupabaseUrl.origin)};\n` +
    `  global.EDUFORGE_SUPABASE_PUBLISHABLE_KEY = ${safeJson(publishableKey)};\n` +
    `  global.EDUFORGE_API_BASE = ${safeJson(apiBase)};\n` +
    `  global.EDUFORGE_TRUSTED_API_ORIGINS = ${safeJson([...new Set(trustedApiOrigins)])};\n` +
    `  global.EDUFORGE_USE_MOCK = false;\n` +
    `})(window);\n`;
}

async function prepareOutput() {
  try {
    await access(outputRoot);
    const existingMarker = await readFile(join(outputRoot, markerName), 'utf8').catch(() => '');
    if (existingMarker !== markerValue) {
      throw new Error('Refusing to replace frontend/dist because it is not marked as generated output');
    }
    await rm(outputRoot, { recursive: true, force: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await mkdir(outputRoot, { recursive: true });
  await writeFile(join(outputRoot, markerName), markerValue, 'utf8');
}

const packageJson = JSON.parse(await readFile(join(frontendRoot, 'package.json'), 'utf8'));
const pinnedSdkVersion = packageJson.dependencies?.['@supabase/supabase-js'];
if (!pinnedSdkVersion || pinnedSdkVersion.startsWith('^') || pinnedSdkVersion.startsWith('~')) {
  throw new Error('@supabase/supabase-js must remain exactly pinned in package.json');
}

const sdkSource = join(frontendRoot, sdkRelativePath);
const staticEntries = ['index.html', 'assets', 'css', 'js', 'pages'];

await prepareOutput();
for (const entry of staticEntries) {
  await cp(join(frontendRoot, entry), join(outputRoot, entry), { recursive: true, force: true });
}

await mkdir(join(outputRoot, 'assets/vendor'), { recursive: true });
await cp(sdkSource, join(outputRoot, 'assets/vendor/supabase.js'), { force: true });
await writeFile(join(outputRoot, 'js/supabase-config.js'), await browserConfigSource(), 'utf8');

console.log(`EduForge frontend built in ${outputRoot}${process.env.VERCEL === '1' ? ' (live API mode)' : ' (local configuration)'}`);
