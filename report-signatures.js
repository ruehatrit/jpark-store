'use strict';

window.ReportSignatures = (() => {
  const roles = ['ผู้ตรวจ', 'ผู้อนุมัติ'];
  const slot = '<div class="report-signatures" data-report-signatures></div>';
  const css = `
    .report-signature-controls{box-sizing:border-box;padding:14px;background:#eef5fc;color:#193552;font:14px/1.5 Tahoma,sans-serif}
    .report-signature-controls p{margin:5px 0}
    .report-signature-controls h2{margin:0 0 8px;font-size:17px}
    .report-signature-fields{display:flex;gap:12px;flex-wrap:wrap}
    .report-signature-controls fieldset{min-width:0;margin:0;padding:8px 12px;border:1px solid #aabfd4}
    .report-signature-controls label{display:block;margin:4px 0}
    .report-signature-controls input,.report-signature-controls select{max-width:100%;box-sizing:border-box;font:inherit}
    .report-signature-controls button{margin:8px 8px 0 0;padding:6px 10px;cursor:pointer;font:inherit}
    .report-signatures{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:18px 0 8px;break-inside:avoid}
    .report-signature-slot{text-align:center;min-width:0;overflow-wrap:anywhere}
    .report-signature-line{height:42px;border-bottom:1px solid #75889a;margin:0 auto 5px;width:74%;display:flex;justify-content:center;align-items:center}
    .report-signature-line img{display:block;width:auto;height:auto;max-width:100%;max-height:39px;object-fit:contain}
    dialog.report-signature-controls{width:min(760px,92vw);max-height:85vh;border:1px solid #aabfd4;border-radius:12px}
    @media print{.report-signature-controls{display:none!important}}
  `;

  function mount(target, {names = [], element, dialog = false, ready = true} = {}) {
    const doc = target.document;
    const output = element || doc.querySelector('[data-report-signatures]');
    if (!output) throw new Error('ไม่พบช่องลายเซ็นในรายงาน');
    const create = (tag, text) => {
      const node = doc.createElement(tag);
      if (text) node.textContent = text;
      return node;
    };
    if (!doc.getElementById('report-signature-style')) {
      const style = create('style', css);
      style.id = 'report-signature-style';
      doc.head.append(style);
    }
    output.classList.add('report-signatures');
    output.replaceChildren();
    const controls = create(dialog ? 'dialog' : 'section');
    controls.className = 'report-signature-controls';
    controls.setAttribute('aria-label', 'ลายเซ็นก่อนพิมพ์');
    const fields = create('div');
    fields.className = 'report-signature-fields';
    const list = create('datalist');
    list.id = 'report-signature-names';
    const print = create('button', 'พิมพ์ / บันทึก PDF');
    print.type = 'button';
    const states = [];
    const setAccountOptions = [];
    let loadingAccounts = true;
    let accounts = [];
    const accountLabel = account => accounts.filter(other => other.name === account.name).length > 1
      ? account.name + ' (' + account.username + ')' : account.name;
    const syncButton = () => { print.disabled = !ready || loadingAccounts || states.some(state => state.pending || state.invalid); };

    for (const role of roles) {
      const field = create('fieldset');
      const approver = role === 'ผู้อนุมัติ';
      const name = create(approver ? 'select' : 'input');
      name.setAttribute('list', list.id);
      name.placeholder = 'เลือกหรือพิมพ์ชื่อ';
      name.maxLength = 160;
      const file = create('input');
      file.type = 'file';
      file.accept = 'image/png,image/jpeg';
      file.disabled = true;
      const nameLabel = create('label', 'ชื่อ');
      nameLabel.append(name);
      const fileLabel = create('label', 'รูปลายเซ็น PNG / JPG');
      fileLabel.append(file);
      const clear = create('button', 'เอารูปออก');
      clear.type = 'button';
      clear.disabled = true;
      const feedback = create('p');
      feedback.setAttribute('role', 'status');
      field.append(create('legend', role), nameLabel);
      if (!approver) field.append(fileLabel, clear);
      field.append(feedback);
      fields.append(field);

      const printed = create('section');
      printed.className = 'report-signature-slot';
      const line = create('div');
      line.className = 'report-signature-line';
      const printedName = create('div', '( ________________________ )');
      printed.append(line, printedName, create('div', role));
      output.append(printed);
      const state = {pending: false, invalid: false, generation: 0, url: ''};
      states.push(state);

      function resetImage() {
        state.generation++;
        if (state.url) target.URL.revokeObjectURL(state.url);
        state.url = '';
        state.pending = false;
        state.invalid = false;
        feedback.textContent = '';
        line.replaceChildren();
      }

      async function loadAccountSignature(account) {
        if (!account) return;
        const version = state.generation;
        state.pending = true;
        feedback.textContent = 'กำลังโหลดลายเซ็นจากบัญชี…';
        syncButton();
        try {
          const response = await fetch('/api/report-signature?user=' + encodeURIComponent(account.username), {cache: 'no-store'});
          if (version !== state.generation) return;
          if (response.status === 404) {
            feedback.textContent = 'บัญชีนี้ยังไม่ได้บันทึกลายเซ็น';
            return;
          }
          if (!response.ok) throw Error('โหลดลายเซ็นจากบัญชีไม่สำเร็จ');
          const blob = await response.blob();
          if (version !== state.generation) return;
          const image = create('img');
          image.alt = 'ลายเซ็น' + role;
          state.url = target.URL.createObjectURL(blob);
          image.src = state.url;
          await image.decode();
          if (version !== state.generation) return;
          line.append(image);
          feedback.textContent = 'ใช้ลายเซ็นจากบัญชี';
        } catch {
          if (version === state.generation) feedback.textContent = 'โหลดลายเซ็นจากบัญชีไม่สำเร็จ';
        } finally {
          if (version === state.generation) {
            state.pending = false;
            syncButton();
          }
        }
      }

      function selectName() {
        const account = approver
          ? accounts.find(item => item.role === 'manager' && item.username === name.value)
          : accounts.find(item => accountLabel(item) === name.value.trim());
        const selected = account?.name || (approver ? '' : name.value.trim());
        printedName.textContent = selected ? '( ' + selected + ' )' : '( ________________________ )';
        file.disabled = !selected;
        file.value = '';
        clear.disabled = true;
        resetImage();
        if (approver && !account) feedback.textContent = 'ยังไม่มีบัญชีสิทธิ์ผู้จัดการ';
        loadAccountSignature(account);
        syncButton();
      }

      name.addEventListener(approver ? 'change' : 'input', selectName);
      setAccountOptions.push(() => {
        if (approver) {
          const managers = accounts.filter(account => account.role === 'manager');
          name.replaceChildren(...managers.map(account => {
            const option = create('option', accountLabel(account));
            option.value = account.username;
            return option;
          }));
          name.disabled = !managers.length;
          if (!managers.length) name.append(create('option', 'ยังไม่มีผู้จัดการ'));
          selectName();
        } else if (name.value.trim() && !file.files.length) {
          selectName();
        }
      });
      clear.addEventListener('click', () => {
        file.value = '';
        clear.disabled = true;
        resetImage();
        syncButton();
      });
      file.addEventListener('change', async () => {
        resetImage();
        const chosen = file.files[0];
        clear.disabled = !chosen;
        syncButton();
        if (!chosen) return;
        const version = state.generation;
        try {
          if (!['image/png', 'image/jpeg'].includes(chosen.type)) throw Error('กรุณาเลือกไฟล์ PNG หรือ JPG');
          state.pending = true;
          feedback.textContent = 'กำลังเปิดรูป…';
          syncButton();
          const image = create('img');
          image.alt = 'ลายเซ็น' + role;
          state.url = target.URL.createObjectURL(chosen);
          image.src = state.url;
          try { await image.decode(); }
          catch { throw Error('เปิดรูปลายเซ็นไม่ได้ กรุณาเลือกไฟล์ใหม่'); }
          if (version !== state.generation) return;
          line.append(image);
          feedback.textContent = 'แนบรูปลายเซ็นแล้ว';
        } catch (error) {
          if (version !== state.generation) return;
          state.invalid = true;
          feedback.textContent = error.message;
        } finally {
          if (version === state.generation) {
            state.pending = false;
            syncButton();
          }
        }
      });
    }

    function setNames(values) {
      const clean = [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))];
      list.replaceChildren(...clean.map(value => {
        const option = create('option');
        option.value = value;
        return option;
      }));
    }

    setNames(names);
    Promise.all([
      fetch('/api/state', {cache: 'no-store'}).then(response => response.ok ? response.json() : {}).catch(() => ({})),
      fetch('/api/report-signers', {cache: 'no-store'}).then(response => {
        if (!response.ok) throw Error('โหลดรายชื่อผู้จัดการและผู้ตรวจไม่สำเร็จ');
        return response.json();
      }),
    ]).then(([data, signers]) => {
      if (!controls.isConnected) return;
      accounts = signers;
      setNames([...accounts.map(accountLabel), ...names, ...(data.users || []).map(user => user.name)]);
      setAccountOptions.forEach(setOptions => setOptions());
    }).catch(() => {
      if (controls.isConnected) controls.prepend(create('p', 'โหลดรายชื่อผู้จัดการและผู้ตรวจไม่สำเร็จ'));
    }).finally(() => {
      loadingAccounts = false;
      syncButton();
    });

    controls.append(create('h2', 'ผู้ลงนามในรายงาน'), fields, list, print,
      create('p', 'แนบรูปจากเครื่องสำหรับรายงานฉบับนี้ หรือเว้นช่องไว้เซ็นมือ'));
    if (dialog) {
      const cancel = create('button', 'ยกเลิก');
      cancel.type = 'button';
      cancel.onclick = () => controls.close();
      controls.append(cancel);
      controls.addEventListener('close', () => {
        for (const state of states) {
          state.generation++;
          if (state.url) target.URL.revokeObjectURL(state.url);
        }
        controls.remove();
        output.replaceChildren();
      });
    }
    print.onclick = async () => {
      if (print.disabled) return;
      await doc.fonts.ready;
      if (print.disabled || target.closed || !controls.isConnected) return;
      if (dialog) target.addEventListener('afterprint', () => {
        if (controls.open) controls.close();
      }, {once: true});
      target.focus();
      target.print();
    };
    syncButton();
    doc.body.prepend(controls);
    if (dialog) controls.showModal();
    return {enablePrint() { ready = true; syncButton(); }};
  }

  function printPage(selector, names = []) {
    const container = document.querySelector(selector);
    if (!container || document.querySelector('dialog.report-signature-controls[open]')) return;
    let output = container.querySelector('[data-report-signatures]');
    if (!output) {
      container.insertAdjacentHTML('beforeend', slot);
      output = container.querySelector('[data-report-signatures]');
    }
    mount(window, {names, element: output, dialog: true});
  }

  return {slot, mount, printPage};
})();
