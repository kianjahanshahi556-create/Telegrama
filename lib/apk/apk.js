'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { encodeAxml } = require('./axml');
const { zipParts, makeEocd } = require('./zip');
const { contentDigest, buildSigningBlock } = require('./signv2');

const ROOT = path.join(__dirname, '..', '..');
const DEX_PATH = path.join(ROOT, 'assets', 'dex', 'classes.dex');
const KEY_PATH = process.env.APK_SIGNING_KEY_PATH || path.join(ROOT, 'keys', 'apk-signing-key.pem');
const CERT_PATH = process.env.APK_SIGNING_CERT_PATH || path.join(ROOT, 'keys', 'apk-signing-cert.pem');

// v2-only signing (no JAR/v1 signature) requires API 24+; the generated
// WebView shell needs nothing newer than that.
const MIN_SDK = 24;
const TARGET_SDK = 34;
const ACTIVITY = 'appjet.shell.MainActivity';
const PERMISSIONS = ['android.permission.INTERNET', 'android.permission.VIBRATE'];

function escapeAndroidString(value) {
  // Android string resources treat these as escapes; keep labels/names literal.
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n\t]/g, ' ').slice(0, 60);
}

/**
 * @param {{appName: string, packageName: string, versionCode?: number, versionName?: string}} spec
 */
function buildManifestXml(spec) {
  const label = escapeAndroidString(spec.appName || 'AppJet App');
  const versionCode = Number.isInteger(spec.versionCode) ? spec.versionCode : 1;
  const versionName = spec.versionName || '1.0';

  const tree = {
    name: 'manifest',
    attrs: [
      { name: 'package', type: 'string', value: spec.packageName },
      { ns: 'android', name: 'versionCode', type: 'int', value: versionCode },
      { ns: 'android', name: 'versionName', type: 'string', value: versionName },
    ],
    children: [
      ...PERMISSIONS.map((permission) => ({
        name: 'uses-permission',
        attrs: [{ ns: 'android', name: 'name', type: 'string', value: permission }],
      })),
      {
        name: 'uses-sdk',
        attrs: [
          { ns: 'android', name: 'minSdkVersion', type: 'int', value: MIN_SDK },
          { ns: 'android', name: 'targetSdkVersion', type: 'int', value: TARGET_SDK },
        ],
      },
      {
        name: 'application',
        attrs: [
          { ns: 'android', name: 'label', type: 'string', value: label },
          { ns: 'android', name: 'allowBackup', type: 'bool', value: true },
          { ns: 'android', name: 'supportsRtl', type: 'bool', value: true },
          { ns: 'android', name: 'hardwareAccelerated', type: 'bool', value: true },
          { ns: 'android', name: 'usesCleartextTraffic', type: 'bool', value: true },
        ],
        children: [
          {
            name: 'activity',
            attrs: [
              { ns: 'android', name: 'name', type: 'string', value: ACTIVITY },
              { ns: 'android', name: 'label', type: 'string', value: label },
              { ns: 'android', name: 'exported', type: 'bool', value: true },
              { ns: 'android', name: 'configChanges', type: 'hex', value: 0x4a0 },
              { ns: 'android', name: 'windowSoftInputMode', type: 'hex', value: 0x10 },
            ],
            children: [
              {
                name: 'intent-filter',
                children: [
                  {
                    name: 'action',
                    attrs: [
                      {
                        ns: 'android',
                        name: 'name',
                        type: 'string',
                        value: 'android.intent.action.MAIN',
                      },
                    ],
                  },
                  {
                    name: 'category',
                    attrs: [
                      {
                        ns: 'android',
                        name: 'name',
                        type: 'string',
                        value: 'android.intent.category.LAUNCHER',
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  return encodeAxml(tree);
}

function readSigningMaterial() {
  const keyPem = fs.readFileSync(KEY_PATH, 'utf8');
  const certPem = fs.readFileSync(CERT_PATH, 'utf8');
  const certificateDer = new crypto.X509Certificate(certPem).raw;
  return { keyPem, certificateDer };
}

/**
 * Build a complete, v2-signed APK.
 * @returns {{buffer: Buffer, size: number, sha256: string, entries: string[]}}
 */
function buildApk(spec) {
  const dex = fs.readFileSync(DEX_PATH);
  if (dex.subarray(0, 4).toString('latin1') !== 'dex\n') {
    throw new Error('assets/dex/classes.dex is missing or not a DEX file');
  }
  const html = spec.html || '<!doctype html><meta charset="utf-8"><h1>AppJet</h1>';
  const manifest = buildManifestXml(spec);

  const entries = [
    { name: 'AndroidManifest.xml', data: manifest },
    { name: 'classes.dex', data: dex },
    { name: 'assets/www/index.html', data: Buffer.from(html, 'utf8') },
  ];
  if (spec.extraAssets) {
    for (const [name, content] of Object.entries(spec.extraAssets)) {
      entries.push({ name, data: Buffer.from(content, 'utf8') });
    }
  }

  const { entriesBuffer, centralBuffer, count, names } = zipParts(entries);
  const eocdForDigest = makeEocd(count, centralBuffer.length, entriesBuffer.length);
  const digest = contentDigest(entriesBuffer, centralBuffer, eocdForDigest);

  const { keyPem, certificateDer } = readSigningMaterial();
  const block = buildSigningBlock(digest, keyPem, certificateDer);
  const eocd = makeEocd(count, centralBuffer.length, entriesBuffer.length + block.length);

  const buffer = Buffer.concat([entriesBuffer, block, centralBuffer, eocd]);
  return {
    buffer,
    size: buffer.length,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    entries: names,
  };
}

module.exports = {
  buildApk,
  buildManifestXml,
  MIN_SDK,
  TARGET_SDK,
  ACTIVITY,
  DEX_PATH,
  KEY_PATH,
  CERT_PATH,
};
