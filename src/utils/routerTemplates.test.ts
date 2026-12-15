import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDashHtml, generateRouterFiles } from './routerTemplates';
import { DEFAULT_HOTSPOT_CONFIG } from '../data/defaultConfig';

test('generateRouterFiles produces all 13 pure MikroTik hotspot files with dash.html separated', () => {
  const files = generateRouterFiles(DEFAULT_HOTSPOT_CONFIG);
  assert.equal(files.length, 13);
  const paths = files.map((f) => f.path);
  for (const expected of [
    'index.html',
    'config.js',
    'app.html',
    'login.html',
    'alogin.html',
    'logout.html',
    'status.html',
    'redirect.html',
    'css/index.min.css',
    'js/main.min.js',
    'js/hotCookie.min.js',
    'js/hotBlocker.min.js',
    'js/hotInImprover.min.js',
  ]) {
    assert.ok(paths.includes(expected), `Missing ${expected}`);
  }
  assert.ok(!paths.includes('dash.html'));
});

test('exported files contain zero comments, preserve developer credit, embed cyber SVG logo, and keep MikroTik variables intact', () => {
  const files = generateRouterFiles(DEFAULT_HOTSPOT_CONFIG);
  const dash = generateDashHtml(DEFAULT_HOTSPOT_CONFIG);

  for (const file of [...files, { path: 'dash.html', content: dash }]) {
    assert.ok(!file.content.includes('<!--'), `HTML comment found in ${file.path}`);
    assert.ok(!file.content.includes('/*'), `Block comment found in ${file.path}`);
    assert.ok(
      !/(^|[^:"'])\/\//m.test(file.content),
      `Line comment found in ${file.path}`
    );
  }

  const indexFile = files.find((f) => f.path === 'index.html')!;
  assert.ok(indexFile.content.includes('Eng.MT / م. محمد طه'));
  assert.ok(indexFile.content.includes('nitro-top-header'));
  assert.ok(indexFile.content.includes('id="nitroConnBadge"'));
  assert.ok(indexFile.content.includes('انقطع الاتصال'));
  assert.ok(indexFile.content.includes('#f2c653'));
  assert.ok(indexFile.content.includes('<clipPath id="c">'));
  assert.ok(indexFile.content.includes('viewBox="0 0 1351 657"'));
  assert.ok(indexFile.content.includes('block-time=2 enable-hot-blocker try-count=10'));
  assert.ok(indexFile.content.includes('fp-sensor'));
  assert.ok(indexFile.content.includes('login-btn-text'));
  assert.ok(!indexFile.content.includes('login-btn-text sr-only'));
  assert.ok(indexFile.content.includes('login-input-row'));
  assert.ok(
    indexFile.content.indexOf('id=mySwitch') < indexFile.content.indexOf('id=myInput'),
    'Fingerprint button must precede input in RTL flow so it appears on the right'
  );
  assert.ok(indexFile.content.includes('update-center-box'));
  assert.ok(indexFile.content.includes('إيقاف التحديثات'));
  assert.ok(indexFile.content.includes('id=toggleBtn'));
  assert.ok(indexFile.content.includes('id=statusText'));
  assert.ok(indexFile.content.includes('id="nitroBalanceChartBox"'));
  assert.ok(indexFile.content.includes('id="nbcLinePath"'));
  assert.ok(indexFile.content.includes('action-tile-danger'));
  assert.ok(indexFile.content.includes('action-tile-warn'));
  assert.ok(indexFile.content.includes('action-tile-cyber'));
  assert.ok(indexFile.content.includes('action-tile-live'));
  assert.ok(indexFile.content.includes('id="nitroSpeedTestCard"'));
  assert.ok(indexFile.content.includes('id="nstStartBtn"'));
  assert.ok(!indexFile.content.includes('سرعة الكرت الحالية :'));
  assert.equal(indexFile.content.split('id=mySwitch').length - 1, 1);

  const mainJsFile = files.find((f) => f.path === 'js/main.min.js')!;
  assert.ok(
    mainJsFile.content.includes(
      'saveUsername(document.login.username.value,document.login.username.value)'
    )
  );

  const loginFile = files.find((f) => f.path === 'login.html')!;
  assert.ok(loginFile.content.includes('$(logged-in)'));
  assert.ok(loginFile.content.includes('$(link-login-only)'));

  assert.ok(indexFile.content.includes('link-login-only=http://10.0.0.1/login'));
  assert.ok(indexFile.content.includes('id="nitroAppHandoffBox"'));
  assert.ok(indexFile.content.includes('id="nitroOpenAppBtn"'));
  assert.ok(indexFile.content.includes('com.nitro.hotspot.dnaoop'));
  assert.ok(indexFile.content.includes('S.browser_fallback_url='));
  assert.ok(
    indexFile.content.indexOf('id="nitroAppHandoffBox"') <
      indexFile.content.indexOf('<form name=login')
  );
  const configJsFile = files.find((f) => f.path === 'config.js')!;
  assert.ok(configJsFile.content.includes('http://10.0.0.1/app.html'));
});


