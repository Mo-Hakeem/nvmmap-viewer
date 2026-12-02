# NvmMap — NVM Data-Flash Dump Analyzer

VS Code viewer for water-meter NVM data-flash dumps (`wm_storage_record_t`
append-log banks). Port of `tools/nvm_inspect/nvm_inspect.py`.

## Features

- Append-log entry scan per bank/region: seq, type, index, length, CRC-32
- Commit-block (`NVC1`) validation per region
- Torn-write / CRC-failure detection with offsets
- Live-record reconstruction (latest sequence per type:index)
- Boot flag block dump (0x1E00 / 0x1F00)
- NVL2 magic marker detection

## Layout (water-meter-firmware)

| Bank | Size | Regions | Base |
|---|---|---|---|
| bank0_totals | 0x800 | 2 | 0x0000 |
| bank1_billing | 0x400 | 2 | 0x1000 |
| bank2_config | 0x300 | 2 | 0x1800 |
| bank3_logs_qspi | 0x8000 | 2 | 0x0000 (external QSPI) |

Entry header (12 B): `[seq u32][len u16 | flags][type u8][idx u8][crc u32]`
(`NVM_LEN_MASK=0x7FFF`, `NVM_LEN_ALIGNED=0x8000`).

## Usage

Open a `.bin` dump → right-click → **Open With... → NvmMap Analyzer**, or run
`NvmMap: Open NvmMap Analyzer` and pick the file.

## Test

```
npm install
npm test
```
