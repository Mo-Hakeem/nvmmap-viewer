// NVM data-flash dump parser — port of tools/nvm_inspect/nvm_inspect.py
// Format: src/services/storage/storage_nvm.c (water-meter-firmware)

export const ENTRY_HEADER = 12;
export const COMMIT_BLOCK = 256;
export const NVM_LEN_MASK = 0x7FFF;
export const NVM_LEN_ALIGNED = 0x8000;
export const COMMIT_MAGIC = 0x4E564331; // 'NVC1'

export const RECORD_TYPES: Record<number, string> = {
  1: 'TOTALS', 2: 'CONFIGURATION', 3: 'PROFILE', 4: 'PREPAYMENT',
  5: 'EVENT_LOG', 6: 'BILLING_FREEZE', 7: 'TARIFF', 8: 'CLOCK',
  9: 'METER_PROVISIONED', 10: 'NFC_STATE', 11: 'DLMS_SECURITY',
  12: 'ALARM_STATE',
};

// (name, regionSize, count, baseOffset) — internal data flash
export const INTERNAL_BANKS: [string, number, number, number][] = [
  ['bank0_totals', 0x800, 2, 0x0000],
  ['bank1_billing', 0x400, 2, 0x1000],
  ['bank2_config', 0x300, 2, 0x1800],
];
export const LOG_BANK: [string, number, number, number] =
  ['bank3_logs_qspi', 0x8000, 2, 0x0000];
export const BOOT_FLAG_BLOCKS: [number, string][] = [
  [0x1E00, 'boot_flags_a'], [0x1F00, 'boot_flags_b'],
];

// CRC-32 (reflected, poly 0xEDB88320, init/xorout 0xFFFFFFFF) == zlib crc32
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array, start = 0, end = data.length): number {
  let crc = 0xFFFFFFFF;
  for (let i = start; i < end; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

export interface NvmEntry {
  offset: number; seq: number; type: number; index: number;
  len: number; aligned: boolean; crcOk: boolean; diskSize: number;
  payloadHex: string;
}
export interface NvmCommit {
  offset: number; sequence: number; headerCrcOk: boolean;
}
export interface NvmRegion {
  bank: string; region: number; base: number;
  entries: NvmEntry[]; count: number;
  firstSeq: number | null; lastSeq: number | null;
  tornTail: { offset: number; reason: string } | null;
  commit: NvmCommit | null;
}
export interface LiveRecord {
  type: string; typeId: number; index: number; seq: number; len: number;
}
export interface NvmReport {
  size: number; markerNvl2: number; warnings: string[];
  regions: NvmRegion[]; bootFlags?: { offset: number; label: string; raw: string }[];
  liveRecords: LiveRecord[];
}

function u32le(d: Uint8Array, o: number): number {
  return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
}
function u16le(d: Uint8Array, o: number): number {
  return d[o] | (d[o + 1] << 8);
}

function parseCommit(dump: Uint8Array, base: number, regionSize: number): NvmCommit | null {
  const off = base + regionSize - COMMIT_BLOCK;
  if (off + 12 > dump.length) return null;
  const magic = u32le(dump, off);
  if (magic !== COMMIT_MAGIC) return null;
  const seq = u32le(dump, off + 4);
  const hcrc = u32le(dump, off + 8);
  return { offset: off, sequence: seq, headerCrcOk: crc32(dump, off, off + 8) === hcrc };
}

function scanRegion(dump: Uint8Array, base: number, regionSize: number,
                    bank: string, region: number): NvmRegion {
  const areaEnd = base + regionSize - COMMIT_BLOCK;
  const entries: NvmEntry[] = [];
  let torn: NvmRegion['tornTail'] = null;
  let pos = base;
  const limit = Math.min(areaEnd, dump.length);
  while (pos + ENTRY_HEADER <= limit) {
    const hdr = dump.subarray(pos, pos + ENTRY_HEADER);
    const allFF = hdr.every((b) => b === 0xFF);
    const all00 = hdr.every((b) => b === 0x00);
    if (allFF || all00) break;
    const seq = u32le(dump, pos);
    const plenRaw = u16le(dump, pos + 4);
    const rtype = dump[pos + 6];
    const ridx = dump[pos + 7];
    const pcrc = u32le(dump, pos + 8);
    const plen = plenRaw & NVM_LEN_MASK;
    const aligned = (plenRaw & NVM_LEN_ALIGNED) !== 0;
    const pad = aligned ? (plen + 3) & ~3 : plen;
    const disk = ENTRY_HEADER + pad;
    const payloadOff = pos + ENTRY_HEADER;
    if (payloadOff + plen > dump.length || pos + disk > areaEnd + ENTRY_HEADER) {
      torn = { offset: pos, reason: 'header overruns region/dump' };
      break;
    }
    const payload = dump.subarray(payloadOff, payloadOff + plen);
    const crcOk = crc32(payload) === pcrc;
    let hex = '';
    for (let i = 0; i < Math.min(plen, 32); i++) {
      hex += payload[i].toString(16).padStart(2, '0');
    }
    if (plen > 32) hex += '...';
    entries.push({ offset: pos, seq, type: rtype, index: ridx, len: plen,
                   aligned, crcOk, diskSize: disk, payloadHex: hex });
    if (!crcOk) {
      torn = { offset: pos, reason: 'payload CRC mismatch' };
      break;
    }
    pos += disk;
  }
  return {
    bank, region, base, entries, count: entries.length,
    firstSeq: entries.length ? entries[0].seq : null,
    lastSeq: entries.length ? entries[entries.length - 1].seq : null,
    tornTail: torn, commit: parseCommit(dump, base, regionSize),
  };
}

export function analyzeNvm(dump: Uint8Array,
                           banks: [string, number, number, number][] = INTERNAL_BANKS,
                           includeBootFlags = true): NvmReport {
  const report: NvmReport = { size: dump.length, markerNvl2: -1, warnings: [], regions: [], liveRecords: [] };
  const marker = dump.indexOf(0x4E); // 'N' of NVL2 — find byte pattern
  // find b"NVL2"
  outer: for (let i = 0; i + 4 <= dump.length; i++) {
    if (dump[i] === 0x4E && dump[i + 1] === 0x56 &&
        dump[i + 2] === 0x4C && dump[i + 3] === 0x32) {
      report.markerNvl2 = i;
      break outer;
    }
  }
  void marker;
  for (const [name, rsize, count, base0] of banks) {
    for (let i = 0; i < count; i++) {
      const base = base0 + i * rsize;
      if (base + rsize > dump.length) {
        report.warnings.push(`${name} region${i}: dump too short`);
        continue;
      }
      report.regions.push(scanRegion(dump, base, rsize, name, i));
    }
  }
  if (includeBootFlags) {
    const flags: NvmReport['bootFlags'] = [];
    for (const [off, label] of BOOT_FLAG_BLOCKS) {
      if (off + 16 <= dump.length) {
        let raw = '';
        for (let i = 0; i < 16; i++) raw += dump[off + i].toString(16).padStart(2, '0');
        flags.push({ offset: off, label, raw });
      }
    }
    if (flags.length) report.bootFlags = flags;
  }
  const latest = new Map<string, NvmEntry & { region?: number }>();
  for (const r of report.regions) {
    for (const e of r.entries) {
      if (!e.crcOk) continue;
      const key = e.type + ':' + e.index;
      const prev = latest.get(key);
      if (!prev || e.seq > prev.seq) latest.set(key, { ...e, region: r.region });
    }
  }
  report.liveRecords = [...latest.values()]
    .sort((a, b) => a.type - b.type || a.index - b.index)
    .map((e) => ({
      type: RECORD_TYPES[e.type] ?? `type_${e.type}`,
      typeId: e.type, index: e.index, seq: e.seq, len: e.len,
    }));
  return report;
}
