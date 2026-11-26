const assert = require('node:assert/strict');
const test = require('node:test');
const { resumeSizeLimit, resumeFilename } = require('../utils/careerResume');

const pdf = Buffer.from('%PDF-1.7\n%%EOF\n');

const wordDocument = () => {
  const bytes = Buffer.alloc(1024);
  bytes.set(Buffer.from('d0cf11e0a1b11ae1', 'hex'));
  bytes.writeUInt16LE(0xfffe, 28);
  bytes.write('WordDocument\0', 512, 'utf16le');
  return bytes;
};

const wordPackage = (names) => {
  const local = [];
  const central = [];
  let offset = 0;
  for (const name of names) {
    const entry = Buffer.from(name);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50);
    localHeader.writeUInt16LE(entry.length, 26);
    local.push(localHeader, entry);

    const directoryHeader = Buffer.alloc(46);
    directoryHeader.writeUInt32LE(0x02014b50);
    directoryHeader.writeUInt16LE(entry.length, 28);
    directoryHeader.writeUInt32LE(offset, 42);
    central.push(directoryHeader, entry);
    offset += localHeader.length + entry.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
};

test('career resumes accept PDF, Word binary, and Word packages and preserve their extensions', () => {
  assert.equal(resumeFilename({ originalname: 'Candidate.PDF', buffer: pdf }), 'Candidate.pdf');
  assert.equal(resumeFilename({ originalname: 'Candidate.DOC', buffer: wordDocument() }), 'Candidate.doc');
  const docx = wordPackage(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
  assert.equal(resumeFilename({ originalname: 'Candidate.DOCX', buffer: docx }), 'Candidate.docx');
});

test('career resumes reject other formats and mismatched filename extensions', () => {
  assert.equal(resumeFilename({ originalname: 'Candidate.doc', buffer: pdf }), null);
  assert.equal(resumeFilename({ originalname: 'Candidate.txt', buffer: pdf }), null);
  assert.equal(resumeFilename({ originalname: 'Spreadsheet.docx', buffer: wordPackage(['[Content_Types].xml', 'xl/workbook.xml']) }), null);
  const macroPackage = wordPackage(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/vbaProject.bin']);
  assert.equal(resumeFilename({ originalname: 'Candidate.docx', buffer: macroPackage }), null);
});

test('career resumes enforce the exclusive 10 MB limit', () => {
  const nearLimit = Buffer.alloc(resumeSizeLimit - 1, 0x20);
  pdf.copy(nearLimit);
  nearLimit.write('%%EOF', nearLimit.length - 5);
  assert.equal(resumeFilename({ originalname: 'Candidate.pdf', buffer: nearLimit }), 'Candidate.pdf');
  assert.equal(resumeFilename({ originalname: 'Candidate.pdf', buffer: Buffer.concat([nearLimit, Buffer.from('\n')]) }), null);
});
