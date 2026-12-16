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

test('Android Native & Web contract check: real-time NetworkCallback, fail-closed bridges, and root gate wiring', () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  const matcherKt = read(
    'app/src/main/java/com/nitro/hotspot/network/NitroNetworkGuardMatcher.kt'
  );
  assert.ok(matcherKt.includes('Normalizer.Form.NFKC'));
  assert.ok(matcherKt.includes('Normalizer.Form.NFD'));
  assert.ok(matcherKt.includes('\\u0640'));
  assert.ok(matcherKt.includes('normalized.contains("nitro")'));
  assert.ok(matcherKt.includes('normalized.contains("نيترو")'));

  const managerKt = read(
    'app/src/main/java/com/nitro/hotspot/network/NitroNetworkGuardManager.kt'
  );
  assert.ok(managerKt.includes('FLAG_INCLUDE_LOCATION_INFO'));
  assert.ok(managerKt.includes('LocationManager.MODE_CHANGED_ACTION'));
  assert.ok(managerKt.includes('WifiManager.WIFI_STATE_CHANGED_ACTION'));
  assert.ok(managerKt.includes('NitroLiveConnectionService.stop(appContext, clearSession = false)'));
  assert.ok(managerKt.includes('NitroNotificationHelper.cancelCaptivePortalNotification(appContext)'));

  const sysBridgeKt = read(
    'app/src/main/java/com/nitro/hotspot/utils/AndroidSystemBridge.kt'
  );
  assert.ok(sysBridgeKt.includes('LocationManagerCompat.isLocationEnabled'));
  assert.ok(sysBridgeKt.includes('Settings.Panel.ACTION_WIFI'));
  assert.ok(sysBridgeKt.includes('Settings.ACTION_LOCATION_SOURCE_SETTINGS'));
  assert.ok(sysBridgeKt.includes('sanitizeWifiSsid(callbackWifiInfo?.ssid)'));

  const webBridgeKt = read(
    'app/src/main/java/com/nitro/hotspot/web/NitroWebBridge.kt'
  );
  assert.ok(webBridgeKt.includes('fun getNetworkGuardStateJson(): String'));
  assert.ok(webBridgeKt.includes('fun recheckNetworkGuard(): String'));
  assert.ok(webBridgeKt.includes('fun openWifiSettings(): Boolean'));
  assert.ok(webBridgeKt.includes('fun openLocationSettings(): Boolean'));
  assert.ok(webBridgeKt.includes('container.networkGuardManager.isAuthorizedNow()'));

  const mikrotikPluginKt = read(
    'app/src/main/java/com/nitro/hotspot/MikrotikBridgePlugin.kt'
  );
  assert.ok(mikrotikPluginKt.includes('networkGuardAllowedProvider'));
  assert.ok(mikrotikPluginKt.includes('NETWORK_GUARD_BLOCKED'));

  const mainActivityKt = read(
    'app/src/main/java/com/nitro/hotspot/MainActivity.kt'
  );
  assert.ok(mainActivityKt.includes('appContainer.networkGuardManager.startObserving()'));
  assert.ok(mainActivityKt.includes(NETWORK_GUARD_STATE_EVENT_NAME));
  assert.ok(mainActivityKt.includes('BLOCKED_NETWORK_GUARD'));
  assert.ok(mainActivityKt.includes('data-testid="nitro-network-guard-gate"'));

  const appTsx = read('src/App.tsx');
  assert.ok(appTsx.includes('<NitroNetworkGuardGate themeMode={themeMode}>'));

  const gateTsx = read('src/components/NitroNetworkGuardGate.tsx');
  assert.ok(gateTsx.includes('data-testid="nitro-network-guard-gate"'));
  assert.ok(gateTsx.includes('if (snapshot.authorized && !isUnlockTransition)'));
});
