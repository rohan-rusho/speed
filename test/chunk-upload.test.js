const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const chunkUpload = require('../server/utils/chunkUpload');

const ID = 'abcdef0123456789abcdef0123456789abcd';

function freshId() {
    return ID + Math.floor(Math.random() * 1e6).toString(16);
}

test('isValidUploadId: hex ids pass, traversal and odd values fail', () => {
    assert.equal(chunkUpload.isValidUploadId(ID), true);
    assert.equal(chunkUpload.isValidUploadId('a'), false);
    assert.equal(chunkUpload.isValidUploadId('../etc'), false);
    assert.equal(chunkUpload.isValidUploadId('up/../down'), false);
    assert.equal(chunkUpload.isValidUploadId('has space'), false);
    assert.equal(chunkUpload.isValidUploadId(''), false);
    assert.equal(chunkUpload.isValidUploadId(null), false);
    assert.equal(chunkUpload.isValidUploadId(123), false);
});

test('uploadDir and chunkPath stay inside the temp dir', () => {
    const dir = chunkUpload.uploadDir(ID);
    assert.ok(dir.startsWith(chunkUpload.TMP_DIR + path.sep));
    assert.equal(chunkUpload.chunkPath(ID, 3), path.join(dir, '3'));
    assert.throws(() => chunkUpload.uploadDir('../x'), /Invalid upload id/);
    assert.throws(() => chunkUpload.chunkPath(ID, -1), /Invalid chunk index/);
    assert.throws(() => chunkUpload.chunkPath(ID, 1.5), /Invalid chunk index/);
});

test('assemble joins chunks in order and removes the temp dir', async () => {
    const id = freshId();
    const dir = path.join(os.tmpdir(), 'speed-chunk-test-' + id);
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, 'big.bin');
    chunkUpload.writeMeta(id, { fileName: 'big.bin', totalChunks: 3, totalSize: 11, targetRel: '/' });
    fs.writeFileSync(chunkUpload.chunkPath(id, 0), 'aaaa');
    fs.writeFileSync(chunkUpload.chunkPath(id, 1), 'bbbb');
    fs.writeFileSync(chunkUpload.chunkPath(id, 2), 'ccc');
    assert.deepEqual(chunkUpload.listReceivedChunks(id), [0, 1, 2]);
    const out = await chunkUpload.assembleChunks(id, dest);
    assert.equal(out.fileName, 'big.bin');
    assert.equal(out.size, 11);
    assert.equal(fs.readFileSync(dest, 'utf8'), 'aaaabbbbccc');
    assert.equal(fs.existsSync(chunkUpload.uploadDir(id)), false);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('assemble refuses a missing chunk and keeps the rest for retry', async () => {
    const id = freshId();
    const dir = path.join(os.tmpdir(), 'speed-chunk-test-' + id);
    fs.mkdirSync(dir, { recursive: true });
    chunkUpload.writeMeta(id, { fileName: 'big.bin', totalChunks: 3, totalSize: 11, targetRel: '/' });
    fs.writeFileSync(chunkUpload.chunkPath(id, 0), 'aaaa');
    fs.writeFileSync(chunkUpload.chunkPath(id, 2), 'ccc');
    await assert.rejects(() => chunkUpload.assembleChunks(id, path.join(dir, 'big.bin')), /Missing chunks/);
    assert.equal(fs.existsSync(chunkUpload.uploadDir(id)), true);
    chunkUpload.discardUpload(id);
    assert.equal(fs.existsSync(chunkUpload.uploadDir(id)), false);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('assemble refuses a size mismatch and removes the bad file', async () => {
    const id = freshId();
    const dir = path.join(os.tmpdir(), 'speed-chunk-test-' + id);
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, 'big.bin');
    chunkUpload.writeMeta(id, { fileName: 'big.bin', totalChunks: 1, totalSize: 99, targetRel: '/' });
    fs.writeFileSync(chunkUpload.chunkPath(id, 0), 'aaaa');
    await assert.rejects(() => chunkUpload.assembleChunks(id, dest), /size mismatch/);
    assert.equal(fs.existsSync(dest), false);
    chunkUpload.discardUpload(id);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('sweepStaleUploads removes only uploads older than the limit', () => {
    const oldId = freshId();
    const newId = freshId();
    chunkUpload.writeMeta(oldId, { fileName: 'old.bin', totalChunks: 1, totalSize: 1, targetRel: '/' });
    chunkUpload.writeMeta(newId, { fileName: 'new.bin', totalChunks: 1, totalSize: 1, targetRel: '/' });
    const oldTime = new Date(Date.now() - 25 * 60 * 60 * 1000);
    fs.utimesSync(path.join(chunkUpload.uploadDir(oldId), 'meta.json'), oldTime, oldTime);
    const removed = chunkUpload.sweepStaleUploads(24 * 60 * 60 * 1000);
    assert.equal(removed, 1);
    assert.equal(fs.existsSync(chunkUpload.uploadDir(oldId)), false);
    assert.equal(fs.existsSync(chunkUpload.uploadDir(newId)), true);
    chunkUpload.discardUpload(newId);
});
