'use strict';

const $ = s => document.querySelector(s);
let teacherInfo = loadJSON(TEACHER_KEY, null);
let roster = loadJSON(ROSTER_OVERRIDE_KEY, DEFAULT_ROSTER);
let records = loadJSON(RECORDS_KEY, {});
let batchState = loadJSON(BATCH_KEY, null);
let activeFilter = 'all';
let currentStudent = null;
let currentQuestions = [];
let currentMarks = {};
let activeQuestionIndex = 0;

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function saveJSON(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
}
function shuffle(arr) {
  const c = arr.slice();
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

function createBalancedSetIds() {
  const easy = shuffle(VIVA_BANK.filter(q => q.cat === 'Easy')).slice(0, 4);
  const mod = shuffle(VIVA_BANK.filter(q => q.cat === 'Moderate')).slice(0, 3);
  const hard = shuffle(VIVA_BANK.filter(q => q.cat === 'Hard')).slice(0, 3);
  return shuffle([...easy, ...mod, ...hard]).map(q => q.id);
}

function ensureBatch() {
  if (!batchState || !Array.isArray(batchState.questionIds) || batchState.questionIds.length !== QUESTIONS_PER_STUDENT) {
    batchState = { batchNumber: 1, questionIds: createBalancedSetIds(), usedByRolls: [] };
    saveJSON(BATCH_KEY, batchState);
  }
}

function rotateNewBatch() {
  ensureBatch();
  batchState = { batchNumber: batchState.batchNumber + 1, questionIds: createBalancedSetIds(), usedByRolls: [] };
  saveJSON(BATCH_KEY, batchState);
  renderRoster();
  setStatus(`Generated new matching set (Batch #${batchState.batchNumber}) for the next 5 students.`, 'ok');
}

function setStatus(msg, type = '') {
  const el = $('#emailStatus');
  if (!el) return;
  el.textContent = msg;
  el.className = 'status-msg' + (type ? ' ' + type : '');
}

function showView(id) {
  ['teacherLoginPage', 'studentPage', 'vivaPage'].forEach(v => $('#' + v).hidden = (v !== id));
  document.body.dataset.page = id;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function loginTeacher() {
  const name = $('#teacherNameInput').value.trim();
  const dept = $('#teacherDeptInput').value.trim() || 'Thermal Engineering-II (5th Sem)';
  if (!name) { $('#teacherNameInput').focus(); return; }
  teacherInfo = { name, dept };
  saveJSON(TEACHER_KEY, teacherInfo);
  openStudentPage();
}

function openStudentPage() {
  ensureBatch();
  $('#activeTeacherLabel').textContent = teacherInfo?.name || 'Examiner';
  $('#activeDeptLabel').textContent = teacherInfo?.dept || 'Thermal Engineering-II (5th Sem)';
  renderRoster();
  showView('studentPage');
}

function updateFilterButtons() {
  $('#filterAllBtn').classList.toggle('active-filter', activeFilter === 'all');
  $('#filterPendingBtn').classList.toggle('active-filter', activeFilter === 'pending');
  $('#filterDoneBtn').classList.toggle('active-filter', activeFilter === 'done');
}

function renderRoster() {
  ensureBatch();
  updateFilterButtons();
  const doneCount = roster.filter(s => records[s.roll]).length;
  const pendingCount = roster.length - doneCount;
  $('#completedCount').textContent = doneCount;
  $('#totalRosterCount').textContent = roster.length;
  $('#kpiDone').textContent = doneCount;
  $('#kpiPending').textContent = pendingCount;
  $('#batchNumber').textContent = batchState.batchNumber;
  $('#batchUsageText').textContent = `${batchState.usedByRolls.length} of ${BATCH_SIZE} students evaluated with this matching set (4 Easy · 3 Moderate · 3 Hard)`;

  const q = $('#rosterSearch').value.trim().toLowerCase();
  const filtered = roster.filter(s => {
    const isDone = Boolean(records[s.roll]);
    if (activeFilter === 'pending' && isDone) return false;
    if (activeFilter === 'done' && !isDone) return false;
    if (q && !s.name.toLowerCase().includes(q) && !s.roll.toLowerCase().includes(q)) return false;
    return true;
  });

  const grid = $('#rosterGrid');
  grid.innerHTML = filtered.map(s => {
    const rec = records[s.roll];
    return `
      <div class="student-row ${rec ? 'done' : ''}">
        <div class="student-info" data-click-student="${esc(s.roll)}">
          <div class="s-name">${esc(s.name)}</div>
          <div class="s-roll">${esc(s.roll)}</div>
        </div>
        <div class="student-side">
          ${rec
            ? `<span class="mark-pill">✓ ${rec.score}/${rec.totalMarks}</span>`
            : `<span class="pending-pill">Pending</span>`
          }
          <div class="row-btns">
            ${rec ? `<button type="button" class="mini-btn view" data-view="${esc(s.roll)}">View</button>` : ''}
            <button type="button" class="mini-btn go" data-start="${esc(s.roll)}">${rec ? 'Re-Viva' : 'Viva'}</button>
            <button type="button" class="mini-btn" data-edit-name="${esc(s.roll)}" title="Edit Name">✎</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('[data-start]').forEach(btn => btn.onclick = () => startStudentViva(btn.dataset.start));
  grid.querySelectorAll('[data-view]').forEach(btn => btn.onclick = () => openReviewModal(btn.dataset.view));
  grid.querySelectorAll('[data-click-student]').forEach(el => {
    el.onclick = () => {
      const roll = el.dataset.clickStudent;
      if (records[roll]) openReviewModal(roll);
      else startStudentViva(roll);
    };
  });
  grid.querySelectorAll('[data-edit-name]').forEach(btn => {
    btn.onclick = () => {
      const idx = roster.findIndex(x => x.roll === btn.dataset.editName);
      if (idx < 0) return;
      const old = roster[idx];
      const newName = prompt('Update student full name:', old.name);
      if (newName === null) return;
      const cleaned = newName.trim();
      if (cleaned) {
        roster[idx].name = cleaned.toUpperCase();
        saveJSON(ROSTER_OVERRIDE_KEY, roster);
        if (records[old.roll]) {
          records[old.roll].name = roster[idx].name;
          saveJSON(RECORDS_KEY, records);
        }
        renderRoster();
      }
    };
  });
}

function startStudentViva(roll) {
  ensureBatch();
  const student = roster.find(s => s.roll === roll);
  if (!student) return;

  if (batchState.usedByRolls.length >= BATCH_SIZE && !batchState.usedByRolls.includes(roll) && !records[roll]) {
    rotateNewBatch();
  }

  currentStudent = student;
  const existing = records[roll];
  const byId = new Map(VIVA_BANK.map(q => [q.id, q]));

  if (existing && Array.isArray(existing.questionIds) && existing.questionIds.length === QUESTIONS_PER_STUDENT) {
    currentQuestions = existing.questionIds.map(id => byId.get(id)).filter(Boolean);
    currentMarks = { ...(existing.marks || {}) };
  } else {
    currentQuestions = batchState.questionIds.map(id => byId.get(id)).filter(Boolean);
    currentMarks = {};
  }

  activeQuestionIndex = 0;
  $('#activeStudentName').textContent = `${student.name} (${student.roll})`;
  $('#activeStudentRoll').textContent = `Batch #${batchState.batchNumber} Matching Set · Examiner: ${teacherInfo?.name || 'Examiner'}`;
  $('#maxScore').textContent = TOTAL_MARKS;
  renderQuestions();
  updateScore();
  showView('vivaPage');
}

function renderQuestions() {
  const list = $('#questionsList');
  list.innerHTML = currentQuestions.map((item, idx) => {
    const status = currentMarks[item.id];
    const cls = status === true ? 'marked-correct' : status === false ? 'marked-incorrect' : '';
    const chipCls = status === true ? 'ok' : status === false ? 'no' : '';
    const chipTxt = status === true ? '✓ Correct (+1)' : status === false ? '✗ Incorrect (0)' : 'Unmarked';
    return `
      <article class="q-card ${cls}" id="qcard-${item.id}" data-qidx="${idx}">
        <div>
          <div class="q-header-row">
            <div class="q-num">Q${idx + 1} · ${esc(item.cat)} · 1 Mark</div>
            <span class="status-chip ${chipCls}" id="qchip-${item.id}">${chipTxt}</span>
          </div>
          <div class="q-text">${esc(item.q)}</div>
          <div class="ref-ans"><b>Key Answer:</b> ${esc(item.ans)}</div>
        </div>
        <div class="mark-controls">
          <button type="button" class="mark-btn correct ${status === true ? 'active' : ''}" data-qid="${item.id}" data-val="1">✓ Correct (+1)</button>
          <button type="button" class="mark-btn incorrect ${status === false ? 'active' : ''}" data-qid="${item.id}" data-val="0">✗ Incorrect (0)</button>
        </div>
      </article>
    `;
  }).join('');

  list.querySelectorAll('.mark-btn').forEach(btn => {
    btn.onclick = () => markQuestion(Number(btn.dataset.qid), btn.dataset.val === '1');
  });
}

function markQuestion(qId, isCorrect) {
  currentMarks[qId] = isCorrect;
  const card = $(`#qcard-${qId}`);
  const chip = $(`#qchip-${qId}`);
  if (!card) return;
  activeQuestionIndex = Number(card.dataset.qidx) || 0;
  card.classList.remove('marked-correct', 'marked-incorrect');
  card.classList.add(isCorrect ? 'marked-correct' : 'marked-incorrect');
  chip.className = 'status-chip ' + (isCorrect ? 'ok' : 'no');
  chip.textContent = isCorrect ? '✓ Correct (+1)' : '✗ Incorrect (0)';
  const [bOk, bNo] = card.querySelectorAll('.mark-btn');
  bOk.classList.toggle('active', isCorrect);
  bNo.classList.toggle('active', !isCorrect);
  updateScore();
}

function updateScore() {
  const score = Object.values(currentMarks).filter(v => v === true).length * MARKS_PER_QUESTION;
  const marked = Object.values(currentMarks).filter(v => v === true || v === false).length;
  $('#liveScore').textContent = score;
  const pct = Math.round((marked / QUESTIONS_PER_STUDENT) * 100);
  $('#progressFill').style.width = pct + '%';
  $('#markedProgressLabel').textContent = `${marked} of ${QUESTIONS_PER_STUDENT} questions marked (${pct}%)`;
}

function saveAndReturn() {
  if (!currentStudent) return;
  const score = Object.values(currentMarks).filter(v => v === true).length * MARKS_PER_QUESTION;
  const attempted = Object.values(currentMarks).filter(v => v === true || v === false).length;

  records[currentStudent.roll] = {
    roll: currentStudent.roll,
    name: currentStudent.name,
    examiner: teacherInfo?.name || 'Examiner',
    batchNumber: batchState.batchNumber,
    score,
    totalMarks: TOTAL_MARKS,
    attempted,
    questionIds: currentQuestions.map(q => q.id),
    marks: { ...currentMarks },
    timestamp: new Date().toLocaleString()
  };
  saveJSON(RECORDS_KEY, records);

  if (!batchState.usedByRolls.includes(currentStudent.roll)) {
    batchState.usedByRolls.push(currentStudent.roll);
    saveJSON(BATCH_KEY, batchState);
  }

  currentStudent = null;
  currentQuestions = [];
  currentMarks = {};
  openStudentPage();
}

function cancelViva() {
  if (confirm('Return to roster without saving changes?')) openStudentPage();
}

function openReviewModal(roll) {
  const rec = records[roll];
  if (!rec) return;
  const byId = new Map(VIVA_BANK.map(q => [q.id, q]));
  $('#modalStudentTitle').textContent = `${rec.name} — ${rec.score} / ${rec.totalMarks}`;
  $('#modalStudentSub').textContent = `${rec.roll} · Batch #${rec.batchNumber || '-'} · Examiner: ${rec.examiner} · ${rec.timestamp}`;

  const body = $('#modalBody');
  body.innerHTML = (rec.questionIds || []).map((id, idx) => {
    const q = byId.get(id);
    const val = rec.marks?.[id];
    const cls = val === true ? 'ok' : val === false ? 'no' : '';
    const status = val === true ? '✓ Correct (+1)' : val === false ? '✗ Incorrect (0)' : 'Unmarked';
    return `
      <div class="review-item ${cls}">
        <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:4px;">
          <span>Q${idx + 1} · ${esc(q?.cat || '')}</span>
          <span>${status}</span>
        </div>
        <div style="font-weight:700;margin-bottom:4px;">${esc(q?.q || 'Question #' + id)}</div>
        <div style="font-size:13px;color:#334155;"><b>Key:</b> ${esc(q?.ans || '')}</div>
      </div>
    `;
  }).join('');

  $('#reviewModal').hidden = false;
}

document.addEventListener('keydown', e => {
  if ($('#vivaPage').hidden) return;
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  const q = currentQuestions[activeQuestionIndex];
  if (!q) return;
  if (e.key === '1') markQuestion(q.id, true);
  else if (e.key === '2') markQuestion(q.id, false);
  else if (e.key.toLowerCase() === 'n') {
    const nextIdx = currentQuestions.findIndex((item, i) => i > activeQuestionIndex && currentMarks[item.id] === undefined);
    const wrapIdx = nextIdx !== -1 ? nextIdx : currentQuestions.findIndex(item => currentMarks[item.id] === undefined);
    if (wrapIdx !== -1) {
      activeQuestionIndex = wrapIdx;
      $(`#qcard-${currentQuestions[wrapIdx].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
});

function buildTextReport() {
  const list = Object.values(records).sort((a, b) => a.roll.localeCompare(b.roll));
  const lines = [
    '============================================================',
    '              SECURE EXAMINATION REPORT',
    '   SONITPUR POLYTECHNIC, DHEKIAJULI — THERMAL ENGG-II VIVA',
    '============================================================',
    'Examination: Thermal Engineering-II Viva Voce (5th Sem)',
    'Examiner Name: ' + (teacherInfo?.name || 'Examiner'),
    'Generated On: ' + new Date().toLocaleString(),
    'Total Students Evaluated: ' + list.length + ' / ' + roster.length,
    '------------------------------------------------------------',
    'ROLL NUMBER        | STUDENT NAME               | MARKS',
    '------------------------------------------------------------'
  ];
  list.forEach(r => {
    lines.push(`${String(r.roll).padEnd(18, ' ')} | ${String(r.name).slice(0,26).padEnd(26, ' ')} | ${r.score} / ${r.totalMarks}`);
  });
  lines.push('============================================================');
  return lines.join('\n').slice(0, 39000);
}

function sendEmailReport() {
  const list = Object.values(records);
  if (!list.length) { alert('No student viva marks recorded yet.'); return; }
  const btn = $('#sendEmailBtn');
  btn.disabled = true;
  setStatus('Sending Thermal Engineering-II report...');
  const payload = JSON.stringify({
    report: buildTextReport(),
    attemptId: 'VIVA-TE2-' + Date.now(),
    rollNumber: `BATCH_${list.length}_STUDENTS`
  });
  const form = document.createElement('form');
  form.method = 'POST'; form.action = ENDPOINT; form.target = 'appsScriptTarget'; form.style.display = 'none';
  const k = document.createElement('input'); k.type = 'hidden'; k.name = 'accessKey'; k.value = ACCESS_KEY;
  const p = document.createElement('input'); p.type = 'hidden'; p.name = 'payload'; p.value = payload;
  form.append(k, p); document.body.appendChild(form); form.submit(); form.remove();
  setTimeout(() => {
    btn.disabled = false;
    setStatus('Submitted to email service. Please check inbox or spam folder.', 'ok');
  }, 4000);
}

function downloadCsv() {
  const list = roster.map(s => {
    const r = records[s.roll];
    return [
      `"${s.roll}"`,
      `"${s.name.replace(/"/g, '""')}"`,
      r ? r.score : '',
      TOTAL_MARKS,
      r ? 'Done' : 'Pending',
      r ? r.batchNumber : '',
      `"${r ? r.timestamp : ''}"`
    ].join(',');
  });
  const csv = ['Roll Number,Student Name,Marks,Max Marks,Status,Batch,Timestamp', ...list].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Thermal_Engg_II_Viva_Marks_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

$('#teacherLoginBtn').onclick = loginTeacher;
$('#teacherNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') loginTeacher(); });
$('#switchTeacherBtn').onclick = () => showView('teacherLoginPage');
$('#newBatchBtn').onclick = () => { if (confirm('Generate a new random matching question set for the next 5 students?')) rotateNewBatch(); };
$('#rosterSearch').addEventListener('input', renderRoster);
$('#filterAllBtn').onclick = () => { activeFilter = 'all'; renderRoster(); };
$('#filterPendingBtn').onclick = () => { activeFilter = 'pending'; renderRoster(); };
$('#filterDoneBtn').onclick = () => { activeFilter = 'done'; renderRoster(); };
$('#saveVivaBtn').onclick = saveAndReturn;
$('#saveVivaBtnTop').onclick = saveAndReturn;
$('#cancelVivaBtn').onclick = cancelViva;
$('#cancelVivaBtnTop').onclick = cancelViva;
$('#closeModalBtn').onclick = () => { $('#reviewModal').hidden = true; };
$('#reviewModal').onclick = e => { if (e.target.id === 'reviewModal') $('#reviewModal').hidden = true; };
$('#sendEmailBtn').onclick = sendEmailReport;
$('#downloadCsvBtn').onclick = downloadCsv;
$('#clearRecordsBtn').onclick = () => {
  if (!confirm('Clear all saved student viva marks?')) return;
  records = {};
  batchState = { batchNumber: 1, questionIds: createBalancedSetIds(), usedByRolls: [] };
  saveJSON(RECORDS_KEY, records);
  saveJSON(BATCH_KEY, batchState);
  renderRoster();
  setStatus('All marks cleared.', 'ok');
};

if (teacherInfo?.name) {
  $('#teacherNameInput').value = teacherInfo.name;
  $('#teacherDeptInput').value = teacherInfo.dept || 'Thermal Engineering-II (5th Sem)';
}
showView('teacherLoginPage');