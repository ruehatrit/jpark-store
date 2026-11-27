'use strict';

const $ = id => document.getElementById(id);
const statuses = {normal: 'ปกติ', broken: 'ชำรุด–งดใช้', untested: 'ยังไม่ได้ทดสอบ'};
const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Bangkok'}).format(new Date());
let topics = [];
let reportRequest = 0;

$('date').value = $('reportDay').value = today;
$('reportMonth').value = today.slice(0, 7);

async function request(path, options) {
  const response = await fetch(path, {cache: 'no-store', ...options});
  if (response.status === 401) location.replace('/');
  if (!response.ok) throw new Error((await response.text()).trim());
  return response.json();
}

function updateUnitPlaceholder() {
  $('unit').placeholder = 'เช่น GOJAK-0' + $('set').value;
}

function updateHydraulic() {
  const leak = $('result6');
  if (!leak) return;
  leak.disabled = $('hydraulic').value === 'no';
  if (leak.disabled) leak.value = 'untested';
}

function renderChecklist() {
  $('checks').innerHTML = topics.map((topic, i) => `
    <label>${esc(topic)}
      <select id="result${i}">
        <option value="untested">${statuses.untested}</option>
        <option value="normal">${statuses.normal}</option>
        <option value="broken">${statuses.broken}</option>
      </select>
    </label>`).join('');
  updateHydraulic();
  $('save').disabled = false;
}

function renderReport(rows) {
  const damaged = rows.filter(row => row.results.includes('broken')).length;
  $('summary').textContent = rows.length
    ? `บันทึก ${rows.length} รายการ • พบชำรุด ${damaged} รายการ`
    : 'ไม่มีผลตรวจในช่วงที่เลือก';
  if (!rows.length) return;
  const columns = ['วันที่', 'ชุด / รหัส', 'ผู้ตรวจ', ...topics, 'หมายเหตุ / งานซ่อม'];
  $('reportTable').innerHTML = `
    <table><thead><tr>${columns.map(label => `<th scope="col">${esc(label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `
      <tr>
        <td>${esc(row.date)}</td><td>ชุดที่ ${esc(row.set)}<br><strong>${esc(row.unit)}</strong></td>
        <td>${esc(row.inspector)}</td>
        ${row.results.map((status, i) => {
          const label = i === 6 && !row.hydraulic ? 'ไม่มีไฮดรอลิก' : statuses[status];
          return `<td class="${esc(status)}">${esc(label)}</td>`;
        }).join('')}
        <td>${esc([row.note, row.work?.status].filter(Boolean).join('\n') || '–')}</td>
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
  const form = {
    date: $('date').value, set: Number($('set').value), unit: $('unit').value,
    inspector: $('inspector').value, hydraulic: $('hydraulic').value === 'yes',
    note: $('note').value, results: topics.map((_, i) => $('result' + i).value),
  };
  const message = $('message');
  const controls = [...event.currentTarget.querySelectorAll('input,select,textarea,button')];
  controls.forEach(control => { control.disabled = true; });
  message.classList.remove('error');
  message.textContent = 'กำลังบันทึก…';
  try {
    const data = await request('/api/gojak', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(form),
    });
    message.textContent = data.issue ? 'บันทึกและส่งเข้างานค้างแล้ว' : 'บันทึกผลตรวจแล้ว';
    $('unit').value = '';
    $('note').value = '';
    $('hydraulic').value = '';
    topics.forEach((_, i) => { $('result' + i).value = 'untested'; });
    $('reportMode').value = 'day';
    $('reportDay').value = form.date;
    $('reportMonth').value = form.date.slice(0, 7);
    await loadReport();
  } catch (error) {
    message.classList.add('error');
    message.textContent = error.message;
  } finally {
    controls.forEach(control => { control.disabled = false; });
    updateHydraulic();
  }
});

$('hydraulic').addEventListener('change', updateHydraulic);
$('set').addEventListener('change', updateUnitPlaceholder);
updateUnitPlaceholder();
for (const id of ['reportMode', 'reportDay', 'reportMonth']) $(id).addEventListener('change', loadReport);
$('refresh').addEventListener('click', loadReport);
$('print').addEventListener('click', () => window.print());
loadReport();
