'use strict';

const crypto = require('crypto');

/**
 * APK Signature Scheme v2 (block id 0x7109871a).
 *
 * Implemented with node:crypto only, so the service signs a real, installable
 * APK without the Android SDK or apksigner being present on the server.
 *
 * Signer structure (every nested field is length-prefixed):
 *   signer
 *     signed data: digests[] (alg + digest), certificates[], attributes
 *     signatures[]: alg + signature over signed data
 *     public key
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

function sectionChunkDigests(data, algorithm) {
  const digests = [];
  for (let at = 0; at < data.length; at += CHUNK_SIZE) {
    const chunk = data.subarray(at, Math.min(at + CHUNK_SIZE, data.length));
    const hash = crypto.createHash(algorithm);
    hash.update(Buffer.from([0xa5]));
    hash.update(u32(chunk.length));
    hash.update(chunk);
    digests.push(hash.digest());
  }
  return digests;
}

/**
 * Content digest over the three signed sections of the APK. The EOCD must be
 * passed with its central-directory offset pointing at the signing block, which
 * is exactly what a verifier reconstructs.
 *
 * All chunks of all three sections are concatenated into one chunk list and the
 * top-level digest is SHA-256(0x5a || uint32(chunkCount) || chunkDigests).
 */
function contentDigest(entriesBuffer, centralBuffer, eocdForDigest, algorithm = 'sha256') {
  const chunkDigests = [].concat(
    sectionChunkDigests(entriesBuffer, algorithm),
    sectionChunkDigests(centralBuffer, algorithm),
    sectionChunkDigests(eocdForDigest, algorithm),
  );
  const digest = crypto.createHash(algorithm);
  digest.update(Buffer.from([0x5a]));
  digest.update(u32(chunkDigests.length));
  for (const chunkDigest of chunkDigests) digest.update(chunkDigest);
  return digest.digest();
}

function buildSigningBlock(digest, privateKeyPem, certificateDer) {
  const digestRecord = lp(Buffer.concat([u32(SIG_RSA_PKCS1_V1_5_WITH_SHA256), lp(digest)]));
  const digests = lp(digestRecord);
  const certificates = lp(lp(certificateDer));

  // signed data = digests + certificates + (empty) additional attributes
  const signedData = Buffer.concat([digests, certificates, lp(Buffer.alloc(0))]);
  const signature = crypto.sign('sha256', signedData, privateKeyPem);

  // signatures sequence: each record is alg + length-prefixed signature
  const signatureRecord = Buffer.concat([
    u32(SIG_RSA_PKCS1_V1_5_WITH_SHA256),
    lp(signature),
  ]);
  const signatures = lp(signatureRecord);
  const publicKey = crypto
    .createPublicKey(privateKeyPem)
    .export({ type: 'spki', format: 'der' });

  const signer = Buffer.concat([lp(signedData), lp(signatures), lp(publicKey)]);
  // value = length-prefixed sequence of length-prefixed signers
  const v2Value = lp(lp(signer));

  const pair = Buffer.concat([u64(4 + v2Value.length), u32(V2_BLOCK_ID), v2Value]);
  // The size field is repeated right before the magic so verifiers can locate
  // the block by scanning backwards from the central directory.
  const blockSize = pair.length + 8 + APK_SIG_BLOCK_MAGIC.length;
  return Buffer.concat([u64(blockSize), pair, u64(blockSize), APK_SIG_BLOCK_MAGIC]);
}

function findEocd(buffer) {
  const lowest = Math.max(0, buffer.length - 66000);
  for (let at = buffer.length - 22; at >= lowest; at -= 1) {
    if (buffer.readUInt32LE(at) === 0x06054b50) return at;
  }
  throw new Error('EOCD not found');
}

/** Reads a length-prefixed slice and advances the cursor. */
function makeReader(buf) {
  let at = 0;
  return {
    lp() {
      const length = buf.readUInt32LE(at);
      const slice = buf.subarray(at + 4, at + 4 + length);
      at += 4 + length;
      return slice;
    },
    u32() {
      const value = buf.readUInt32LE(at);
      at += 4;
      return value;
    },
    get offset() {
      return at;
    },
  };
}

/**
 * Independent structural verification used by the test suite: re-derives the
 * content digest and checks the RSA signature against the embedded key.
 */
function verifyApk(buffer) {
  const eocd = findEocd(buffer);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  const centralSize = buffer.readUInt32LE(eocd + 12);

  if (buffer.subarray(centralOffset - 16, centralOffset).toString('latin1') !== 'APK Sig Block 42') {
    return { ok: false, reason: 'missing APK signing block magic' };
  }
  const blockSize = Number(buffer.readBigUInt64LE(centralOffset - 24));
  const blockStart = centralOffset - blockSize - 8;

  const block = buffer.subarray(blockStart, centralOffset);
  const pairLength = Number(block.readBigUInt64LE(8)); // id + value
  const id = block.readUInt32LE(16);
  if (id !== V2_BLOCK_ID) return { ok: false, reason: `unexpected block id ${id.toString(16)}` };

  const value = block.subarray(20, 20 + pairLength - 4);
  // value = sequence of signers; each signer is itself length-prefixed
  const signers = makeReader(value).lp();
  const signer = makeReader(signers).lp();

  const signerReader = makeReader(signer);
  const signedData = signerReader.lp();
  const signatures = signerReader.lp();
  const publicKeyDer = signerReader.lp();

  const eocdForDigest = Buffer.from(buffer.subarray(eocd, eocd + 22));
  eocdForDigest.writeUInt32LE(blockStart, 16);
  const expected = contentDigest(
    buffer.subarray(0, blockStart),
    buffer.subarray(centralOffset, centralOffset + centralSize),
    eocdForDigest,
  );

  const signedReader = makeReader(signedData);
  const digests = makeReader(signedReader.lp());
  const certificateSequence = makeReader(signedReader.lp());
  const certificates = certificateSequence.lp();

  const digestReader = makeReader(digests.lp());
  const digestAlgorithm = digestReader.u32();
  const digestValue = digestReader.lp();

  if (digestAlgorithm !== SIG_RSA_PKCS1_V1_5_WITH_SHA256) {
    return { ok: false, reason: `unexpected digest algorithm ${digestAlgorithm}` };
  }
  if (!digestValue.equals(expected)) {
    return { ok: false, reason: 'content digest mismatch' };
  }

  const signatureReader = makeReader(makeReader(signatures).lp());
  const signatureAlgorithm = signatureReader.u32();
  const signature = signatureReader.lp();

  let verified = false;
  try {
    const publicKey = crypto.createPublicKey({
      key: publicKeyDer,
      format: 'der',
      type: 'spki',
    });
    verified = crypto.verify('sha256', signedData, publicKey, signature);
  } catch (error) {
    return { ok: false, reason: `signature check failed: ${error.message}` };
  }

  return {
    ok: verified && signatureAlgorithm === SIG_RSA_PKCS1_V1_5_WITH_SHA256,
    reason: verified ? 'ok' : 'signature verification failed',
    certificateSha256: crypto.createHash('sha256').update(certificates).digest('hex'),
  };
}

module.exports = {
  contentDigest,
  buildSigningBlock,
  verifyApk,
  V2_BLOCK_ID,
  SIG_RSA_PKCS1_V1_5_WITH_SHA256,
};
