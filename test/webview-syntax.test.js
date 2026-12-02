const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');

function extractScripts(file) {
  const src = fs.readFileSync(path.join(SRC, file), 'utf8');
  const scripts = [];
  const re = /<script[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(src))) scripts.push(m[1]);
  return scripts;
}

test('webview scripts parse without SyntaxError', () => {
  for (const file of fs.readdirSync(SRC).filter((f) => f.endsWith('.ts'))) {
    for (const js of extractScripts(file)) {
      // neutralize TS template ${} so vm.Script can check emitted JS
      const safe = js.replace(/\$\{/g, '/*${*/');
      assert.doesNotThrow(() => new vm.Script(safe), `${file} script syntax`);
    }
  }
});

test('NVM parser: crc32 known vector', async () => {
  const { crc32 } = await import('../out/parser.js');
  // crc32("123456789") == 0xCBF43926 (standard check value)
  assert.strictEqual(crc32(Buffer.from('123456789')), 0xCBF43926);
});

test('NVM parser: analyze synthetic dump', async () => {
  const { analyzeNvm, ENTRY_HEADER, NVM_LEN_MASK, crc32 } = await import('../out/parser.js');
  const dump = Buffer.alloc(0x2000, 0xFF);
  // write one valid entry at bank0 region0 base 0x0
  const payload = Buffer.from([1, 2, 3, 4]);
  dump.writeUInt32LE(7, 0);            // seq
  dump.writeUInt16LE(payload.length & NVM_LEN_MASK, 4);
  dump.writeUInt8(1, 6);               // type TOTALS
  dump.writeUInt8(0, 7);               // index
  dump.writeUInt32LE(crc32(payload), 8);
  payload.copy(dump, ENTRY_HEADER);
  const rep = analyzeNvm(new Uint8Array(dump));
  const r0 = rep.regions.find((r) => r.bank === 'bank0_totals' && r.region === 0);
  assert.strictEqual(r0.entries.length, 1);
  assert.strictEqual(r0.entries[0].crcOk, true);
  assert.strictEqual(rep.liveRecords[0].typeId, 1);
});
