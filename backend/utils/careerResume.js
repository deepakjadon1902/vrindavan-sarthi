const { extname } = require('node:path');

const resumeSizeLimit = 10 * 1024 * 1024;
const wordCompoundSignature = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const wordDocumentStream = Buffer.from('WordDocument\0', 'utf16le');
const docxParts = ['[Content_Types].xml', '_rels/.rels', 'word/document.xml'];

const isWordPackage = (bytes) => {
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50) return false;

  // The ZIP directory identifies the Word package without extracting any content.
  const endSignature = Buffer.from('504b0506', 'hex');
  let end = bytes.lastIndexOf(endSignature, bytes.length - 22);
  const oldestEnd = Math.max(0, bytes.length - 22 - 0xffff);
  while (end >= oldestEnd && end + 22 + bytes.readUInt16LE(end + 20) !== bytes.length) {
    if (end === 0) return false;
    end = bytes.lastIndexOf(endSignature, end - 1);
  }
  if (end < oldestEnd || bytes.readUInt32LE(end + 4) !== 0) return false;

  const entryCount = bytes.readUInt16LE(end + 10);
  if (entryCount !== bytes.readUInt16LE(end + 8)) return false;
  let offset = bytes.readUInt32LE(end + 16);
  if (offset + bytes.readUInt32LE(end + 12) !== end) return false;
  const found = new Set();

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > end || bytes.readUInt32LE(offset) !== 0x02014b50) return false;
    const nameStart = offset + 46;
    const nameEnd = nameStart + bytes.readUInt16LE(offset + 28);
    const entryEnd = nameEnd + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
    const localHeader = bytes.readUInt32LE(offset + 42);
    if (entryEnd > end || localHeader + 30 > offset || bytes.readUInt32LE(localHeader) !== 0x04034b50) return false;
    const name = bytes.toString('utf8', nameStart, nameEnd);
    if (name.toLowerCase() === 'word/vbaproject.bin') return false;
    if (docxParts.includes(name)) found.add(name);
    offset = entryEnd;
  }
  return offset === end && found.size === docxParts.length;
};

const resumeFilename = (file) => {
  if (!file?.buffer?.length || file.buffer.length >= resumeSizeLimit) return null;
  const bytes = file.buffer;
  const extension = extname(file.originalname).toLowerCase();
  const validFormat = {
    '.pdf': () => bytes.subarray(0, 5).toString() === '%PDF-' && bytes.subarray(-1024).includes('%%EOF'),
    '.doc': () => bytes.length >= 512 && bytes.subarray(0, 8).equals(wordCompoundSignature) &&
      bytes.readUInt16LE(28) === 0xfffe && bytes.includes(wordDocumentStream, 512),
    '.docx': () => isWordPackage(bytes),
  }[extension];
  if (!validFormat?.()) return null;

  const base = file.originalname.slice(0, -extension.length).replace(/[^a-z0-9._ -]/gi, '_').slice(0, 120 - extension.length).trim();
  return `${base || 'resume'}${extension}`;
};

module.exports = { resumeSizeLimit, resumeFilename };
