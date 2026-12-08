'use strict';

/**
 * Binary AndroidManifest.xml (AXML) encoder.
 *
 * The generated APK has no Android SDK available at runtime, so the manifest is
 * written directly in the compiled resource format the platform expects:
 *   ResXMLTree_header -> ResStringPool -> ResXMLTree_resourceMap -> XML chunks
 */

const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_TYPE = 0x0003;
const RES_XML_START_NAMESPACE_TYPE = 0x0100;
const RES_XML_END_NAMESPACE_TYPE = 0x0101;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const RES_XML_END_ELEMENT_TYPE = 0x0103;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;

const NO_ENTRY = 0xffffffff;
const ANDROID_NS = 'http://schemas.android.com/apk/res/android';
const ANDROID_PREFIX = 'android';

const TYPE_REFERENCE = 0x01;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const TYPE_INT_BOOLEAN = 0x12;

/** framework attribute ids (android.R.attr.*) used by generated manifests */
const ANDROID_ATTR_IDS = {
  theme: 0x01010000,
  label: 0x01010001,
  icon: 0x01010002,
  name: 0x01010003,
  permission: 0x01010006,
  enabled: 0x0101000e,
  exported: 0x01010010,
  authorities: 0x01010018,
  launchMode: 0x0101001d,
  screenOrientation: 0x0101001e,
  configChanges: 0x0101001f,
  minSdkVersion: 0x0101020c,
  versionCode: 0x0101021b,
  versionName: 0x0101021c,
  windowSoftInputMode: 0x0101022b,
  targetSdkVersion: 0x01010270,
  allowBackup: 0x01010280,
  hardwareAccelerated: 0x010102d3,
  supportsRtl: 0x010103af,
  usesCleartextTraffic: 0x010104ec,
};

class StringPool {
  constructor() {
    this.items = [];
    this.index = new Map();
  }

  add(value) {
    const str = String(value);
    if (this.index.has(str)) return this.index.get(str);
    const at = this.items.length;
    this.items.push(str);
    this.index.set(str, at);
    return at;
  }

  get size() {
    return this.items.length;
  }
}

function encodeLength(value) {
  if (value > 0x7f) return [0x80 | ((value >> 8) & 0xff), value & 0xff];
  return [value];
}

function encodeUtf8Entry(str) {
  const body = Buffer.from(str, 'utf8');
  return Buffer.concat([
    Buffer.from([...encodeLength(str.length), ...encodeLength(body.length)]),
    body,
    Buffer.from([0]),
  ]);
}

function encodeStringPool(pool) {
  const headerSize = 28;
  const stringsStart = headerSize + 4 * pool.size;
  const parts = pool.items.map((item) => encodeUtf8Entry(item));
  let data = Buffer.concat(parts);
  const pad = (4 - (data.length % 4)) % 4;
  if (pad > 0) data = Buffer.concat([data, Buffer.alloc(pad)]);

  const size = stringsStart + data.length;
  const buf = Buffer.alloc(size);
  buf.writeUInt16LE(RES_STRING_POOL_TYPE, 0);
  buf.writeUInt16LE(headerSize, 2);
  buf.writeUInt32LE(size, 4);
  buf.writeUInt32LE(pool.size, 8);
  buf.writeUInt32LE(0, 12); // styleCount
  buf.writeUInt32LE(0x100, 16); // UTF8_FLAG
  buf.writeUInt32LE(stringsStart, 20);
  buf.writeUInt32LE(0, 24); // stylesStart

  let offset = 0;
  parts.forEach((part, i) => {
    buf.writeUInt32LE(offset, headerSize + i * 4);
    offset += part.length;
  });
  data.copy(buf, stringsStart);
  return buf;
}

function encodeResourceMap(resIds) {
  const buf = Buffer.alloc(8 + resIds.length * 4);
  buf.writeUInt16LE(RES_XML_RESOURCE_MAP_TYPE, 0);
  buf.writeUInt16LE(8, 2);
  buf.writeUInt32LE(buf.length, 4);
  resIds.forEach((id, i) => buf.writeUInt32LE(id >>> 0, 8 + i * 4));
  return buf;
}

function typedValue(attr, pool) {
  switch (attr.type || 'string') {
    case 'string': {
      const at = pool.add(attr.value == null ? '' : attr.value);
      return { raw: at, dataType: TYPE_STRING, data: at };
    }
    case 'reference':
      return { raw: NO_ENTRY, dataType: TYPE_REFERENCE, data: attr.value >>> 0 };
    case 'bool':
      return { raw: NO_ENTRY, dataType: TYPE_INT_BOOLEAN, data: attr.value ? 0xffffffff : 0 };
    case 'hex':
      return { raw: NO_ENTRY, dataType: TYPE_INT_HEX, data: attr.value >>> 0 };
    case 'int':
      return { raw: NO_ENTRY, dataType: TYPE_INT_DEC, data: (attr.value | 0) >>> 0 };
    default:
      throw new Error(`unsupported attribute type: ${attr.type}`);
  }
}

/**
 * @param {{name: string, attrs?: Array, children?: Array}} root
 * @returns {Buffer} compiled AXML
 */
function encodeAxml(root) {
  const pool = new StringPool();
  const resIds = [];
  let line = 0;

  const nsUriIdx = pool.add(ANDROID_NS);
  const nsPrefixIdx = pool.add(ANDROID_PREFIX);
  const androidNs = nsUriIdx;

  const attrNameIdx = (name) => {
    const at = pool.add(name);
    const id = ANDROID_ATTR_IDS[name];
    if (!id) throw new Error(`unknown android attribute: ${name}`);
    while (resIds.length <= at) resIds.push(0);
    resIds[at] = id;
    return at;
  };

  const chunks = [];

  const namespaceChunk = (type, prefixIdx, uriIdx) => {
    const buf = Buffer.alloc(24);
    buf.writeUInt16LE(type, 0);
    buf.writeUInt16LE(16, 2);
    buf.writeUInt32LE(24, 4);
    buf.writeUInt32LE(++line, 8);
    buf.writeUInt32LE(NO_ENTRY, 12);
    buf.writeUInt32LE(prefixIdx, 16);
    buf.writeUInt32LE(uriIdx, 20);
    return buf;
  };

  const startElement = (node) => {
    const nameIdx = pool.add(node.name);
    const attrs = (node.attrs || []).map((attr) => {
      const isAndroid = attr.ns === 'android';
      return {
        attr,
        nsIdx: isAndroid ? androidNs : NO_ENTRY,
        nameIdx: isAndroid ? attrNameIdx(attr.name) : pool.add(attr.name),
        id: isAndroid ? ANDROID_ATTR_IDS[attr.name] : 0,
      };
    });
    attrs.sort((a, b) => (a.id >>> 0) - (b.id >>> 0));

    const headerSize = 16; // ResXMLTree_node header; ResXMLTree_attrExt follows it
    const size = headerSize + 20 + attrs.length * 20;
    const buf = Buffer.alloc(size);
    buf.writeUInt16LE(RES_XML_START_ELEMENT_TYPE, 0);
    buf.writeUInt16LE(headerSize, 2);
    buf.writeUInt32LE(size, 4);
    buf.writeUInt32LE(++line, 8);
    buf.writeUInt32LE(NO_ENTRY, 12); // comment
    buf.writeUInt32LE(NO_ENTRY, 16); // element namespace (none)
    buf.writeUInt32LE(nameIdx, 20);
    buf.writeUInt16LE(20, 24); // attributeStart
    buf.writeUInt16LE(20, 26); // attributeSize
    buf.writeUInt16LE(attrs.length, 28);
    buf.writeUInt16LE(0, 30);
    buf.writeUInt16LE(0, 32);
    buf.writeUInt16LE(0, 34);

    let at = headerSize + 20;
    for (const entry of attrs) {
      const value = typedValue(entry.attr, pool);
      buf.writeUInt32LE(entry.nsIdx, at);
      buf.writeUInt32LE(entry.nameIdx, at + 4);
      buf.writeUInt32LE(value.raw, at + 8);
      buf.writeUInt16LE(8, at + 12);
      buf.writeUInt8(0, at + 14);
      buf.writeUInt8(value.dataType, at + 15);
      buf.writeUInt32LE(value.data, at + 16);
      at += 20;
    }
    return buf;
  };

  const endElement = (node) => {
    const nameIdx = pool.add(node.name);
    const buf = Buffer.alloc(24);
    buf.writeUInt16LE(RES_XML_END_ELEMENT_TYPE, 0);
    buf.writeUInt16LE(16, 2);
    buf.writeUInt32LE(24, 4);
    buf.writeUInt32LE(++line, 8);
    buf.writeUInt32LE(NO_ENTRY, 12);
    buf.writeUInt32LE(NO_ENTRY, 16);
    buf.writeUInt32LE(nameIdx, 20);
    return buf;
  };

  const walk = (node) => {
    chunks.push(startElement(node));
    for (const child of node.children || []) walk(child);
    chunks.push(endElement(node));
  };

  chunks.push(namespaceChunk(RES_XML_START_NAMESPACE_TYPE, nsPrefixIdx, nsUriIdx));
  walk(root);
  chunks.push(namespaceChunk(RES_XML_END_NAMESPACE_TYPE, nsPrefixIdx, nsUriIdx));

  const ids = Array.from({ length: pool.size }, (_, i) => resIds[i] || 0);
  const body = Buffer.concat([encodeStringPool(pool), encodeResourceMap(ids), ...chunks]);

  const header = Buffer.alloc(8);
  header.writeUInt16LE(RES_XML_TYPE, 0);
  header.writeUInt16LE(8, 2);
  header.writeUInt32LE(8 + body.length, 4);
  return Buffer.concat([header, body]);
}

module.exports = { encodeAxml, ANDROID_NS, ANDROID_ATTR_IDS };
