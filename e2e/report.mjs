// Builds docs/audits/2026-12-18-e2e/RESULTS.md from e2e/results/*.json: node e2e/report.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
const out = here + '../docs/audits/2026-12-18-e2e/RESULTS.md';
const mark = { pass: '✅ 통과', warn: '⚠️ 경고', fail: '❌ 실패' };
const rows = readdirSync(here + 'results').filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(readFileSync(here + 'results/' + f, 'utf8')));
const cell = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
let md = `# 스테이지 브라우저 점검 결과\n\n` +
  `\`node e2e/report.mjs\`로 \`e2e/results/*.json\`에서 생성한 표예요. 직접 고치지 마세요.\n\n` +
  `## 흐름별 요약\n\n| 흐름 | 내용 | 결과 | 단계 | 문제 | 마지막 실행 |\n|---|---|---|---|---|---|\n`;
for (const r of rows) {
  const passed = r.steps.filter(s => s.status === 'pass').length;
  md += `| ${r.id} | ${cell(r.title)} | ${mark[r.status]} | ${passed}/${r.steps.length} | ${r.problems.length} | ${r.finished?.slice(0, 16).replace('T', ' ')} UTC |\n`;
}
md += `\n## 단계별 결과\n`;
for (const r of rows) {
  md += `\n### ${r.id} ${cell(r.title)} — ${mark[r.status]}\n\n| 단계 | 내용 | 결과 | 비고 |\n|---|---|---|---|\n`;
  for (const s of r.steps) {
    const note = s.status === 'fail' ? s.error : (s.note ? JSON.stringify(s.note) : '');
    md += `| ${s.id} | ${cell(s.title)} | ${s.status === 'pass' ? '✅' : '❌'} | ${cell(note).slice(0, 300)} |\n`;
  }
  if (r.problems.length) md += `\n문제 기록:\n` + r.problems.map(p => `- \`${cell(p).slice(0, 300)}\``).join('\n') + '\n';
}
writeFileSync(out, md);
console.log(`wrote ${out} (${rows.length} flows)`);
