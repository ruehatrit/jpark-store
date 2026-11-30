'use strict';

const $ = id => document.getElementById(id);
let username;
let hasSignature = false;
let busy = true;
let previewURL;

function controls() {
  $('signatureFile').disabled = busy;
  $('save').disabled = busy || !$('signatureFile').files.length;
  $('remove').disabled = busy || !hasSignature;
}

function showImage(blob) {
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = blob ? URL.createObjectURL(blob) : '';
  if (previewURL) $('preview').src = previewURL;
  else $('preview').removeAttribute('src');
  $('previewBox').hidden = !previewURL;
}

async function request(path, options) {
  const response = await fetch(path, {cache: 'no-store', ...options});
  if (response.status === 401) location.replace('/');
  return response;
}

async function readSaved() {
  const response = await request('/api/report-signature?user=' + encodeURIComponent(username));
  if (!response.ok && response.status !== 404) throw Error(await response.text());
  hasSignature = response.ok;
  showImage(response.ok ? await response.blob() : null);
}

async function changeImage(method, body) {
  busy = true;
  controls();
  try {
    const response = await request('/api/report-signature', {method, body});
    if (!response.ok) throw Error(await response.text());
    $('signatureFile').value = '';
    await readSaved();
    $('status').textContent = method === 'PUT' ? 'บันทึกลายเซ็นแล้ว' : 'ลบลายเซ็นที่บันทึกไว้แล้ว';
  } catch (error) {
    $('status').textContent = error.message.trim();
  } finally {
    busy = false;
    controls();
  }
}

$('signatureFile').onchange = () => {
  const file = $('signatureFile').files[0];
  if (file) showImage(file);
  else readSaved().catch(error => { $('status').textContent = error.message; });
  controls();
};
$('signatureForm').onsubmit = event => {
  event.preventDefault();
  const file = $('signatureFile').files[0];
  if (file && !busy) changeImage('PUT', file);
};
$('remove').onclick = () => {
  if (!busy && confirm('ลบลายเซ็นของบัญชีนี้?')) changeImage('DELETE');
};

(async () => {
  try {
    const response = await request('/api/session');
    const session = await response.json();
    if (!session.authenticated) {
      location.replace('/');
      return;
    }
    username = session.user.username;
    $('identity').textContent = session.user.name + ' (' + username + ')';
    await readSaved();
    busy = false;
    controls();
  } catch (error) {
    $('status').textContent = error.message.trim();
  }
})();
