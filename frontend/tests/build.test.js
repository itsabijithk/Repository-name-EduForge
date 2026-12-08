const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { existsSync, readFileSync, readdirSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const frontendRoot = path.resolve(__dirname, '..');
const outputRoot = path.join(os.tmpdir(), `eduforge-vercel-build-test-${process.pid}-${Date.now()}`);

test('Vercel build emits public runtime config and the pinned Supabase SDK', (t) => {
  t.after(() => rmSync(outputRoot, { recursive: true, force: true }));
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    VERCEL: '1',
    EDUFORGE_BUILD_OUTPUT_DIR: outputRoot,
    EDUFORGE_SUPABASE_URL: 'https://project-test.supabase.co',
    EDUFORGE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_public_value',
    EDUFORGE_API_BASE: 'https://api.eduforge.example',
    EDUFORGE_TRUSTED_API_ORIGINS: 'https://api.eduforge.example,https://api-preview.eduforge.example',
    DATABASE_URL: 'postgresql://do-not-embed:test-only@db.invalid/postgres',
    SUPABASE_JWT_SECRET: 'jwt-secret-must-not-be-embedded',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-must-not-be-embedded',
    AI_API_KEY: 'provider-key-must-not-be-embedded',
  };
  const build = spawnSync(process.execPath, ['build.mjs'], { cwd: frontendRoot, env, encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr || build.stdout);

  const runtimeConfigPath = path.join(outputRoot, 'js/supabase-config.js');
  const runtimeConfig = readFileSync(runtimeConfigPath, 'utf8');
  assert.match(runtimeConfig, /EDUFORGE_API_BASE = "https:\/\/api\.eduforge\.example"/);
  assert.match(runtimeConfig, /EDUFORGE_USE_MOCK = false/);
  for (const forbidden of [
    'do-not-embed',
    'jwt-secret-must-not-be-embedded',
    'service-role-must-not-be-embedded',
    'provider-key-must-not-be-embedded',
  ]) assert.equal(runtimeConfig.includes(forbidden), false);

  const browser = {};
  vm.runInNewContext(runtimeConfig, { window: browser });
  const configSource = readFileSync(path.join(outputRoot, 'js/config.js'), 'utf8');
  vm.runInNewContext(configSource, { window: browser });
  assert.equal(browser.EDUFORGE_CONFIG.BASE_URL, 'https://api.eduforge.example');
  assert.deepEqual(Array.from(browser.EDUFORGE_CONFIG.TRUSTED_API_ORIGINS), [
    'https://api.eduforge.example',
    'https://api-preview.eduforge.example',
  ]);
  assert.equal(browser.EDUFORGE_CONFIG.USE_MOCK, false);

  assert.equal(existsSync(path.join(outputRoot, 'assets/vendor/supabase.js')), true);
  const pagesRoot = path.join(outputRoot, 'pages');
  const pages = readdirSync(pagesRoot).filter((file) => file.endsWith('.html'));
  assert.equal(pages.length, 10);
  for (const page of pages) {
    const html = readFileSync(path.join(pagesRoot, page), 'utf8');
    assert.match(html, /\.\.\/assets\/vendor\/supabase\.js/);
    assert.equal(html.includes('node_modules/@supabase/supabase-js'), false);
  }
});
