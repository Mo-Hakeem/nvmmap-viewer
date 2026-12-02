import * as vscode from 'vscode';
import { NvmReport } from './parser';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function nvmHtml(report: NvmReport): string {
  const cards: string[] = [];
  const totalEntries = report.regions.reduce((a, r) => a + r.count, 0);
  const badCrc = report.regions.reduce(
    (a, r) => a + r.entries.filter((e) => !e.crcOk).length, 0);
  const torn = report.regions.filter((r) => r.tornTail).length;
  cards.push(`<div class="card"><div class="num">${totalEntries}</div><div class="lbl">entries</div></div>`);
  cards.push(`<div class="card"><div class="num">${report.regions.length}</div><div class="lbl">regions</div></div>`);
  cards.push(`<div class="card"><div class="num ${badCrc ? 'warn' : ''}">${badCrc}</div><div class="lbl">CRC failures</div></div>`);
  cards.push(`<div class="card"><div class="num ${torn ? 'warn' : ''}">${torn}</div><div class="lbl">torn tails</div></div>`);
  cards.push(`<div class="card"><div class="num">${report.liveRecords.length}</div><div class="lbl">live records</div></div>`);

  const regionRows = report.regions.map((r) => {
    const c = r.commit;
    const commitTxt = c
      ? `seq=${c.sequence} ${c.headerCrcOk ? '✓' : '✗ CRC'}`
      : 'none';
    const tornTxt = r.tornTail
      ? `<span class="warn">torn @0x${r.tornTail.offset.toString(16)}: ${esc(r.tornTail.reason)}</span>`
      : '';
    return `<tr><td>${esc(r.bank)}#${r.region}</td>
      <td class="mono">0x${r.base.toString(16).padStart(8, '0')}</td>
      <td>${r.count}</td>
      <td class="mono">${r.firstSeq ?? '—'} → ${r.lastSeq ?? '—'}</td>
      <td class="mono">${commitTxt}</td><td>${tornTxt}</td></tr>`;
  }).join('');

  const entryRows = report.regions.map((r) => r.entries.map((e) =>
    `<tr><td>${esc(r.bank)}#${r.region}</td>
     <td class="mono">0x${e.offset.toString(16).padStart(8, '0')}</td>
     <td class="mono">${e.seq}</td>
     <td>${e.type} (${e.type === 0 ? '?' : ''})</td>
     <td class="mono">${e.index}</td>
     <td class="mono">${e.len}${e.aligned ? 'a' : ''}</td>
     <td class="${e.crcOk ? 'ok' : 'warn'}">${e.crcOk ? 'OK' : 'BAD'}</td>
     <td class="mono">${esc(e.payloadHex)}</td></tr>`
  ).join('')).join('');

  const liveRows = report.liveRecords.map((l) =>
    `<tr><td>${esc(l.type)}</td><td class="mono">${l.typeId}</td>
     <td class="mono">${l.index}</td><td class="mono">${l.seq}</td>
     <td class="mono">${l.len}</td></tr>`).join('');

  const flagRows = (report.bootFlags ?? []).map((f) =>
    `<tr><td>${esc(f.label)}</td><td class="mono">0x${f.offset.toString(16)}</td>
     <td class="mono">${f.raw}</td></tr>`).join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
 body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);padding:12px;background:var(--vscode-editor-background)}
 h1{font-size:16px} h2{font-size:13px;margin-top:18px;color:var(--vscode-sideBarSectionHeader-foreground)}
 .cards{display:flex;gap:10px;flex-wrap:wrap;margin:10px 0}
 .card{background:var(--vscode-sideBar-background);border:1px solid var(--vscode-panel-border);border-radius:6px;padding:10px 16px;min-width:90px;text-align:center}
 .num{font-size:22px;font-weight:600} .num.warn{color:var(--vscode-errorForeground)}
 .lbl{font-size:11px;opacity:.7}
 table{border-collapse:collapse;width:100%;font-size:12px;margin-top:6px}
 th,td{border:1px solid var(--vscode-panel-border);padding:3px 8px;text-align:left}
 th{background:var(--vscode-sideBar-background)}
 .mono{font-family:var(--vscode-editor-font-family,monospace);font-size:11px}
 .ok{color:var(--vscode-testing-iconPassed,#4ec9b0)} .warn{color:var(--vscode-errorForeground)}
 .warn-banner{background:var(--vscode-inputValidation-warningBackground);border:1px solid var(--vscode-inputValidation-warningBorder);padding:6px 10px;border-radius:4px;margin:8px 0;font-size:12px}
</style></head><body>
<h1>NvmMap — NVM Data-Flash Dump <span class="mono" style="font-size:11px;opacity:.6">${report.size} bytes</span></h1>
${report.markerNvl2 >= 0 ? `<div class="warn-banner">NVL2 magic found @ 0x${report.markerNvl2.toString(16)}</div>` : ''}
${report.warnings.map((w) => `<div class="warn-banner">⚠ ${esc(w)}</div>`).join('')}
<div class="cards">${cards.join('')}</div>

<h2>Regions</h2>
<table><tr><th>Bank</th><th>Base</th><th>Entries</th><th>Seq range</th><th>Commit block</th><th>Torn tail</th></tr>${regionRows}</table>

<h2>Entries</h2>
<table><tr><th>Bank</th><th>Offset</th><th>Seq</th><th>Type</th><th>Idx</th><th>Len</th><th>CRC</th><th>Payload head</th></tr>${entryRows || '<tr><td colspan="8">no entries</td></tr>'}</table>

<h2>Live records (latest seq per type:index)</h2>
<table><tr><th>Type</th><th>ID</th><th>Idx</th><th>Seq</th><th>Len</th></tr>${liveRows || '<tr><td colspan="5">none</td></tr>'}</table>

${flagRows ? `<h2>Boot flag blocks</h2>
<table><tr><th>Block</th><th>Offset</th><th>Raw (16B)</th></tr>${flagRows}</table>` : ''}
</body></html>`;
}
