/**
 * Chunked, resumable uploads (v2.4.0).
 *
 * Big files are sent as 8 MB chunks. Each chunk is stored under
 * server/.upload-tmp/<uploadId>/<index> plus a meta.json, so an upload
 * that is paused, cancelled, or cut off by the browser (for example when
 * the app is minimised on a phone) can resume from the last confirmed
 * chunk instead of starting from zero. The upload id is a hex hash the
 * client derives from the file identity (name + size + lastModified +
 * target folder), so re-selecting the same file resumes the same upload.
 */
const fs = require('fs');
const path = require('path');

const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB
const TMP_DIR = path.join(__dirname, '..', '.upload-tmp');
const MAX_UPLOAD_AGE_MS = 24 * 60 * 60 * 1000; // stale uploads older than a day

function isValidUploadId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(id);
}

function uploadDir(uploadId) {
    if (!isValidUploadId(uploadId)) throw new Error('Invalid upload id');
    return path.join(TMP_DIR, uploadId);
}

function metaPath(uploadId) {
    return path.join(uploadDir(uploadId), 'meta.json');
}

function chunkPath(uploadId, index) {
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid chunk index');
    return path.join(uploadDir(uploadId), String(index));
}

function readMeta(uploadId) {
    try {
        return JSON.parse(fs.readFileSync(metaPath(uploadId), 'utf8'));
    } catch (e) {
        return null;
    }
}

function writeMeta(uploadId, meta) {
    fs.mkdirSync(uploadDir(uploadId), { recursive: true });
    fs.writeFileSync(metaPath(uploadId), JSON.stringify(meta), 'utf8');
}

/** Sorted list of chunk indexes already stored for this upload. */
function listReceivedChunks(uploadId) {
    try {
        return fs.readdirSync(uploadDir(uploadId))
            .map((n) => Number(n))
            .filter((n) => Number.isInteger(n) && n >= 0)
            .sort((a, b) => a - b);
    } catch (e) {
        return [];
    }
}

function discardUpload(uploadId) {
    try {
        fs.rmSync(uploadDir(uploadId), { recursive: true, force: true });
    } catch (e) { /* already gone */ }
}

/** Delete temp uploads whose meta is older than maxAgeMs. Returns how many were removed. */
function sweepStaleUploads(maxAgeMs = MAX_UPLOAD_AGE_MS) {
    let removed = 0;
    try {
        for (const name of fs.readdirSync(TMP_DIR)) {
            const dir = path.join(TMP_DIR, name);
            try {
                const metaFile = path.join(dir, 'meta.json');
                const mtime = fs.existsSync(metaFile)
                    ? fs.statSync(metaFile).mtimeMs
                    : fs.statSync(dir).mtimeMs;
                if (Date.now() - mtime > maxAgeMs) {
                    fs.rmSync(dir, { recursive: true, force: true });
                    removed++;
                }
            } catch (e) { /* skip unreadable entries */ }
        }
    } catch (e) { /* temp dir does not exist yet */ }
    return removed;
}

/**
 * Join all chunks in order into destFullPath. Throws when a chunk is
 * missing or the assembled size does not match the meta. The temp dir is
 * removed on success; on failure the chunks are kept so the upload can
 * be retried.
 */
async function assembleChunks(uploadId, destFullPath) {
    const meta = readMeta(uploadId);
    if (!meta) throw new Error('Unknown upload');
    const received = listReceivedChunks(uploadId);
    if (received.length !== meta.totalChunks) {
        throw new Error(`Missing chunks: have ${received.length} of ${meta.totalChunks}`);
    }
    for (let i = 0; i < meta.totalChunks; i++) {
        if (!received.includes(i)) throw new Error(`Missing chunk ${i}`);
    }
    const out = fs.createWriteStream(destFullPath);
    try {
        for (let i = 0; i < meta.totalChunks; i++) {
            await new Promise((resolve, reject) => {
                const rs = fs.createReadStream(chunkPath(uploadId, i));
                rs.on('error', reject);
                rs.on('end', resolve);
                rs.pipe(out, { end: false });
            });
        }
    } catch (e) {
        out.destroy();
        try { fs.unlinkSync(destFullPath); } catch (_) { /* ignore */ }
        throw e;
    }
    await new Promise((resolve, reject) => {
        out.end((err) => (err ? reject(err) : resolve()));
    });
    const size = fs.statSync(destFullPath).size;
    if (size !== meta.totalSize) {
        try { fs.unlinkSync(destFullPath); } catch (_) { /* ignore */ }
        throw new Error(`Assembled size mismatch: got ${size}, expected ${meta.totalSize}`);
    }
    discardUpload(uploadId);
    return { fileName: meta.fileName, size: meta.totalSize };
}

module.exports = {
    CHUNK_SIZE,
    TMP_DIR,
    isValidUploadId,
    uploadDir,
    chunkPath,
    readMeta,
    writeMeta,
    listReceivedChunks,
    discardUpload,
    sweepStaleUploads,
    assembleChunks,
};
