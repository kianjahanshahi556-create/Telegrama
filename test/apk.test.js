'use strict';

/**
 * Real APK verification.
 *
 * The APK produced by lib/apk is checked three ways:
 *  1. structure (ZIP entries, DEX magic, binary manifest contents)
 *  2. our own APK Signature Scheme v2 verifier (digest + RSA signature)
 *  3. Google's own tools (apksigner / aapt2) when they are available
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const { buildApk } = require('../lib/apk/apk');
const { readZip } = require('../lib/apk/zip');
const { verifyApk } = require('../lib/apk/signv2');

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`ok   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error.message });
    console.log(`FAIL ${name}: ${error.message}`);
  }
}

function findTool(name) {
  const candidates = [
    process.env[`${name.toUpperCase()}_BIN`],
    path.join(__dirname, '..', 'tools', 'android', name),
    `/tmp/asdk/bt/android-14/${name}`,
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const workDir = path.join(os.tmpdir(), 'apk-forge-test');
fs.mkdirSync(workDir, { recursive: true });

const spec = {
  appName: 'یادداشت روزانه',
  packageName: 'com.appjet.testapp',
  versionCode: 3,
  versionName: '1.2',
  html:
    '<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8">' +
    '<title>یادداشت</title></head><body><h1>سلام دنیا</h1></body></html>',
};

const apk = buildApk(spec);
const apkPath = path.join(workDir, 'app.apk');
fs.writeFileSync(apkPath, apk.buffer);

check('APK has plausible size', () => {
  assert(apk.buffer.length > 4000, `too small: ${apk.buffer.length}`);
});

check('ZIP contains manifest, dex and web assets', () => {
  const zip = readZip(apk.buffer);
  const names = zip.files.map((file) => file.name);
  for (const required of ['AndroidManifest.xml', 'classes.dex', 'assets/www/index.html']) {
    assert(names.includes(required), `missing ${required} in ${names.join(',')}`);
  }
});

check('classes.dex is a real DEX file', () => {
  const zip = readZip(apk.buffer);
  const dex = zip.files.find((file) => file.name === 'classes.dex').data;
  assert.strictEqual(dex.subarray(0, 4).toString('latin1'), 'dex\n');
  assert(/^035\0/.test(dex.subarray(4, 8).toString('latin1')), 'unexpected dex version');
  assert(dex.includes(Buffer.from('appjet/shell/MainActivity')), 'shell activity missing from dex');
});

check('AndroidManifest.xml is compiled binary XML', () => {
  const zip = readZip(apk.buffer);
  const manifest = zip.files.find((file) => file.name === 'AndroidManifest.xml').data;
  assert.strictEqual(manifest.readUInt16LE(0), 0x0003, 'not an AXML document');
  assert.strictEqual(manifest.readUInt32LE(4), manifest.length, 'bad AXML size field');
  assert(manifest.includes(Buffer.from('com.appjet.testapp')), 'package name missing');
  assert(manifest.includes(Buffer.from('appjet.shell.MainActivity')), 'activity missing');
  assert(manifest.includes(Buffer.from('android.intent.category.LAUNCHER')), 'launcher missing');
});

check('generated web app is inside the APK', () => {
  const zip = readZip(apk.buffer);
  const html = zip.files.find((file) => file.name === 'assets/www/index.html').data.toString('utf8');
  assert(html.includes('سلام دنیا'), 'html content lost');
});

check('APK Signature Scheme v2 verifies', () => {
  const verified = verifyApk(apk.buffer);
  assert.strictEqual(verified.ok, true, verified.reason);
});

const apksigner = findTool('apksigner');
if (apksigner) {
  check('Google apksigner accepts the signature', () => {
    const output = execFileSync(apksigner, ['verify', '--verbose', '--print-certs', apkPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert(/Verifies/.test(output), output);
    assert(/v2 scheme \(APK Signature Scheme v2\): true/.test(output), output);
    assert(/CN=AppJet APK Builder/.test(output), output);
  });
} else {
  console.log('skip apksigner (tool not available)');
}

const aapt2 = findTool('aapt2');
if (aapt2) {
  check('Google aapt2 parses the compiled manifest', () => {
    // aapt2 exits non-zero for an APK without resources.arsc, but still prints badging.
    const run = spawnSync(aapt2, ['dump', 'badging', apkPath], { encoding: 'utf8' });
    const output = `${run.stdout || ''}${run.stderr || ''}`;
    assert(/package: name='com\.appjet\.testapp'/.test(output), output);
    assert(/versionCode='3'/.test(output), output);
    assert(/versionName='1\.2'/.test(output), output);
    assert(/sdkVersion:'24'/.test(output), output);
    assert(/targetSdkVersion:'34'/.test(output), output);
    assert(/launchable-activity: name='appjet\.shell\.MainActivity'/.test(output), output);
    assert(/application: label='یادداشت روزانه'/.test(output), output);
    assert(!/Bad XML block/.test(output), output);
  });
} else {
  console.log('skip aapt2 (tool not available)');
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
  console.error(`\nAPK written for inspection: ${apkPath}`);
  process.exit(1);
}
