import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildMikrotikDomainParam,
  computeMikrotikChapResponse,
  extractMikrotikChapChallenge,
  md5HexFromBytes,
  unescapeMikrotikOctal,
} from './mikrotikChap';

test('md5HexFromBytes matches RFC 1321 and Node crypto MD5 byte-for-byte', () => {
  const vectors = ['', 'a', 'abc', 'message digest', 'abcdefghijklmnopqrstuvwxyz', '1234567890'];
  for (const input of vectors) {
    const bytes = new TextEncoder().encode(input);
    const expected = crypto.createHash('md5').update(bytes).digest('hex');
    assert.equal(md5HexFromBytes(bytes), expected);
  }
});

test('unescapeMikrotikOctal decodes RouterOS octal and hex byte escapes accurately', () => {
  const decoded = unescapeMikrotikOctal('\\001\\377\\x0aA');
  assert.deepEqual(Array.from(decoded), [0x01, 0xff, 0x0a, 0x41]);
});

test('computeMikrotikChapResponse matches Node crypto MD5 over raw RouterOS CHAP bytes', () => {
  const chapId = '\\243';
  const password = '98765432';
  const chapChallenge = '\\342\\012\\000\\377\\101\\220';

  const expected = crypto
    .createHash('md5')
    .update(Buffer.concat([
      Buffer.from([0o243]),
      Buffer.from(password, 'utf8'),
      Buffer.from([0o342, 0o012, 0o000, 0o377, 0o101, 0o220]),
    ]))
    .digest('hex');

  assert.equal(computeMikrotikChapResponse(chapId, password, chapChallenge), expected);
});

test('extractMikrotikChapChallenge parses hexMD5 script and hidden input formats while ignoring unresolved placeholders', () => {
  const routerHtml = `
    <html><body>
      <form name="sendin" action="http://10.0.0.1/login" method="post">
        <input type="hidden" name="username" />
        <input type="hidden" name="password" />
      </form>
      <script>
        function doLogin() {
          document.sendin.password.value = hexMD5('\\243' + document.login.password.value + '\\342\\012\\377');
          document.sendin.submit();
        }
      </script>
    </body></html>
  `;
  const chap = extractMikrotikChapChallenge(routerHtml);
  assert.ok(chap);
  assert.equal(chap?.chapId, '\\243');
  assert.equal(chap?.chapChallenge, '\\342\\012\\377');
  assert.equal(chap?.loginActionUrl, 'http://10.0.0.1/login');

  const inputHtml = `
    <form action="http://10.5.50.1/login" method="post">
      <input type="hidden" name="chap-id" value="\\017" />
      <input type="hidden" name="chap-challenge" value="\\111\\222" />
    </form>
  `;
  const fromInputs = extractMikrotikChapChallenge(inputHtml);
  assert.ok(fromInputs);
  assert.equal(fromInputs?.chapId, '\\017');
  assert.equal(fromInputs?.chapChallenge, '\\111\\222');
  assert.equal(fromInputs?.loginActionUrl, 'http://10.5.50.1/login');

  // Unresolved template placeholders must be ignored
  const unresolvedHtml = `
    <script>
      document.sendin.password.value = hexMD5('$(chap-id)' + document.login.password.value + '$(chap-challenge)');
    </script>
  `;
  assert.equal(extractMikrotikChapChallenge(unresolvedHtml), null);
});

test('buildMikrotikDomainParam preserves speed value and appends NITRO updates-blocker flag when provided', () => {
  assert.equal(buildMikrotikDomainParam('1M/2M'), '1M/2M');
  assert.equal(buildMikrotikDomainParam('1M/2M', true), '1M/2M|*yes**');
  assert.equal(buildMikrotikDomainParam('1M/2M', false), '1M/2M|*no**');
  assert.equal(buildMikrotikDomainParam('1M/2M|*yes**', false), '1M/2M|*yes**');
});
