window.goJak = (() => {
'use strict';

const $ = id => document.getElementById('gojak-' + id);
const statuses = {normal: 'ปกติ', broken: 'ชำรุด–งดใช้', untested: 'ยังไม่ได้ทดสอบ'};
const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Bangkok'}).format(new Date());
let topics = [];
let reportRequest = 0;
let reportRows = [];

$('date').value = $('reportDay').value = today;
$('reportMonth').value = today.slice(0, 7);

async function request(path, options) {
  const response = await fetch(path, {cache: 'no-store', ...options});
  if (response.status === 401) location.replace('/');
  if (!response.ok) throw new Error((await response.text()).trim());
  return response.json();
}

function selectUnits() {
  return [...$('sets').querySelectorAll('input:checked')];
}

function updateHydraulic(set) {
  const leak = $('result' + set + '-6');
  leak.disabled = $('hydraulic' + set).value === 'no';
  if (leak.disabled) leak.querySelector('[value="untested"]').checked = true;
}

function updateSelectedUnits() {
  for (const box of $('sets').querySelectorAll('input')) {
    const panel = $('unit' + box.value);
    if (panel) {
      panel.hidden = !box.checked;
      panel.disabled = !box.checked;
      updateHydraulic(box.value);
    }
  }
}

function renderChecklist() {
  $('checks').innerHTML = [...$('sets').querySelectorAll('input')].map(({value: set, dataset}) => `
    <fieldset id="gojak-unit${set}" class="gojak-unit">
      <legend>${esc(dataset.name)} · ${esc(dataset.unit)}</legend>
      <label class="gojak-equipment-type">ระบบยก
        <select id="gojak-hydraulic${set}" required>
          <option value="">เลือกประเภท</option>
          <option value="yes">ไฮดรอลิก</option>
          <option value="no">กลไก / ไม่มีไฮดรอลิก</option>
        </select>
      </label>
      <button class="soft gojak-mark-normal" type="button" id="gojak-normalAll${set}">ทำเครื่องหมายปกติทุกหัวข้อ</button>
      <div class="checklist">${topics.map((topic, i) => `
        <fieldset class="gojak-topic" id="gojak-result${set}-${i}">
          <legend>${esc(topic)}</legend>
          <div class="gojak-choices">${Object.entries(statuses).map(([value, label]) => `
            <label><input type="radio" name="gojak-result-${set}-${i}" value="${value}"${value === 'untested' ? ' checked' : ''}> <span>${esc(label)}</span></label>`).join('')}</div>
        </fieldset>`).join('')}</div>
    </fieldset>`).join('');
  for (const box of $('sets').querySelectorAll('input')) {
    $('hydraulic' + box.value).addEventListener('change', () => updateHydraulic(box.value));
    $('normalAll' + box.value).addEventListener('click', () => {
      topics.forEach((_, i) => {
        const result = $('result' + box.value + '-' + i);
        if (!result.disabled) result.querySelector('[value="normal"]').checked = true;
      });
    });
  }
  updateSelectedUnits();
  $('save').disabled = false;
}

function resultLabel(row, i) {
  return i === 6 && !row.hydraulic ? 'ไม่มีไฮดรอลิก' : statuses[row.results[i]];
}

function renderReport(rows) {
  reportRows = rows;
  const damaged = rows.filter(row => row.results.includes('broken')).length;
  $('summary').textContent = rows.length
    ? `บันทึก ${rows.length} รายการ • พบชำรุด ${damaged} รายการ`
    : 'ไม่มีผลตรวจในช่วงที่เลือก';
  if (!rows.length) return;
  const columns = ['วันที่', 'รหัสอุปกรณ์', 'ผู้ตรวจ', ...topics, 'หมายเหตุ / งานซ่อม', 'จัดการ'];
  $('reportTable').innerHTML = `
    <table><thead><tr>${columns.map(label => `<th scope="col">${esc(label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `
      <tr>
        <td>${esc(row.date)}</td><td><strong>${esc(row.unit)}</strong></td>
        <td>${esc(row.inspector)}</td>
        ${row.results.map((status, i) => {
          const label = resultLabel(row, i);
          return `<td class="${esc(status)}">${esc(label)}</td>`;
        }).join('')}
        <td>${esc([row.note, row.work?.status].filter(Boolean).join('\n') || '–')}</td>
        <td><button class="red" type="button" data-gojak-delete="${esc(row.id)}">ลบ</button></td>
      </tr>`).join('')}</tbody></table>`;
  $('print').disabled = false;
}

async function loadReport() {
  const sequence = ++reportRequest;
  const daily = $('reportMode').value === 'day';
  $('dayField').hidden = !daily;
  $('monthField').hidden = daily;
  const period = daily ? $('reportDay').value : $('reportMonth').value;
  $('reportHeading').textContent = `รายงาน GoJak ${daily ? 'รายวัน' : 'รายเดือน'} ${period}`;
  reportRows = [];
  $('reportTable').replaceChildren();
  $('summary').textContent = '';
  $('print').disabled = true;
  const message = $('reportMessage');
  message.classList.remove('error');
  if (!period) {
    message.textContent = daily ? 'เลือกวันที่รายงาน' : 'เลือกเดือนรายงาน';
    return;
  }
  message.textContent = 'กำลังโหลดรายงาน…';
  try {
    const data = await request('/api/gojak?month=' + encodeURIComponent(period.slice(0, 7)));
    if (sequence !== reportRequest) return;
    if (!topics.length) {
      topics = data.topics;
      $('sets').innerHTML = data.devices.map(device => `
        <label><input type="checkbox" value="${esc(device.number)}" data-unit="${esc(device.code)}" data-name="${esc(device.name)}"> ${esc(device.code)}</label>`).join('');
      renderChecklist();
    }
    message.textContent = data.durable ? '' : 'ใช้พื้นที่ชั่วคราวของเซิร์ฟเวอร์ ผลตรวจอาจหายเมื่อรีสตาร์ต';
    renderReport(daily ? data.records.filter(row => row.date === period) : data.records);
  } catch (error) {
    if (sequence !== reportRequest) return;
    message.classList.add('error');
    message.textContent = error.message;
  }
}

$('checkForm').addEventListener('submit', async event => {
  event.preventDefault();
  if ($('save').disabled) return;
  const message = $('message');
  const selected = selectUnits();
  const inspector = [...$('inspector').querySelectorAll('input:checked')].map(input => input.value).join(' / ');
  if (!inspector || !selected.length) {
    message.classList.add('error');
    message.textContent = 'กรุณาติ๊กเลือกผู้ตรวจและตัวอุปกรณ์';
    return;
  }
  const date = $('date').value;
  const forms = selected.map(({value: set, dataset}) => ({
    date, set: Number(set), unit: dataset.unit, inspector,
    hydraulic: $('hydraulic' + set).value === 'yes', note: $('note').value,
    results: topics.map((_, i) => $('result' + set + '-' + i).querySelector('input:checked').value),
  }));
  const controls = [...event.currentTarget.querySelectorAll('input,select,textarea,button')];
  controls.forEach(control => { control.disabled = true; });
  message.classList.remove('error');
  message.textContent = 'กำลังบันทึก…';
  try {
    const results = await Promise.allSettled(forms.map(form => request('/api/gojak', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(form),
    })));
    const errors = [];
    let saved = 0;
    let damaged = 0;
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        saved++;
        if (result.value.issue) damaged++;
        selected[i].checked = false;
      } else {
        errors.push(`${forms[i].unit} ${result.reason.message}`);
      }
    });
    if (saved) {
      $('reportMode').value = 'day';
      $('reportDay').value = date;
      $('reportMonth').value = date.slice(0, 7);
      await loadReport();
    }
    if (!errors.length) {
      $('note').value = '';
      renderChecklist();
    }
    message.classList.toggle('error', errors.length > 0);
    message.textContent = [
      saved ? `บันทึกแล้ว ${saved} ตัว` : '',
      damaged ? `ส่งเข้างานค้าง ${damaged} ตัว` : '',
      ...errors,
    ].filter(Boolean).join(' · ');
  } finally {
    controls.forEach(control => { control.disabled = false; });
    updateSelectedUnits();
  }
});

function formatDate(value, monthOnly = false) {
  const date = new Date(value + (monthOnly ? '-01' : '') + 'T12:00:00+07:00');
  return new Intl.DateTimeFormat('th-TH', {
    year: 'numeric', month: 'long', ...(monthOnly ? {} : {day: 'numeric'}), timeZone: 'Asia/Bangkok',
  }).format(date);
}

function printDailyRows(rows) {
  const shorthand = {normal: '✓', broken: '×', untested: '–'};
  return `<table class="daily-matrix">
    <colgroup><col style="width:10%"><col style="width:19%"><col span="8" style="width:6.5%"><col style="width:19%"></colgroup>
    <thead><tr><th>รหัสอุปกรณ์</th><th>ผู้ตรวจ</th>${topics.map(topic => `<th>${esc(topic)}</th>`).join('')}<th>หมายเหตุ / งานซ่อม</th></tr></thead>
    <tbody>${rows.map(row => `
      <tr><th scope="row">${esc(row.unit)}</th><td>${esc(row.inspector)}</td>
      ${topics.map((_, i) => `<td class="matrix-result ${esc(row.results[i])}">${i === 6 && !row.hydraulic ? 'N/A' : esc(shorthand[row.results[i]])}</td>`).join('')}
      <td class="note">${esc([row.note, row.work?.status].filter(Boolean).join('\n') || '–')}</td></tr>`).join('')}</tbody>
    </table>
    <p class="matrix-legend">✓ ปกติ &nbsp; × ชำรุด–งดใช้ &nbsp; – ยังไม่ได้ทดสอบ &nbsp; N/A ไม่มีไฮดรอลิก</p>`;
}

function printMonthlyRows(rows) {
  return `<table class="monthly">
    <thead><tr><th>วันที่ตรวจ</th><th>รหัสอุปกรณ์</th><th>ผู้ตรวจ</th><th>ผลตรวจ</th><th>รายละเอียด / งานซ่อม</th></tr></thead>
    <tbody>${rows.map(row => {
      const failed = topics.filter((_, i) => row.results[i] === 'broken');
      const skipped = topics.filter((_, i) => row.results[i] === 'untested' && (i !== 6 || row.hydraulic));
      const normal = row.results.filter(status => status === 'normal').length;
      const details = [
        failed.length ? `ชำรุด–งดใช้ · ${failed.join(', ')}` : '',
        skipped.length ? `ยังไม่ได้ทดสอบ · ${skipped.join(', ')}` : '',
        row.note, row.work?.status,
      ].filter(Boolean);
      return `<tr><td>${esc(formatDate(row.date))}</td><td><b>${esc(row.unit)}</b></td>
        <td>${esc(row.inspector)}</td><td>ปกติ ${normal} · ชำรุด ${failed.length}<br>ยังไม่ได้ทดสอบ ${skipped.length}${row.hydraulic ? '' : '<br>ไม่มีไฮดรอลิก'}</td>
        <td class="note">${esc(details.join('\n') || '–')}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function printReport() {
  if (!reportRows.length) return;
  const daily = $('reportMode').value === 'day';
  const period = daily ? $('reportDay').value : $('reportMonth').value;
  const title = `รายงานตรวจ GoJak ${daily ? 'รายวัน' : 'รายเดือน'}`;
  const rows = [...reportRows];
  const damaged = rows.filter(row => row.work).length;
  const popup = window.open('', '_blank', 'width=1000,height=850');
  if (!popup) {
    $('reportMessage').textContent = 'กรุณาอนุญาตให้เปิดหน้าต่างใหม่เพื่อพิมพ์รายงาน';
    return;
  }
  popup.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8">
    <title>${esc(title)} · ${esc(period)}</title>
    <style>
    @page{size:A4 landscape;margin:12mm}
    *{box-sizing:border-box}
    body{font:11pt Tahoma,"Segoe UI",sans-serif;color:#172b43;margin:0}
    header{display:flex;gap:16px;align-items:center;border-bottom:2px solid #244d72;padding-bottom:12px}
    header img{width:94px;max-height:48px;object-fit:contain}
    h1{font-size:20pt;margin:0 0 4px} h2{font-size:13pt;margin:0;padding:7px 10px;background:#eaf1f8}
    p{margin:6px 0} .period{color:#415b72;font-weight:bold}
    .summary{display:flex;gap:22px;margin:12px 0;padding:8px 0;border-bottom:1px solid #a7b8ca}
    .daily-matrix{font-size:9pt}.daily-matrix th,.daily-matrix td{padding:4px 5px}
    .daily-matrix thead th,.daily-matrix .matrix-result{text-align:center;vertical-align:middle}
    .daily-matrix .matrix-result{font-size:11pt}
    .matrix-legend{font-size:9pt;margin-top:7px}
    table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10pt}
    thead{display:table-header-group}
    th,td{border:1px solid #c5d0dc;text-align:left;vertical-align:top;padding:4px 8px;overflow-wrap:anywhere}
    th{background:#eaf1f8}tr{break-inside:avoid}
    .monthly th:nth-child(1){width:14%}.monthly th:nth-child(2){width:13%}
    .monthly th:nth-child(3){width:16%}.monthly th:nth-child(4){width:20%}
    .note{white-space:pre-wrap;overflow-wrap:anywhere}
    .broken{color:#9a2626;font-weight:bold}.normal{color:#125744}
    </style></head><body>
    <header><img src="${esc(location.origin)}/hospital-logo.png" alt="SiPH">
      <div><h1>${esc(title)}</h1><p>JPARK · โรงพยาบาลศิริราช ปิยมหาราชการุณย์</p><p class="period">${esc(formatDate(period, !daily))}</p></div>
    </header>
    <div class="summary"><span><b>${rows.length}</b> รายการตรวจ</span><span><b>${damaged}</b> รายการพบชำรุด</span></div>
    ${daily ? printDailyRows(rows) : printMonthlyRows(rows)}
    ${ReportSignatures.slot}
    </body></html>`);
  popup.document.close();
  ReportSignatures.mount(popup, {names: rows.flatMap(row => row.inspector.split(' / '))});
}

$('reportTable').addEventListener('click', async event => {
  const button = event.target.closest('[data-gojak-delete]');
  if (!button) return;
  const row = reportRows.find(item => item.id === button.dataset.gojakDelete);
  if (!row) return;
  const detail = `วันที่ ${row.date} · ${row.unit} · ผู้ตรวจ ${row.inspector}`;
  if (!window.confirm(`ลบผลตรวจ GoJak นี้หรือไม่?\n${detail}${row.work ? '\nงานค้างที่ผูกกับผลตรวจนี้จะถูกลบด้วย' : ''}`)) return;
  button.disabled = true;
  const message = $('reportMessage');
  try {
    await request('/api/gojak/delete?month=' + encodeURIComponent(row.date.slice(0, 7)), {
      method: 'DELETE', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'delete', id: row.id}),
    });
    await loadReport();
    message.textContent = 'ลบผลตรวจ GoJak แล้ว';
    if (typeof loadExtraIssues === 'function') loadExtraIssues();
  } catch (error) {
    message.classList.add('error');
    message.textContent = error.message;
    button.disabled = false;
  }
});

$('sets').addEventListener('change', updateSelectedUnits);
for (const id of ['reportMode', 'reportDay', 'reportMonth']) $(id).addEventListener('change', loadReport);
$('refresh').addEventListener('click', loadReport);
$('print').addEventListener('click', printReport);

return {
  open(users) {
    const picker = $('inspector');
    const selected = new Set([...picker.querySelectorAll('input:checked')].map(input => input.value));
    const names = [...new Set(users.map(user => user.name?.trim()).filter(Boolean))];
    picker.innerHTML = names.length
      ? names.map(name => `<label><input type="checkbox" value="${esc(name)}"${selected.has(name) ? ' checked' : ''}> ${esc(name)}</label>`).join('')
      : '<span>ยังไม่มีรายชื่อผู้ตรวจใน Daily Check</span>';
    loadReport();
  },
};
})();
