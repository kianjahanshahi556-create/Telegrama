'use strict';

const crypto = require('crypto');

/**
 * APK Signature Scheme v2 (block id 0x7109871a).
 *
 * Implemented with node:crypto only so the service can sign a real, installable
 * APK without the Android SDK or apksigner being present on the server.
 */

const V2_BLOCK_ID = 0x7109871a;
const APK_SIG_BLOCK_MAGIC = Buffer.from('APK Sig Block 42', 'utf8');
const SIG_RSA_PKCS1_V1_5_WITH_SHA256 = 0x0103;
const CHUNK_SIZE = 1024 * 1024;

function u32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value >>> 0, 0);
  return buf;
}

function u64(value) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(value), 0);
  return buf;
}

function lp(buf) {
  return Buffer.concat([u32(buf.length), buf]);
}

function chunkedDigest(data, algorithm) {
  const digests = [];
  for (let at = 0; at < data.length; at += CHUNK_SIZE) {
    const chunk = data.subarray(at, Math.min(at + CHUNK_SIZE, data.length));
    const hash = crypto.createHash(algorithm);
    hash.update(Buffer.from([0xa5]));
    hash.update(u32(chunk.length));
    hash.update(chunk);
    digests.push(hash.digest());
  }
  const top = crypto.createHash(algorithm);
  top.update(Buffer.from([0x5a]));
  top.update(u32(digests.length));
  for (const digest of digests) top.update(digest);
  return top.digest();
}

/**
 * Content digest over the three signed sections of the APK.
 * The EOCD must be passed with its central-directory offset pointing at the
 * signing block, exactly as a verifier reconstructs it.
 */
function contentDigest(entriesBuffer, centralBuffer, eocdForDigest, algorithm = 'sha256') {
  const digest = crypto.createHash(algorithm);
  digest.update(Buffer.from([0x5a]));
  digest.update(u32(3));
  digest.update(chunkedDigest(entriesBuffer, algorithm));
  digest.update(chunkedDigest(centralBuffer, algorithm));
  digest.update(chunkedDigest(eocdForDigest, algorithm));
  return digest.digest();
}

function buildSigningBlock(digest, privateKeyPem, certificateDer) {
  const digestEntry = lp(Buffer.concat([u32(SIG_RSA_PKCS1_V1_5_WITH_SHA256), digest]));
  const certificates = lp(certificateDer);

  // signed data = digests + certificates + (empty) additional attributes
  const signedData = Buffer.concat([lp(digestEntry), certificates, lp(Buffer.alloc(0))]);
  const signature = crypto.sign('sha256', signedData, privateKeyPem);
  const signatures = lp(Buffer.concat([u32(SIG_RSA_PKCS1_V1_5_WITH_SHA256), lp(signature)]));
  const publicKey = crypto
    .createPublicKey(privateKeyPem)
    .export({ type: 'spki', format: 'der' });

  const signer = Buffer.concat([lp(signedData), signatures, lp(publicKey)]);
  const v2Value = lp(signer);

  const pair = Buffer.concat([u64(4 + v2Value.length), u32(V2_BLOCK_ID), v2Value]);
  // The size field is repeated right before the magic so verifiers can locate
  // the block by scanning backwards from the central directory.
  const blockSize = pair.length + 8 + APK_SIG_BLOCK_MAGIC.length;
  return Buffer.concat([
    u64(blockSize),
    pair,
    u64(blockSize),
    APK_SIG_BLOCK_MAGIC,
  ]);
}

function findEocd(buffer) {
  const lowest = Math.max(0, buffer.length - 66000);
  for (let at = buffer.length - 22; at >= lowest; at -= 1) {
    if (buffer.readUInt32LE(at) === 0x06054b50) return at;
  }
  throw new Error('EOCD not found');
}

/**
 * Independent structural verification used by the test suite: re-derives the
 * content digest and checks the RSA signature against the embedded certificate.
 */
function verifyApk(buffer) {
  const eocd = findEocd(buffer);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  const centralSize = buffer.readUInt32LE(eocd + 12);

  if (buffer.subarray(centralOffset - 16, centralOffset).toString('utf8') !== 'APK Sig Block 42') {
    return { ok: false, reason: 'missing APK signing block magic' };
  }
  const blockSize = Number(buffer.readBigUInt64LE(centralOffset - 24));
  const blockStart = centralOffset - (blockSize + 8);

  const block = buffer.subarray(blockStart, centralOffset);
  const pairLength = Number(block.readBigUInt64LE(8)); // id + value length
  const id = block.readUInt32LE(16);
  if (id !== V2_BLOCK_ID) return { ok: false, reason: `unexpected block id ${id.toString(16)}` };

  const value = block.subarray(20, 20 + pairLength - 4);
  const signerSequence = value.subarray(4);
  const signerLength = signerSequence.readUInt32LE(0);
  const signer = signerSequence.subarray(4, 4 + signerLength);

  let at = 0;
  const readLp = (buf) => {
    const length = buf.readUInt32LE(at);
    const slice = buf.subarray(at + 4, at + 4 + length);
    at += 4 + length;
    return slice;
  };

  const signedData = readLp(signer);
  const signatures = readLp(signer);
  const publicKeyDer = readLp(signer);

  const eocdForDigest = Buffer.from(buffer.subarray(eocd, eocd + 22));
  eocdForDigest.writeUInt32LE(blockStart, 16);
  const expected = contentDigest(
    buffer.subarray(0, blockStart),
    buffer.subarray(centralOffset, centralOffset + centralSize),
    eocdForDigest,
  );

  const digestSection = signedData.readUInt32LE(0);
  const digestAlgorithm = signedData.readUInt32LE(4);
  const digestValue = signedData.subarray(8, 4 + digestSection);
  if (digestAlgorithm !== SIG_RSA_PKCS1_V1_5_WITH_SHA256) {
    return { ok: false, reason: `unexpected digest algorithm ${digestAlgorithm}` };
  }
  if (!digestValue.equals(expected)) {
    return { ok: false, reason: 'content digest mismatch' };
  }

  const sigAlgorithm = signatures.readUInt32LE(0);
  const sigLength = signatures.readUInt32LE(4);
  const signature = signatures.subarray(8, 8 + sigLength);
  const verified = crypto.verify('sha256', signedData, publicKeyDer, signature);

  const certSection = signedData.subarray(digestSection + 4);
  const certLength = certSection.readUInt32LE(0);
  const certificate = certSection.subarray(4, 4 + certLength);

  return {
    ok: verified && sigAlgorithm === SIG_RSA_PKCS1_V1_5_WITH_SHA256,
    reason: verified ? 'ok' : 'signature verification failed',
    blockSize,
    certificateSha256: crypto.createHash('sha256').update(certificate).digest('hex'),
  };
}

module.exports = {
  contentDigest,
  buildSigningBlock,
  verifyApk,
  V2_BLOCK_ID,
  SIG_RSA_PKCS1_V1_5_WITH_SHA256,
};
