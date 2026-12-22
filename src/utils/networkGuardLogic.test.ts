import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  decodeRawSsid,
  evaluateNetworkGuardSnapshot,
  getNetworkGuardPresentation,
  isLikelyLtrNetworkName,
  matchNitroNetworkSsid,
  NETWORK_GUARD_STATE_EVENT_NAME,
  NITRO_EXPECTED_GATEWAY_IP,
  normalizeNetworkSsidForGuard,
} from './networkGuardLogic';

test('decodeRawSsid strips Android quotes, decodes UTF-8 hex SSIDs, and rejects invalid markers', () => {
  assert.equal(decodeRawSsid('"NITRO_5G"'), 'NITRO_5G');
  assert.equal(decodeRawSsid('"𝗡𝗜𝗧𝗥𝗢"'), '𝗡𝗜𝗧𝗥𝗢');
  assert.equal(decodeRawSsid('  "نيترو بلس"  '), 'نيترو بلس');
  // UTF-8 hex for "NITRO" (with 0x prefix)
  assert.equal(decodeRawSsid('0x4e4954524f'), 'NITRO');
  // Raw UTF-8 hex for Arabic "نيترو"
  assert.equal(decodeRawSsid('d986d98ad8aad8b1d988'), 'نيترو');
  // Plain ASCII word that happens to be hex characters must not be mangled without 0x
  assert.equal(decodeRawSsid('cafe'), 'cafe');
  // Invalid Android sentinel markers
  assert.equal(decodeRawSsid('<unknown ssid>'), null);
  assert.equal(decodeRawSsid('"<unknown ssid>"'), null);
  assert.equal(decodeRawSsid('0x'), null);
  assert.equal(decodeRawSsid(''), null);
  assert.equal(decodeRawSsid('   '), null);
  assert.equal(decodeRawSsid(null), null);
});

test('matchNitroNetworkSsid accepts English case, Unicode NFKC decorative, and stylized variants', () => {
  const acceptedEnglish = [
    'NITRO',
    'Nitro',
    'nitro',
    '"NITRO-Hotspot-5G"',
    'VIP_Nitro_Mesh',
    '𝗡𝗜𝗧𝗥𝗢',
    '𝐍𝐈𝐓𝐑𝐎_PRO',
    '𝑁𝐼𝑇𝑅𝑂 WiFi',
    '𝓝𝓘𝓣𝓡𝓞',
    'ＮＩＴＲＯ 2.4G',
    'ⓝⓘⓣⓡⓞ',
    '🅝🅘🅣🅡🅞',
    '🅽🅸🆃🆁🅾',
    'ɴɪᴛʀᴏ_Net',
    'NİTRØ_Zone',
    'N-I-T-R-O',
    'N . I _ T / R * O',
    '⚡N⚡I⚡T⚡R⚡O⚡',
    'N\u200BI\u200CT\u200DR\uFEFFO_Free',
    '0x4e4954524f',
  ];

  for (const ssid of acceptedEnglish) {
    const res = matchNitroNetworkSsid(ssid);
    assert.equal(res.matched, true, `Expected English/Unicode SSID to match: ${ssid}`);
    assert.equal(res.matchedKeyword, 'nitro', `Expected keyword 'nitro' for: ${ssid}`);
  }
});

test('matchNitroNetworkSsid accepts Arabic, tashkeel, tatweel, Persian yeh, and spaced variants', () => {
  const acceptedArabic = [
    'نيترو',
    'شبكة نيترو',
    'نِيــتْرو',
    'نِـيـتْـرُو بلس',
    'نـيـتـرو 5G',
    'نیترو', // Persian Yeh U+06CC
    'نیتـرو هوتسبوت',
    'نيترو-نت',
    'ن ي ت ر و',
    'ن\u0640\u200Bي\u0640ت\u200Cر\u0640و',
    'd986d98ad8aad8b1d988', // UTF-8 hex "نيترو"
  ];

  for (const ssid of acceptedArabic) {
    const res = matchNitroNetworkSsid(ssid);
    assert.equal(res.matched, true, `Expected Arabic SSID to match: ${ssid}`);
    assert.equal(res.matchedKeyword, 'نيترو', `Expected keyword 'نيترو' for: ${ssid}`);
  }
});

test('matchNitroNetworkSsid rejects unrelated networks, partial tokens, and unknown SSIDs', () => {
  const rejected = [
    'Home_WiFi_5G',
    'TP-Link_9420',
    'Starbucks Free WiFi',
    'NTR_Network',
    'Nito_Net',
    'نيتر',
    'شبكة البيت',
    '<unknown ssid>',
    '0x',
    '',
    null,
  ];

  for (const ssid of rejected) {
    const res = matchNitroNetworkSsid(ssid);
    assert.equal(res.matched, false, `Expected SSID to be rejected: ${String(ssid)}`);
    assert.equal(res.matchedKeyword, null);
  }
});

test('normalizeNetworkSsidForGuard handles Arabic/Persian unification and Tatweel/Tashkeel removal', () => {
  assert.equal(normalizeNetworkSsidForGuard('نِـيـتْـرُو'), 'نيترو');
  assert.equal(normalizeNetworkSsidForGuard('نیترو'), 'نيترو');
  assert.equal(normalizeNetworkSsidForGuard('𝗡-𝗜.𝗧_𝗥/𝗢'), 'nitro');
});

test('evaluateNetworkGuardSnapshot allows web browser bypass and enforces fail-closed classification on Android', () => {
  // 1. Web browser (supported: false) -> bypasses SSID/gateway guard so NITRO Web opens directly
  const webState = evaluateNetworkGuardSnapshot({
    supported: false,
    wifiConnected: false,
    locationPermissionGranted: false,
    locationServicesEnabled: false,
  });
  assert.equal(webState.status, 'UNSUPPORTED_BROWSER');
  assert.equal(webState.authorized, true);

  // 2. Wi-Fi disconnected (e.g., cellular only) -> WIFI_DISCONNECTED
  const noWifi = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: false,
    wifiEnabled: true,
    locationPermissionGranted: true,
    locationServicesEnabled: true,
  });
  assert.equal(noWifi.status, 'WIFI_DISCONNECTED');
  assert.equal(noWifi.authorized, false);

  // 3. Connected to Wi-Fi without Fine Location permission (including Android 12+ Approximate only)
  const approxOnly = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: '<unknown ssid>',
    locationPermissionGranted: false,
    approximateLocationOnly: true,
    locationServicesEnabled: true,
  });
  assert.equal(approxOnly.status, 'LOCATION_PERMISSION_REQUIRED');
  assert.equal(approxOnly.approximateLocationOnly, true);
  assert.equal(approxOnly.authorized, false);

  // 4. Permission granted but OS Location toggle OFF
  const locOff = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: '<unknown ssid>',
    locationPermissionGranted: true,
    locationServicesEnabled: false,
  });
  assert.equal(locOff.status, 'LOCATION_SERVICES_DISABLED');
  assert.equal(locOff.authorized, false);

  // 5. Permission + Location ON, but hidden / unavailable SSID
  const hidden = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: '<unknown ssid>',
    hiddenSsid: true,
    locationPermissionGranted: true,
    locationServicesEnabled: true,
  });
  assert.equal(hidden.status, 'SSID_HIDDEN_OR_UNAVAILABLE');
  assert.equal(hidden.hiddenSsid, true);
  assert.equal(hidden.authorized, false);

  // 6. Connected to another Wi-Fi network
  const otherNet = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: '"CoffeeShop_5G"',
    locationPermissionGranted: true,
    locationServicesEnabled: true,
    gatewayIp: '192.168.1.1',
  });
  assert.equal(otherNet.status, 'UNAUTHORIZED_NETWORK');
  assert.equal(otherNet.ssid, 'CoffeeShop_5G');
  assert.equal(otherNet.authorized, false);

  // 7. Connected to NITRO Wi-Fi with 10.0.0.1 gateway confirmed
  const nitroConfirmed = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: '"𝗡𝗜𝗧𝗥𝗢_VIP"',
    locationPermissionGranted: true,
    locationServicesEnabled: true,
    gatewayIp: NITRO_EXPECTED_GATEWAY_IP,
    mikrotikGatewayConfirmed: true,
  });
  assert.equal(nitroConfirmed.status, 'AUTHORIZED');
  assert.equal(nitroConfirmed.authorized, true);
  assert.equal(nitroConfirmed.gatewayIsNitroSubnet, true);
  assert.equal(nitroConfirmed.mikrotikGatewayConfirmed, true);

  // 8. Critical guarantee: valid NITRO SSID MUST STILL BE AUTHORIZED even if gateway/ICMP probe fails
  const nitroGatewayBlocked = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: '"شبكة نيترو"',
    locationPermissionGranted: true,
    locationServicesEnabled: true,
    gatewayIp: null,
    mikrotikGatewayConfirmed: false,
  });
  assert.equal(nitroGatewayBlocked.status, 'AUTHORIZED');
  assert.equal(nitroGatewayBlocked.authorized, true);
  assert.equal(nitroGatewayBlocked.matchedKeyword, 'نيترو');
});

test('getNetworkGuardPresentation returns exact required Arabic copy and contextual CTA', () => {
  const blockedSnap = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: '"Other_WiFi_5G"',
    locationPermissionGranted: true,
    locationServicesEnabled: true,
  });
  const blockedUi = getNetworkGuardPresentation(blockedSnap);
  assert.equal(blockedUi.titleAr, 'أنت غير متصل بشبكة NITRO');
  assert.equal(
    blockedUi.messageAr,
    'للاستفادة من خدمات تطبيق NITRO والوصول إلى حسابك، يرجى الاتصال بإحدى شبكات NITRO Wi-Fi ثم إعادة المحاولة.'
  );
  assert.equal(blockedUi.primaryAction, 'OPEN_WIFI_SETTINGS');
  assert.equal(blockedUi.showRecheckButton, true);
  assert.equal(blockedUi.networkReadoutIsLtr, true);

  assert.equal(isLikelyLtrNetworkName('Home_WiFi'), true);
  assert.equal(isLikelyLtrNetworkName('شبكة نيترو'), false);

  const permSnap = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: null,
    locationPermissionGranted: false,
    approximateLocationOnly: true,
    locationServicesEnabled: true,
  });
  assert.equal(
    getNetworkGuardPresentation(permSnap).primaryAction,
    'REQUEST_LOCATION_PERMISSION'
  );

  const locOffSnap = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: null,
    locationPermissionGranted: true,
    locationServicesEnabled: false,
  });
  assert.equal(
    getNetworkGuardPresentation(locOffSnap).primaryAction,
    'OPEN_LOCATION_SETTINGS'
  );

  const browserSnap = evaluateNetworkGuardSnapshot({
    supported: false,
    wifiConnected: false,
    locationPermissionGranted: false,
    locationServicesEnabled: false,
  });
  assert.equal(getNetworkGuardPresentation(browserSnap).primaryAction, 'NONE');
  assert.equal(getNetworkGuardPresentation(browserSnap).showRecheckButton, true);
});

test('NITRO HTML login signature matcher validates quoted, unquoted, and JSON callback www.n.net signatures', async () => {
  const {
    NITRO_DOMAIN_HOST,
    NITRO_LOGIN_PROBE_URL,
    NITRO_LOGIN_CALLBACK_PROBE_URL,
    NITRO_INDEX_PROBE_URL,
    NITRO_LOGIN_HTML_SIGNATURE,
    matchesNitroLoginHtmlSignature,
  } = await import('./networkGuardLogic');

  assert.equal(NITRO_DOMAIN_HOST, 'www.n.net');
  assert.equal(NITRO_LOGIN_PROBE_URL, 'http://www.n.net/login');
  assert.equal(
    NITRO_LOGIN_CALLBACK_PROBE_URL,
    'http://www.n.net/login?var=callBack'
  );
  assert.equal(NITRO_INDEX_PROBE_URL, 'http://www.n.net/index.html');
  assert.equal(
    NITRO_LOGIN_HTML_SIGNATURE,
    'link-login-only="http://www.n.net/login"'
  );
  assert.equal(
    matchesNitroLoginHtmlSignature(
      '<form link-login-only="http://www.n.net/login"></form>'
    ),
    true
  );
  assert.equal(
    matchesNitroLoginHtmlSignature(
      '<div LINK-LOGIN-ONLY="HTTP://WWW.N.NET/LOGIN"></div>'
    ),
    true
  );
  assert.equal(
    matchesNitroLoginHtmlSignature(
      '<script src=js/main.min.js link-login-only=http://www.n.net/login></script>'
    ),
    true
  );
  assert.equal(
    matchesNitroLoginHtmlSignature(
      '{"logged_in":"no","link_login_only":"http://www.n.net/login","action":"onLoginStart"}'
    ),
    true
  );
  assert.equal(
    matchesNitroLoginHtmlSignature(
      '<div link-login-only="http://other.net/login"></div>'
    ),
    false
  );
  assert.equal(
    matchesNitroLoginHtmlSignature(
      '<script src=js/main.min.js link-login-only=http://10.0.0.1/login></script>'
    ),
    false
  );
  assert.equal(matchesNitroLoginHtmlSignature(''), false);
  assert.equal(matchesNitroLoginHtmlSignature(null), false);
});

test('resolveNitroSectionLockPolicy locks customers off-NITRO, unlocks on-NITRO, and always exempts MT Admin', async () => {
  const { resolveNitroSectionLockPolicy } = await import('./networkGuardLogic');

  const offNetwork = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: 'Home-WiFi',
    locationPermissionGranted: true,
    locationServicesEnabled: true,
  });

  const customerLocked = resolveNitroSectionLockPolicy(offNetwork, false);
  assert.equal(customerLocked.isLocked, true);
  assert.equal(customerLocked.isAdminExempt, false);
  assert.equal(customerLocked.showRecheckButton, true);
  assert.equal(customerLocked.showWifiSettingsButton, true);

  const adminExempt = resolveNitroSectionLockPolicy(offNetwork, true);
  assert.equal(adminExempt.isLocked, false);
  assert.equal(adminExempt.isAdminExempt, true);

  const onNitro = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: true,
    rawSsid: 'NITRO',
    locationPermissionGranted: true,
    locationServicesEnabled: true,
    mikrotikGatewayConfirmed: true,
  });
  const customerUnlocked = resolveNitroSectionLockPolicy(onNitro, false);
  assert.equal(customerUnlocked.isLocked, false);
  assert.equal(customerUnlocked.isAdminExempt, false);

  const wifiOff = evaluateNetworkGuardSnapshot({
    supported: true,
    wifiConnected: false,
    locationPermissionGranted: true,
    locationServicesEnabled: true,
  });
  const customerWifiOff = resolveNitroSectionLockPolicy(wifiOff, false);
  assert.equal(customerWifiOff.isLocked, true);
  assert.equal(customerWifiOff.status, 'WIFI_DISCONNECTED');
});

test('resolveLiveBroadcastAccessPolicy locks Live Broadcast for customers without hotspot login', async () => {
  const { resolveLiveBroadcastAccessPolicy } = await import(
    './liveBroadcastLockLogic'
  );

  const lockedCustomer = resolveLiveBroadcastAccessPolicy({
    isHotspotLoggedIn: false,
    isCloudAdmin: false,
  });
  assert.equal(lockedCustomer.locked, true);
  assert.ok(lockedCustomer.alertMessageAr.includes('كود الهوتسبوت'));

  const loggedInCustomer = resolveLiveBroadcastAccessPolicy({
    isHotspotLoggedIn: true,
    isCloudAdmin: false,
  });
  assert.equal(loggedInCustomer.locked, false);

  const adminNotLoggedIn = resolveLiveBroadcastAccessPolicy({
    isHotspotLoggedIn: false,
    isCloudAdmin: true,
  });
  assert.equal(adminNotLoggedIn.locked, false);
});

test('Android Native & Web contract check: NetworkGuard probes www.n.net domain only over TRANSPORT_WIFI and enforces section & service locks', () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  const networkGuardKt = read(
    'app/src/main/java/com/nitro/hotspot/network/NetworkGuard.kt'
  );
  assert.ok(networkGuardKt.includes('http://www.n.net/login?var=callBack'));
  assert.ok(networkGuardKt.includes('http://www.n.net/index.html'));
  assert.ok(networkGuardKt.includes('http://www.n.net/login'));
  assert.equal(
    networkGuardKt.includes('10.0.0.1'),
    false,
    'NetworkGuard must verify strictly via www.n.net domain and never probe IP 10.0.0.1'
  );
  assert.ok(networkGuardKt.includes('isAllowedNitroDomainHost'));
  assert.ok(networkGuardKt.includes('ignoreCase = true'));
  assert.ok(networkGuardKt.includes('TRANSPORT_WIFI'));
  assert.ok(networkGuardKt.includes('wifiNetwork.openConnection(url)'));
  assert.ok(networkGuardKt.includes('PROBE_TIMEOUT_MS = 3000'));
  assert.ok(networkGuardKt.includes('useCaches = false'));

  const secXml = read('app/src/main/res/xml/network_security_config.xml');
  assert.ok(secXml.includes('cleartextTrafficPermitted="true"'));
  assert.ok(secXml.includes('>www.n.net<'));
  assert.ok(secXml.includes('>n.net<'));

  const manifestXml = read('app/src/main/AndroidManifest.xml');
  assert.ok(
    manifestXml.includes(
      'android:networkSecurityConfig="@xml/network_security_config"'
    )
  );

  const managerKt = read(
    'app/src/main/java/com/nitro/hotspot/network/NitroNetworkGuardManager.kt'
  );
  assert.ok(managerKt.includes('NetworkGuard.probeNitroNetwork'));
  assert.ok(managerKt.includes('TRANSPORT_WIFI'));
  assert.ok(managerKt.includes('fun isAuthorizedOrAdminBypass(): Boolean'));
  assert.ok(managerKt.includes('silentIfAlreadyAuthorized'));

  const webBridgeKt = read(
    'app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt'
  );
  assert.ok(webBridgeKt.includes('fun getNetworkGuardStateJson(): String'));
  assert.ok(webBridgeKt.includes('fun recheckNetworkGuard(): String'));
  assert.ok(webBridgeKt.includes('fun isNetworkGuardAuthorized(): Boolean'));
  assert.ok(
    webBridgeKt.includes('fun setAdminNetworkBypass(enabled: Boolean): Boolean')
  );
  assert.ok(webBridgeKt.includes('fun openWifiSettings(): Boolean'));

  const mikrotikPluginKt = read(
    'app/src/main/java/com/nitro/hotspot/MikrotikBridgePlugin.kt'
  );
  assert.ok(mikrotikPluginKt.includes('if (!isNetworkGuardAllowed())'));

  const mainActivityKt = read(
    'app/src/main/java/com/nitro/hotspot/MainActivity.kt'
  );
  assert.ok(mainActivityKt.includes('isAuthorizedOrAdminBypass()'));
  assert.ok(mainActivityKt.includes('onNetworkUnauthorized'));
  assert.ok(mainActivityKt.includes(NETWORK_GUARD_STATE_EVENT_NAME));
  assert.ok(mainActivityKt.includes('silentIfAlreadyAuthorized = true'));

  const liveSvcKt = read(
    'app/src/main/java/com/nitro/hotspot/alerts/NitroLiveConnectionService.kt'
  );
  assert.ok(liveSvcKt.includes('fun onNetworkUnauthorized'));
  assert.ok(liveSvcKt.includes('isNitroNetworkAuthorized'));

  const alertWorkerKt = read(
    'app/src/main/java/com/nitro/hotspot/alerts/UsageAlertWorker.kt'
  );
  assert.ok(alertWorkerKt.includes('verifyAuthorizedNow()'));

  const keystoreB64Path = path.join(root, 'app/nitro-debug-signing.b64.txt');
  assert.ok(
    fs.existsSync(keystoreB64Path),
    'Persistent Android signing keystore (base64 text) must exist so APK upgrades keep a stable signature'
  );
  const decodedKeystore = Buffer.from(
    fs.readFileSync(keystoreB64Path, 'utf8').replace(/\s+/g, ''),
    'base64'
  );
  assert.ok(
    decodedKeystore.length > 1000 && decodedKeystore[0] === 0x30,
    'Decoded persistent Android signing keystore must be a valid PKCS12 ASN.1 DER archive'
  );
  const gradleKts = read('app/build.gradle.kts');
  assert.ok(gradleKts.includes('nitro-debug-signing.b64.txt'));
  assert.ok(gradleKts.includes('enableV2Signing = true'));
  assert.ok(gradleKts.includes('import java.io.File'));
  assert.ok(gradleKts.includes('import java.util.Base64'));
  assert.ok(
    !/java\.(io|util)\.[A-Z]/.test(gradleKts.replace(/^import\s+java\..*$/gm, '')),
    'app/build.gradle.kts must not use inline java.io./java.util. class references (shadowed by Gradle Project.java)'
  );
});

