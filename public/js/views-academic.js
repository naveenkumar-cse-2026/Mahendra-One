import { store } from './store.js';
import {
  esc,
  showToast,
  openModal,
  closeModal,
  renderAdminSidebar,
  renderMobileMenuButton,
  bindAdminSidebarToggle,
  renderStudentBottomNav,
  renderLiquidAttendanceCircle,
} from './ui.js';

let acadSearch = '';
let acadDeptFilter = 'ALL';
let acadSortBy = 'perf_desc';
let acadPage = 1;
const ACAD_PAGE_SIZE = 10;

function autoDetectCol(headers, patterns) {
  for (const pat of patterns) {
    const found = headers.find((h) => pat.test(String(h || '').trim().toLowerCase()));
    if (found) return found;
  }
  return '';
}

function openExcelImportModal(importType, token, onSuccess) {
  if (!window.XLSX) {
    showToast('Excel parser (SheetJS) is still loading. Please try again in a moment.', 'warning');
    return;
  }
  const isAtt = importType === 'attendance';
  let workbook = null;
  let sheetRows = [];
  let headers = [];
  let validatedPayload = null;
  let fileName = '';

  openModal(`
    <div class="rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4 max-h-[88vh] overflow-y-auto">
      <div class="flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <h3 class="font-headline text-base font-bold text-[#0F172A]">${isAtt ? 'A. Upload Attendance Excel (.xlsx / .xls)' : 'B. Upload Examination Marks Excel (.xlsx / .xls)'}</h3>
          <p class="text-[11px] text-slate-500">Select worksheet, map columns, validate Register Numbers, and preview before importing.</p>
        </div>
        <button type="button" data-close-modal class="text-slate-400 hover:text-[#0F172A]"><span class="material-symbols-outlined">close</span></button>
      </div>

      <div class="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 space-y-2 text-xs">
        <input id="excelFileInp" type="file" accept=".xlsx,.xls" class="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-[#2563EB] file:text-white file:font-semibold" />
        <p class="text-[11px] text-slate-500">
          ${isAtt
            ? 'Supports daily logs (Register No, Date, Subject, Status) OR totals (Register No, Present Days, Absent Days, Working Days).'
            : 'Supports Register No, Subject, Exam Type (Internal 1 / Internal 2 / Model / Semester / Practical), Obtained Marks, Max Marks.'}
        </p>
      </div>

      <div id="excelConfigStep" class="hidden space-y-4 text-xs">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block font-semibold text-slate-600 mb-1">Worksheet</label>
            <select id="excelSheetSel" class="glass-input w-full px-3 py-2"></select>
          </div>
          <label class="flex items-center gap-2 pt-5 cursor-pointer">
            <input id="excelOverwriteChk" type="checkbox" class="rounded text-[#2563EB]" />
            <span class="font-medium text-slate-700">Overwrite existing duplicate records</span>
          </label>
        </div>

        <div class="p-3.5 rounded-xl bg-blue-50/50 border border-blue-100 space-y-2">
          <h4 class="font-headline font-bold text-xs text-[#0F172A]">Column Mapping</h4>
          <div id="excelColMapGrid" class="grid grid-cols-2 sm:grid-cols-3 gap-2.5"></div>
        </div>

        <div class="flex justify-end gap-2">
          <button id="excelValidateBtn" type="button" class="px-4 py-2 rounded-xl bg-[#0F172A] text-white font-semibold">Validate &amp; Preview</button>
        </div>
      </div>

      <div id="excelPreviewStep" class="hidden space-y-3 text-xs">
        <div id="excelSummaryBadges" class="flex flex-wrap gap-2"></div>
        <div id="excelPreviewTable" class="max-h-56 overflow-auto rounded-xl border border-slate-200"></div>
        <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" data-close-modal class="px-4 py-2 rounded-xl border border-slate-200 text-slate-600">Cancel</button>
          <button id="excelConfirmBtn" type="button" class="px-5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-40">Confirm &amp; Import to Database</button>
        </div>
      </div>
    </div>
  `, { maxWidth: 'max-w-3xl' }, (host) => {
    const fields = isAtt
      ? [
          { key: 'regNo', label: 'Register Number *', pats: [/reg/, /roll/, /id/] },
          { key: 'studentName', label: 'Student Name', pats: [/name/, /student/] },
          { key: 'date', label: 'Date (Daily)', pats: [/date/, /day/] },
          { key: 'subject', label: 'Subject', pats: [/subj/, /course/] },
          { key: 'status', label: 'Status (P/A/L/H)', pats: [/stat/, /att/, /remark/] },
          { key: 'presentDays', label: 'Present Days (Total)', pats: [/present/, /attended/] },
          { key: 'absentDays', label: 'Absent Days (Total)', pats: [/absent/] },
          { key: 'workingDays', label: 'Working Days (Total)', pats: [/working/, /total\s*days/, /conducted/] },
        ]
      : [
          { key: 'regNo', label: 'Register Number *', pats: [/reg/, /roll/, /id/] },
          { key: 'subject', label: 'Subject Name/Code *', pats: [/subj/, /course/] },
          { key: 'examType', label: 'Exam Type', pats: [/type/, /exam/, /test/, /assess/] },
          { key: 'marksObtained', label: 'Obtained Marks *', pats: [/obtain/, /mark/, /score/] },
          { key: 'maxMarks', label: 'Maximum Marks', pats: [/max/, /total/, /out\s*of/] },
        ];

    const loadSheet = (sheetName) => {
      const ws = workbook.Sheets[sheetName];
      const aoa = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      headers = (aoa[0] || []).map((h) => String(h || '').trim()).filter(Boolean);
      sheetRows = window.XLSX.utils.sheet_to_json(ws, { defval: '' });
      const grid = host.querySelector('#excelColMapGrid');
      grid.innerHTML = fields.map((f) => {
        const auto = autoDetectCol(headers, f.pats);
        return `
          <div>
            <label class="block text-[10px] font-semibold text-slate-600 mb-0.5">${esc(f.label)}</label>
            <select data-map-field="${esc(f.key)}" class="glass-input w-full px-2 py-1.5 text-xs">
              <option value="">-- Skip --</option>
              ${headers.map((h) => `<option value="${esc(h)}" ${h === auto ? 'selected' : ''}>${esc(h)}</option>`).join('')}
            </select>
          </div>
        `;
      }).join('');
      host.querySelector('#excelPreviewStep').classList.add('hidden');
      validatedPayload = null;
    };

    host.querySelector('#excelFileInp').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      fileName = f.name;
      const buf = await f.arrayBuffer();
      workbook = window.XLSX.read(buf, { type: 'array' });
      const sel = host.querySelector('#excelSheetSel');
      sel.innerHTML = workbook.SheetNames.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
      host.querySelector('#excelConfigStep').classList.remove('hidden');
      loadSheet(workbook.SheetNames[0]);
    });

    host.querySelector('#excelSheetSel').addEventListener('change', (e) => {
      if (workbook) loadSheet(e.target.value);
    });

    host.querySelector('#excelValidateBtn').addEventListener('click', async () => {
      const mapping = {};
      host.querySelectorAll('[data-map-field]').forEach((s) => {
        if (s.value) mapping[s.dataset.mapField] = s.value;
      });
      const mappedRows = sheetRows.map((r) => {
        const out = {};
        for (const [k, col] of Object.entries(mapping)) out[k] = r[col];
        return out;
      });
      const res = await fetch('/api/academic/import/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Token': token },
        body: JSON.stringify({ type: importType, rows: mappedRows }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) return showToast(d.error || 'Validation failed.', 'error');

      validatedPayload = { mappedRows, validation: d };
      const sum = d.summary;
      host.querySelector('#excelSummaryBadges').innerHTML = `
        <span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 font-code font-semibold">VALID RECORDS: ${sum.valid}</span>
        <span class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-code font-semibold">UNMATCHED REGISTER NUMBERS: ${sum.unmatched}</span>
        <span class="px-2.5 py-1 rounded-full bg-purple-100 text-purple-700 font-code font-semibold">DUPLICATE RECORDS: ${sum.duplicates}</span>
        <span class="px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 font-code font-semibold">INVALID RECORDS: ${sum.errors}</span>
      `;
      const previewRows = [
        ...d.validRows.slice(0, 20).map((r) => ({ ...r, _badge: 'Valid', _cls: 'bg-emerald-100 text-emerald-700' })),
        ...d.unmatchedRows.slice(0, 10).map((r) => ({ ...r, _badge: 'Unmatched', _cls: 'bg-amber-100 text-amber-800' })),
        ...d.duplicateRows.slice(0, 10).map((r) => ({ ...r, _badge: 'Duplicate', _cls: 'bg-purple-100 text-purple-700' })),
        ...d.errorRows.slice(0, 10).map((r) => ({ ...r, _badge: 'Invalid', _cls: 'bg-rose-100 text-rose-700' })),
      ];
      host.querySelector('#excelPreviewTable').innerHTML = `
        <table class="w-full text-left border-collapse text-[11px]">
          <thead>
            <tr class="bg-slate-50 border-b border-slate-200 font-code text-slate-500">
              <th class="p-2">Row #</th>
              <th class="p-2">Register No</th>
              <th class="p-2">Student Name</th>
              <th class="p-2">Subject</th>
              <th class="p-2">${isAtt ? 'Attendance' : 'Marks'}</th>
              <th class="p-2">Validation Status</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${previewRows.map((r) => {
              const stuName = r.studentName || r.raw?.studentName || '—';
              const subj = r.subject || r.raw?.subject || (r.mode === 'summary' ? 'Overall' : '—');
              const valCol = r.reason
                ? r.reason
                : (isAtt
                    ? (r.mode === 'summary' ? `${r.presentDays}/${r.workingDays} (${r.percentage}%)` : `${r.date}: ${r.status}`)
                    : `${r.examTitle}: ${r.marksObtained}/${r.maxMarks}`);
              return `
                <tr>
                  <td class="p-2 font-code">${r.rowNum}</td>
                  <td class="p-2 font-code font-semibold">${esc(r.regNo || '—')}</td>
                  <td class="p-2 text-slate-700">${esc(stuName)}</td>
                  <td class="p-2 text-slate-600">${esc(subj)}</td>
                  <td class="p-2 text-slate-600">${esc(valCol)}</td>
                  <td class="p-2"><span class="px-2 py-0.5 rounded-full font-code text-[10px] font-semibold ${r._cls}">${r._badge}</span></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
      host.querySelector('#excelPreviewStep').classList.remove('hidden');
      host.querySelector('#excelConfirmBtn').disabled = sum.valid === 0;
    });

    host.querySelector('#excelConfirmBtn').addEventListener('click', async (e) => {
      if (!validatedPayload) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Importing...';
      const res = await fetch('/api/academic/import/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Token': token },
        body: JSON.stringify({
          type: importType,
          fileName,
          sheetName: host.querySelector('#excelSheetSel').value,
          overwriteExisting: host.querySelector('#excelOverwriteChk').checked,
          rows: validatedPayload.mappedRows,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) {
        btn.disabled = false;
        btn.textContent = 'Confirm & Import to Database';
        return showToast(d.error || 'Import failed.', 'error');
      }
      showToast(`Imported ${d.importRecord.importedCount} ${importType} record(s) to database!`, 'success');
      closeModal();
      if (typeof onSuccess === 'function') onSuccess();
    });
  });
}

function renderBarChart(items, labelKey, valueKey, colorHex = '#2563EB', emptyMsg = 'No recorded data yet.') {
  if (!Array.isArray(items) || items.length === 0) {
    return `<div class="p-6 text-center text-xs text-slate-400">${esc(emptyMsg)}</div>`;
  }
  return `
    <div class="space-y-2.5">
      ${items.map((it) => {
        const val = it[valueKey] === null || it[valueKey] === undefined ? 0 : Math.max(0, Math.min(100, Number(it[valueKey])));
        const displayVal = it[valueKey] === null || it[valueKey] === undefined ? 'N/A' : `${val}%`;
        return `
          <div class="space-y-1">
            <div class="flex items-center justify-between text-xs">
              <span class="font-medium text-[#0F172A] truncate max-w-[70%]">${esc(it[labelKey])}</span>
              <span class="font-code font-semibold text-slate-700">${esc(displayVal)}</span>
            </div>
            <div class="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div class="h-full rounded-full transition-all duration-500" style="width:${val}%;background:${colorHex};"></div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function openIndividualStudentAcademicModal(studentId, token) {
  openModal(`
    <div class="p-6 text-center text-xs text-slate-500">
      <span class="material-symbols-outlined animate-spin text-[#2563EB] text-[24px]">progress_activity</span>
      <p class="mt-2">Loading complete academic profile...</p>
    </div>
  `, { maxWidth: 'max-w-3xl' });

  fetch(`/api/academic/student?id=${encodeURIComponent(studentId)}&_t=${Date.now()}`, {
    headers: { 'X-Auth-Token': token },
    cache: 'no-store',
  })
    .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
    .then(({ ok, d }) => {
      if (!ok || !d.ok) {
        openModal(`<div class="p-6 text-xs text-rose-600">${esc(d.error || 'Failed to load student profile.')}</div>`);
        return;
      }
      const p = d.profile;
      const latestRep = (p.aiReports || [])[0];
      openModal(`
        <div class="p-5 sm:p-6 space-y-5 max-h-[85vh] overflow-y-auto">
          <div class="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div class="flex items-center gap-3">
              <div class="w-12 h-12 rounded-2xl bg-[#2563EB] text-white font-headline font-bold flex items-center justify-center text-base">
                ${esc(p.student.initials)}
              </div>
              <div>
                <h3 class="font-headline text-lg font-bold text-[#0F172A]">${esc(p.student.name)}</h3>
                <p class="font-code text-xs text-slate-500">${esc(p.student.regNo)} • ${esc(p.student.department || 'Unassigned')}</p>
              </div>
            </div>
            <button type="button" data-close-modal class="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500">
              <span class="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div class="p-3 rounded-xl bg-blue-50/70 border border-blue-100">
              <span class="text-[11px] text-slate-500 block">Attendance</span>
              <span class="font-code text-lg font-bold text-[#2563EB]">${p.attendancePercentage}%</span>
            </div>
            <div class="p-3 rounded-xl bg-emerald-50/70 border border-emerald-100">
              <span class="text-[11px] text-slate-500 block">Overall Marks</span>
              <span class="font-code text-lg font-bold text-emerald-700">${p.overallPerformance !== null ? p.overallPerformance + '%' : 'N/A'}</span>
            </div>
            <div class="p-3 rounded-xl bg-purple-50/70 border border-purple-100">
              <span class="text-[11px] text-slate-500 block">Internal Avg</span>
              <span class="font-code text-lg font-bold text-[#7C3AED]">${p.internalAverage !== null ? p.internalAverage + '%' : 'N/A'}</span>
            </div>
            <div class="p-3 rounded-xl bg-amber-50/70 border border-amber-100">
              <span class="text-[11px] text-slate-500 block">Assignments</span>
              <span class="font-code text-lg font-bold text-amber-700">${p.assignmentStats.completed}/${p.assignmentStats.total}</span>
            </div>
          </div>

          ${p.missingDataFlags.length ? `
            <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
              <strong>Data Completeness Notice:</strong> ${esc(p.missingDataFlags.join(' '))}
            </div>
          ` : ''}

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="p-4 rounded-xl border border-slate-200 space-y-2.5">
              <h4 class="font-headline text-sm font-bold text-[#0F172A]">Subject-Wise Performance</h4>
              ${renderBarChart(p.subjectMarks, 'subject', 'percentage', '#2563EB', 'No subject marks recorded yet.')}
            </div>
            <div class="p-4 rounded-xl border border-slate-200 space-y-2.5">
              <h4 class="font-headline text-sm font-bold text-[#0F172A]">Exam Comparison</h4>
              ${renderBarChart(p.examComparison, 'examTitle', 'percentage', '#7C3AED', 'No examination results recorded yet.')}
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div class="p-4 rounded-xl border border-slate-200 space-y-2">
              <h4 class="font-headline text-sm font-bold text-[#0F172A]">Recent Attendance (${p.attendanceRecordCount})</h4>
              <div class="max-h-40 overflow-y-auto space-y-1.5">
                ${p.attendanceHistory.length ? p.attendanceHistory.slice(0, 12).map((r) => `
                  <div class="flex items-center justify-between p-2 rounded-lg bg-slate-50">
                    <span class="font-code">${esc(r.date)}</span>
                    <span class="px-2 py-0.5 rounded-full font-code text-[10px] font-semibold ${r.status === 'PRESENT' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">${esc(r.status)}</span>
                  </div>
                `).join('') : '<p class="text-slate-400">No daily attendance records logged.</p>'}
              </div>
            </div>
            <div class="p-4 rounded-xl border border-slate-200 space-y-2">
              <h4 class="font-headline text-sm font-bold text-[#0F172A]">Assignment Submissions</h4>
              <div class="max-h-40 overflow-y-auto space-y-1.5">
                ${p.assignments.length ? p.assignments.slice(0, 10).map((a) => `
                  <div class="flex items-center justify-between p-2 rounded-lg bg-slate-50">
                    <span class="truncate max-w-[65%] font-medium">${esc(a.title)}</span>
                    <span class="px-2 py-0.5 rounded-full font-code text-[10px] ${a.status === 'Graded' || a.status === 'Completed' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-700'}">${esc(a.status)}${a.score !== null ? ` (${a.score}/${a.points})` : ''}</span>
                  </div>
                `).join('') : '<p class="text-slate-400">No assignments found.</p>'}
              </div>
            </div>
          </div>

          <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <h4 class="font-headline text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[#2563EB] text-[18px]">psychology</span>
                <span>AI Academic Analysis</span>
              </h4>
              <button id="genStuAiReportBtn" type="button" class="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold">
                Generate AI Report
              </button>
            </div>
            <div id="stuAiReportBody" class="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
              ${latestRep ? esc(latestRep.reportText) : 'Click "Generate AI Report" to analyze attendance, subject marks, and recommendations using actual database records.'}
            </div>
          </div>
        </div>
      `, { maxWidth: 'max-w-3xl' }, (host) => {
        host.querySelector('#genStuAiReportBtn')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Analyzing...';
          try {
            const res = await fetch('/api/academic/ai-analyze', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Auth-Token': token },
              body: JSON.stringify({ scope: 'student', targetId: studentId }),
            });
            const rep = await res.json().catch(() => ({}));
            if (!res.ok || !rep.ok) {
              showToast(rep.error || 'AI analysis failed.', 'error');
            } else {
              host.querySelector('#stuAiReportBody').textContent = rep.report.reportText;
              showToast('AI Academic Report generated!', 'success');
            }
          } finally {
            btn.disabled = false;
            btn.textContent = 'Generate AI Report';
          }
        });
      });
    });
}

export async function renderAdminAcademicAnalytics(container, mode = 'admin') {
  const token = store.getAdminSession()?.token || '';
  const isStaff = mode === 'staff' || store.getAdminSession()?.role === 'teacher';

  container.innerHTML = `
    <div class="theme-admin min-h-screen flex">
      ${renderAdminSidebar(isStaff ? 'staff/dashboard' : 'admin/analytics')}
      <div class="flex-1 flex flex-col min-w-0">
        <header class="admin-header sticky top-0 z-20 px-4 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            ${renderMobileMenuButton()}
            <div>
              <h1 class="font-headline text-xl font-bold text-[#0F172A]">${isStaff ? 'Staff Academic Portal' : 'Master Academic Analytics'}</h1>
              <p class="text-xs text-slate-500 mt-0.5">${isStaff ? 'Manage attendance, marks & progress for your assigned classes' : 'Real-time institutional performance, attendance, marks & AI insights'}</p>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button id="openMarkAttBtn" type="button" class="btn-3d px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px] text-[#2563EB]">fact_check</span>
              <span>Mark Attendance</span>
            </button>
            <button id="openEnterMarksBtn" type="button" class="btn-3d px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px]">grading</span>
              <span>Enter Exam Marks</span>
            </button>
            <button id="genClassAiBtn" type="button" class="btn-3d px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px]">auto_awesome</span>
              <span>Class AI Report</span>
            </button>
          </div>
        </header>

        <main id="acadAdminMain" class="p-4 sm:p-8 space-y-6 flex-1 animate-enter">
          <div class="p-10 text-center text-xs text-slate-500">Loading live academic analytics...</div>
        </main>
      </div>
    </div>
  `;

  bindAdminSidebarToggle(container);

  let overviewData = null;

  async function loadOverview() {
    const mainEl = container.querySelector('#acadAdminMain');
    try {
      const res = await fetch(`/api/academic/overview?_t=${Date.now()}`, {
        headers: { 'X-Auth-Token': token },
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        mainEl.innerHTML = `<div class="p-6 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">${esc(data.error || 'Failed to load academic analytics.')}</div>`;
        return;
      }
      overviewData = data;
      renderDashboardBody();
    } catch {
      mainEl.innerHTML = '<div class="p-6 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">Network error loading academic analytics.</div>';
    }
  }

  function renderDashboardBody() {
    const mainEl = container.querySelector('#acadAdminMain');
    if (!overviewData || !mainEl) return;
    const { kpis, charts, students, auditLogs, classReports, importHistory = [], minAttendanceWarning = 75 } = overviewData;

    const depts = ['ALL', ...new Set(students.map((s) => s.department).filter(Boolean))];
    const q = acadSearch.toLowerCase();
    let filtered = students.filter((s) => {
      const matchDept = acadDeptFilter === 'ALL' || s.department === acadDeptFilter;
      const matchQ = !q || (s.name || '').toLowerCase().includes(q) || (s.regNo || '').toLowerCase().includes(q);
      return matchDept && matchQ;
    });

    filtered.sort((a, b) => {
      if (acadSortBy === 'perf_desc') return (b.overallPerformance ?? -1) - (a.overallPerformance ?? -1);
      if (acadSortBy === 'perf_asc') return (a.overallPerformance ?? 999) - (b.overallPerformance ?? 999);
      if (acadSortBy === 'att_asc') return (a.attendancePercentage ?? 0) - (b.attendancePercentage ?? 0);
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / ACAD_PAGE_SIZE));
    if (acadPage > totalPages) acadPage = totalPages;
    const paged = filtered.slice((acadPage - 1) * ACAD_PAGE_SIZE, acadPage * ACAD_PAGE_SIZE);

    const perfBucketItems = Object.entries(charts.performanceBuckets || {}).map(([label, count]) => ({
      label: `${label} (${count} students)`,
      pct: kpis.totalStudents ? Math.round((count / kpis.totalStudents) * 100) : 0,
    }));

    mainEl.innerHTML = `
      <!-- 6 KPI Summary Cards -->
      <section class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <div class="admin-card p-4">
          <span class="text-[11px] font-medium text-slate-500 block">Registered Students</span>
          <span class="font-code text-2xl font-bold text-[#0F172A] mt-1 block">${kpis.totalStudents}</span>
        </div>
        <div class="admin-card p-4">
          <span class="text-[11px] font-medium text-slate-500 block">Avg Attendance</span>
          <span class="font-code text-2xl font-bold text-[#2563EB] mt-1 block">${kpis.avgAttendance}%</span>
        </div>
        <div class="admin-card p-4">
          <span class="text-[11px] font-medium text-slate-500 block">Overall Performance</span>
          <span class="font-code text-2xl font-bold text-emerald-600 mt-1 block">${kpis.overallPerformance}%</span>
        </div>
        <div class="admin-card p-4">
          <span class="text-[11px] font-medium text-slate-500 block">Avg Internal Marks</span>
          <span class="font-code text-2xl font-bold text-[#7C3AED] mt-1 block">${kpis.avgInternalMarks}%</span>
        </div>
        <div class="admin-card p-4">
          <span class="text-[11px] font-medium text-slate-500 block">Assignment Completion</span>
          <span class="font-code text-2xl font-bold text-amber-600 mt-1 block">${kpis.assignmentCompletionRate}%</span>
        </div>
        <div class="admin-card p-4">
          <span class="text-[11px] font-medium text-slate-500 block">Needs Support</span>
          <span class="font-code text-2xl font-bold text-rose-600 mt-1 block">${kpis.studentsRequiringSupport}</span>
        </div>
      </section>

      <!-- Analytics Charts Grid -->
      <section class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div class="admin-card p-5 space-y-3">
          <h2 class="font-headline text-sm font-bold text-[#0F172A]">Subject-Wise Average Marks</h2>
          ${renderBarChart(charts.subjectAverages, 'subject', 'average', '#2563EB', 'No exam marks recorded yet. Use "Enter Exam Marks" to add data.')}
        </div>
        <div class="admin-card p-5 space-y-3">
          <h2 class="font-headline text-sm font-bold text-[#0F172A]">Class-Wise Attendance Comparison</h2>
          ${renderBarChart(charts.classComparison, 'className', 'avgAttendance', '#0EA5E9', 'No class data available.')}
        </div>
        <div class="admin-card p-5 space-y-3">
          <h2 class="font-headline text-sm font-bold text-[#0F172A]">Overall Performance Distribution</h2>
          ${renderBarChart(perfBucketItems, 'label', 'pct', '#10B981', 'No students registered.')}
        </div>
        <div class="admin-card p-5 space-y-3">
          <h2 class="font-headline text-sm font-bold text-[#0F172A]">Exam Performance Trends &amp; Assignments</h2>
          ${renderBarChart(charts.examTrends, 'examTitle', 'average', '#7C3AED', 'No examination trends recorded yet.')}
          <div class="pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-code text-slate-600">
            <span>Assignments Completed: ${charts.assignmentStats.completed}/${charts.assignmentStats.total}</span>
            <span>Pending: ${charts.assignmentStats.pending}</span>
          </div>
        </div>
      </section>

      <!-- Student Management & Individual Drilldown Table -->
      <section class="admin-card p-5 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-headline text-base font-bold text-[#0F172A]">Student Academic Directory (${filtered.length})</h2>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <input id="acadSearchInp" type="search" value="${esc(acadSearch)}" placeholder="Search name or Reg No..." class="glass-input px-3 py-1.5 w-48" />
            <select id="acadDeptSel" class="glass-input px-2.5 py-1.5">
              ${depts.map((d) => `<option value="${esc(d)}" ${acadDeptFilter === d ? 'selected' : ''}>${esc(d === 'ALL' ? 'All Departments' : d)}</option>`).join('')}
            </select>
            <select id="acadSortSel" class="glass-input px-2.5 py-1.5">
              <option value="perf_desc" ${acadSortBy === 'perf_desc' ? 'selected' : ''}>Highest Performance</option>
              <option value="perf_asc" ${acadSortBy === 'perf_asc' ? 'selected' : ''}>Lowest Performance</option>
              <option value="att_asc" ${acadSortBy === 'att_asc' ? 'selected' : ''}>Lowest Attendance</option>
              <option value="name" ${acadSortBy === 'name' ? 'selected' : ''}>Name A-Z</option>
            </select>
          </div>
        </div>

        <div class="overflow-x-auto rounded-xl border border-slate-200 text-xs">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-slate-50 border-b border-slate-200 font-code text-[10px] uppercase text-slate-500">
                <th class="p-3">Student</th>
                <th class="p-3">Dept / Class</th>
                <th class="p-3">Attendance</th>
                <th class="p-3">Overall Marks</th>
                <th class="p-3">Internal Avg</th>
                <th class="p-3">Status</th>
                <th class="p-3 text-right">Profile</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${paged.length === 0 ? '<tr><td colspan="7" class="p-6 text-center text-slate-400">No matching students found.</td></tr>' : paged.map((s) => `
                <tr class="hover:bg-blue-50/40 cursor-pointer" data-open-stu="${esc(s.id)}">
                  <td class="p-3"><div class="font-semibold text-[#0F172A]">${esc(s.name)}</div><div class="font-code text-[10px] text-slate-500">${esc(s.regNo)}</div></td>
                  <td class="p-3 font-code text-slate-600">${esc(s.department || 'N/A')}</td>
                  <td class="p-3 font-code font-semibold ${s.attendancePercentage < 75 ? 'text-rose-600' : 'text-[#2563EB]'}">${s.attendancePercentage}%</td>
                  <td class="p-3 font-code font-semibold">${s.overallPerformance !== null ? s.overallPerformance + '%' : 'N/A'}</td>
                  <td class="p-3 font-code">${s.internalAverage !== null ? s.internalAverage + '%' : 'N/A'}</td>
                  <td class="p-3"><span class="px-2 py-0.5 rounded-full font-code text-[10px] font-semibold ${s.needsSupport ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">${s.needsSupport ? 'Needs Support' : 'On Track'}</span></td>
                  <td class="p-3 text-right"><button type="button" class="px-2.5 py-1 rounded-lg bg-blue-50 text-[#2563EB] font-semibold hover:bg-blue-100">View Record</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="flex items-center justify-between text-xs text-slate-500">
          <span>Page ${acadPage} of ${totalPages}</span>
          <div class="flex gap-1.5">
            <button id="acadPrevPage" type="button" ${acadPage <= 1 ? 'disabled' : ''} class="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40">Prev</button>
            <button id="acadNextPage" type="button" ${acadPage >= totalPages ? 'disabled' : ''} class="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40">Next</button>
          </div>
        </div>
      </section>

      <!-- Academic Data Management (Excel Upload & Settings) -->
      <section class="admin-card p-5 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 class="font-headline text-base font-bold text-[#0F172A]">Academic Data Management (Excel Import)</h2>
            <p class="text-xs text-slate-500">Upload .xlsx / .xls workbooks mapped by Student Register Number with live validation &amp; preview.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button id="uploadAttExcelBtn" type="button" class="btn-3d px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px]">upload_file</span>
              <span>Upload Attendance Excel</span>
            </button>
            <button id="uploadMarksExcelBtn" type="button" class="btn-3d px-3.5 py-2 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px]">table_chart</span>
              <span>Upload Exam Marks Excel</span>
            </button>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div class="flex items-center gap-2">
            <label class="font-semibold text-slate-600">Minimum Attendance Warning %:</label>
            <input id="minAttWarnInp" type="number" min="0" max="100" value="${minAttendanceWarning}" class="glass-input w-20 px-2.5 py-1 font-code" />
            <button id="saveMinAttBtn" type="button" class="px-3 py-1 rounded-lg bg-[#0F172A] text-white font-semibold">Save</button>
          </div>
          <span class="text-[11px] font-code text-slate-500">Recent Imports: ${importHistory.length}</span>
        </div>
        ${importHistory.length ? `
          <div class="overflow-x-auto rounded-xl border border-slate-200 text-xs">
            <table class="w-full text-left border-collapse">
              <thead><tr class="bg-slate-50 border-b border-slate-200 font-code text-[10px] uppercase text-slate-500"><th class="p-2.5">File / Sheet</th><th class="p-2.5">Type</th><th class="p-2.5">Imported</th><th class="p-2.5">Unmatched / Skipped</th><th class="p-2.5">Date</th></tr></thead>
              <tbody class="divide-y divide-slate-100">
                ${importHistory.slice(0, 8).map((im) => `
                  <tr>
                    <td class="p-2.5 font-medium text-[#0F172A]">${esc(im.fileName)} <span class="font-code text-[10px] text-slate-400">(${esc(im.sheetName)})</span></td>
                    <td class="p-2.5 font-code uppercase text-[#2563EB]">${esc(im.type)}</td>
                    <td class="p-2.5 font-code font-semibold text-emerald-700">${im.importedCount}</td>
                    <td class="p-2.5 font-code text-slate-500">${im.unmatchedCount} unmatched • ${im.skippedCount} skipped</td>
                    <td class="p-2.5 font-code text-[10px] text-slate-400">${new Date(im.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      </section>

      <!-- Class AI Report & Audit Log -->
      <section class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div class="admin-card p-5 space-y-2.5">
          <h3 class="font-headline text-sm font-bold text-[#0F172A]">Latest Class AI Academic Report</h3>
          <div id="classAiReportHost" class="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
            ${classReports[0] ? esc(classReports[0].reportText) : 'Click "Class AI Report" above to generate an overall institutional analysis from recorded data.'}
          </div>
        </div>
        <div class="admin-card p-5 space-y-2.5">
          <h3 class="font-headline text-sm font-bold text-[#0F172A]">Official Attendance &amp; Marks Audit Log</h3>
          <div class="max-h-60 overflow-y-auto space-y-1.5 text-xs">
            ${auditLogs.length ? auditLogs.slice(0, 15).map((a) => `
              <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-100 flex justify-between gap-2">
                <div><span class="font-semibold text-[#0F172A]">${esc(a.targetStudentName)}</span> — ${esc(a.summary)} <span class="text-slate-400">by ${esc(a.actorName)}</span></div>
                <span class="font-code text-[10px] text-slate-400 shrink-0">${new Date(a.createdAt).toLocaleDateString('en-IN')}</span>
              </div>
            `).join('') : '<p class="text-slate-400">No attendance or marks changes recorded yet.</p>'}
          </div>
        </div>
      </section>
    `;

    mainEl.querySelector('#acadSearchInp')?.addEventListener('input', (e) => { acadSearch = e.target.value; acadPage = 1; renderDashboardBody(); });
    mainEl.querySelector('#acadDeptSel')?.addEventListener('change', (e) => { acadDeptFilter = e.target.value; acadPage = 1; renderDashboardBody(); });
    mainEl.querySelector('#acadSortSel')?.addEventListener('change', (e) => { acadSortBy = e.target.value; renderDashboardBody(); });
    mainEl.querySelector('#acadPrevPage')?.addEventListener('click', () => { if (acadPage > 1) { acadPage--; renderDashboardBody(); } });
    mainEl.querySelector('#acadNextPage')?.addEventListener('click', () => { if (acadPage < totalPages) { acadPage++; renderDashboardBody(); } });
    mainEl.querySelectorAll('[data-open-stu]').forEach((row) => {
      row.addEventListener('click', () => openIndividualStudentAcademicModal(row.dataset.openStu, token));
    });
    mainEl.querySelector('#uploadAttExcelBtn')?.addEventListener('click', () => openExcelImportModal('attendance', token, loadOverview));
    mainEl.querySelector('#uploadMarksExcelBtn')?.addEventListener('click', () => openExcelImportModal('marks', token, loadOverview));
    mainEl.querySelector('#saveMinAttBtn')?.addEventListener('click', async () => {
      const val = Number(mainEl.querySelector('#minAttWarnInp').value);
      const res = await fetch('/api/academic/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Token': token },
        body: JSON.stringify({ minAttendanceWarning: val }),
      });
      if (!res.ok) return showToast('Only Admin can update attendance threshold.', 'error');
      showToast(`Low attendance warning set to ${val}%`, 'success');
      loadOverview();
    });
  }

  container.querySelector('#openMarkAttBtn')?.addEventListener('click', () => {
    const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    let curDate = todayIST;
    let curClass = 'ALL';
    let curSection = 'ALL';
    let curStatus = 'ALL';
    let curSearch = '';
    let localDraft = {}; // { [studentId]: 'PRESENT' | 'ABSENT' }

    openModal(`
      <div class="rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div class="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 class="font-headline font-bold text-base text-[#0F172A]">Daily Attendance Register</h3>
            <p class="text-[11px] text-slate-500">1 official record per student per day • Auto-publishes to students at 9:00 AM IST</p>
          </div>
          <button type="button" data-close-modal class="text-slate-400 hover:text-[#0F172A]"><span class="material-symbols-outlined">close</span></button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          <input id="daDateInp" type="date" value="${curDate}" class="glass-input px-2.5 py-2 font-code" />
          <select id="daClassSel" class="glass-input px-2.5 py-2"><option value="ALL">All Classes</option></select>
          <select id="daSecSel" class="glass-input px-2.5 py-2"><option value="ALL">All Sections</option></select>
          <select id="daStatSel" class="glass-input px-2.5 py-2">
            <option value="ALL">All Status</option>
            <option value="PRESENT">Present</option>
            <option value="ABSENT">Absent</option>
            <option value="NOT_MARKED">Not Marked</option>
          </select>
          <input id="daSearchInp" type="search" placeholder="Search name/reg..." class="glass-input px-2.5 py-2" />
        </div>

        <div id="daSummaryGrid" class="grid grid-cols-4 gap-2 text-center text-xs"></div>

        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex gap-2">
            <button id="daAllPresBtn" type="button" class="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold hover:bg-emerald-100">Mark All Present</button>
            <button id="daAllAbsBtn" type="button" class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold hover:bg-rose-100">Mark All Absent</button>
          </div>
          <span id="daPublishHint" class="font-code text-[10px] text-slate-500"></span>
        </div>

        <div id="daTableHost" class="max-h-64 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
          <p class="p-4 text-center text-slate-400">Loading students...</p>
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" data-close-modal class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600">Cancel</button>
          <button id="daSaveBtn" type="button" class="px-5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold">Save Attendance</button>
        </div>
      </div>
    `, (host) => {
      let currentRows = [];

      const renderSheet = () => {
        const tableHost = host.querySelector('#daTableHost');
        const sumHost = host.querySelector('#daSummaryGrid');
        const pres = currentRows.filter((r) => (localDraft[r.studentId] || r.status) === 'PRESENT').length;
        const abs = currentRows.filter((r) => (localDraft[r.studentId] || r.status) === 'ABSENT').length;
        const tot = currentRows.length;
        const pct = (pres + abs) > 0 ? Math.round((pres / (pres + abs)) * 100) : 0;

        sumHost.innerHTML = `
          <div class="p-2 rounded-lg bg-slate-50 border border-slate-200"><span class="text-[10px] text-slate-500 block">Total</span><span class="font-code font-bold text-[#0F172A]">${tot}</span></div>
          <div class="p-2 rounded-lg bg-emerald-50 border border-emerald-200"><span class="text-[10px] text-emerald-700 block">Present</span><span class="font-code font-bold text-emerald-700">${pres}</span></div>
          <div class="p-2 rounded-lg bg-rose-50 border border-rose-200"><span class="text-[10px] text-rose-700 block">Absent</span><span class="font-code font-bold text-rose-700">${abs}</span></div>
          <div class="p-2 rounded-lg bg-blue-50 border border-blue-200"><span class="text-[10px] text-[#2563EB] block">Rate</span><span class="font-code font-bold text-[#2563EB]">${pct}%</span></div>
        `;

        tableHost.innerHTML = currentRows.length ? currentRows.map((r) => {
          const st = localDraft[r.studentId] || r.status;
          return `
            <div class="p-2.5 flex items-center justify-between gap-2 bg-white">
              <div class="min-w-0">
                <div class="font-semibold text-[#0F172A] truncate">${esc(r.name)}</div>
                <div class="font-code text-[10px] text-slate-500">${esc(r.regNo)} • ${esc(r.className || 'N/A')} ${r.section ? '• ' + esc(r.section) : ''}</div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" data-da-set="${esc(r.studentId)}" data-da-val="PRESENT" class="px-2.5 py-1 rounded-lg font-code text-[10px] font-semibold border transition-colors ${st === 'PRESENT' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'}">PRESENT</button>
                <button type="button" data-da-set="${esc(r.studentId)}" data-da-val="ABSENT" class="px-2.5 py-1 rounded-lg font-code text-[10px] font-semibold border transition-colors ${st === 'ABSENT' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-rose-50'}">ABSENT</button>
              </div>
            </div>
          `;
        }).join('') : '<p class="p-6 text-center text-slate-400">No students match the selected class/section.</p>';

        tableHost.querySelectorAll('[data-da-set]').forEach((b) => {
          b.addEventListener('click', () => {
            localDraft[b.dataset.daSet] = b.dataset.daVal;
            renderSheet();
          });
        });
      };

      const fetchSheet = async () => {
        const qs = new URLSearchParams({
          date: curDate,
          className: curClass,
          section: curSection,
          status: curStatus,
          search: curSearch,
        });
        const res = await fetch(`/api/academic/attendance?${qs.toString()}&_t=${Date.now()}`, {
          headers: { 'X-Auth-Token': token },
          cache: 'no-store',
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.ok) return showToast(d.error || 'Failed to load attendance sheet.', 'error');
        currentRows = d.rows || [];
        localDraft = {};
        const clsSel = host.querySelector('#daClassSel');
        const secSel = host.querySelector('#daSecSel');
        clsSel.innerHTML = (d.classes || ['ALL']).map((c) => `<option value="${esc(c)}" ${c === curClass ? 'selected' : ''}>${esc(c === 'ALL' ? 'All Classes' : c)}</option>`).join('');
        secSel.innerHTML = (d.sections || ['ALL']).map((s) => `<option value="${esc(s)}" ${s === curSection ? 'selected' : ''}>${esc(s === 'ALL' ? 'All Sections' : s)}</option>`).join('');
        renderSheet();
      };

      host.querySelector('#daDateInp').addEventListener('change', (e) => { curDate = e.target.value; fetchSheet(); });
      host.querySelector('#daClassSel').addEventListener('change', (e) => { curClass = e.target.value; fetchSheet(); });
      host.querySelector('#daSecSel').addEventListener('change', (e) => { curSection = e.target.value; fetchSheet(); });
      host.querySelector('#daStatSel').addEventListener('change', (e) => { curStatus = e.target.value; fetchSheet(); });
      let daSearchTimer = null;
      host.querySelector('#daSearchInp').addEventListener('input', (e) => {
        curSearch = e.target.value;
        clearTimeout(daSearchTimer);
        daSearchTimer = setTimeout(() => fetchSheet(), 250);
      });

      host.querySelector('#daAllPresBtn').addEventListener('click', () => {
        currentRows.forEach((r) => { localDraft[r.studentId] = 'PRESENT'; });
        renderSheet();
      });
      host.querySelector('#daAllAbsBtn').addEventListener('click', () => {
        currentRows.forEach((r) => { localDraft[r.studentId] = 'ABSENT'; });
        renderSheet();
      });

      host.querySelector('#daSaveBtn').addEventListener('click', async (e) => {
        const entries = currentRows
          .map((r) => ({ studentId: r.studentId, status: localDraft[r.studentId] || (r.status === 'NOT_MARKED' ? '' : r.status) }))
          .filter((x) => x.status === 'PRESENT' || x.status === 'ABSENT');
        if (!entries.length) return showToast('Mark at least one student PRESENT or ABSENT before saving.', 'warning');
        if (!window.confirm(`Save official daily attendance for ${entries.length} student(s) on ${curDate}?`)) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Saving...';
        const res = await fetch('/api/academic/attendance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Auth-Token': token },
          body: JSON.stringify({ date: curDate, entries }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.ok) {
          btn.disabled = false;
          btn.textContent = 'Save Attendance';
          return showToast(d.error || 'Failed to save attendance.', 'error');
        }
        showToast(`Daily attendance saved for ${d.updatedCount} student(s)!`, 'success');
        closeModal();
        loadOverview();
      });

      fetchSheet();
    }, 'max-w-3xl');
  });

  container.querySelector('#openEnterMarksBtn')?.addEventListener('click', () => {
    const list = overviewData?.students || [];
    if (!list.length) return showToast('No students available in your scope.', 'warning');
    const classes = ['ALL', ...new Set(list.map((s) => s.department).filter(Boolean))];
    openModal(`
      <div class="p-6 space-y-4">
        <div class="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 class="font-headline font-bold text-base text-[#0F172A]">Enter / Edit Examination Marks</h3>
          <button type="button" data-close-modal class="text-slate-400"><span class="material-symbols-outlined">close</span></button>
        </div>
        <form id="marksForm" class="space-y-3 text-xs">
          <div class="grid grid-cols-2 gap-2">
            <select id="mkClassSel" class="glass-input px-2.5 py-2">
              ${classes.map((c) => `<option value="${esc(c)}">${esc(c === 'ALL' ? 'All Classes' : c)}</option>`).join('')}
            </select>
            <select id="mkStu" class="glass-input px-2.5 py-2"></select>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <input id="mkSubj" type="text" required placeholder="Subject" class="glass-input px-3 py-2" />
            <select id="mkType" class="glass-input px-3 py-2">
              <option value="Internal Assessment 1">Internal Assessment 1</option>
              <option value="Internal Assessment 2">Internal Assessment 2</option>
              <option value="Model Examination">Model Examination</option>
              <option value="Assignment Marks">Assignment Marks</option>
              <option value="Practical Marks">Practical Marks</option>
              <option value="Semester Exam">Semester Exam</option>
            </select>
          </div>
          <input id="mkExamTitle" type="text" required value="Internal Assessment 1" placeholder="Exam Title" class="glass-input w-full px-3 py-2" />
          <div class="grid grid-cols-2 gap-2">
            <input id="mkObt" type="number" min="0" required placeholder="Marks Obtained" class="glass-input px-3 py-2 font-code" />
            <input id="mkMax" type="number" min="1" value="100" required placeholder="Max Marks" class="glass-input px-3 py-2 font-code" />
          </div>
          <button type="submit" class="w-full py-2.5 rounded-xl bg-[#2563EB] text-white font-semibold">Save Official Marks</button>
        </form>
      </div>
    `, { maxWidth: 'max-w-md' }, (host) => {
      const populateStudents = () => {
        const cls = host.querySelector('#mkClassSel').value;
        const filtered = list.filter((s) => cls === 'ALL' || s.department === cls);
        host.querySelector('#mkStu').innerHTML = filtered.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.regNo)})</option>`).join('');
      };
      populateStudents();
      host.querySelector('#mkClassSel').addEventListener('change', populateStudents);
      host.querySelector('#mkType').addEventListener('change', (ev) => {
        host.querySelector('#mkExamTitle').value = ev.target.value;
      });
      host.querySelector('#marksForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await fetch('/api/academic/marks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Auth-Token': token },
          body: JSON.stringify({
            studentId: host.querySelector('#mkStu').value,
            subject: host.querySelector('#mkSubj').value.trim(),
            examType: host.querySelector('#mkType').value,
            examTitle: host.querySelector('#mkExamTitle').value.trim(),
            marksObtained: Number(host.querySelector('#mkObt').value),
            maxMarks: Number(host.querySelector('#mkMax').value),
          }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.ok) return showToast(d.error || 'Failed to save marks.', 'error');
        showToast('Marks saved & audited!', 'success');
        closeModal();
        loadOverview();
      });
    });
  });

  container.querySelector('#genClassAiBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const orig = btn.innerHTML;
    btn.textContent = 'Analyzing...';
    try {
      const res = await fetch('/api/academic/ai-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Token': token },
        body: JSON.stringify({ scope: 'class', targetId: 'ALL' }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) return showToast(d.error || 'AI analysis failed.', 'error');
      const host = container.querySelector('#classAiReportHost');
      if (host) host.textContent = d.report.reportText;
      showToast('Class AI report generated!', 'success');
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  });

  await loadOverview();
}

function cleanMarkdownDisplay(text) {
  return String(text || '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

function toneBadgeCls(toneOrStatus) {
  const s = String(toneOrStatus || '').toLowerCase();
  if (s === 'green' || s.includes('good') || s === 'low') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (s === 'red' || s.includes('critical') || s === 'high') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (s === 'orange' || s.includes('need') || s.includes('attention') || s === 'medium') return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-blue-50 text-blue-700 border-blue-200';
}

function renderStructuredStudentReport(report, p) {
  if (!report) {
    return `<div class="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">Click <strong>"Generate My Analysis"</strong> to create your 10-section university academic assessment report based on your live Supabase records.</div>`;
  }
  const d = report.reportData;
  const snap = report.profileSnapshot || {};
  const genDate = report.createdAt ? new Date(report.createdAt).toLocaleString('en-IN') : new Date().toLocaleString('en-IN');

  if (!d || typeof d !== 'object') {
    return `
      <div class="space-y-3">
        <div class="text-[11px] text-slate-500">Generated on ${esc(genDate)}</div>
        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">${esc(cleanMarkdownDisplay(report.reportText))}</div>
      </div>
    `;
  }

  const workingDays = Number(snap.workingDays ?? p.workingDays ?? 0);
  const attPct = workingDays > 0 ? Number(snap.attendancePercentage ?? p.attendancePercentage ?? 0) : null;
  const asgTotal = Number(snap.assignmentsTotal ?? p.assignmentStats?.total ?? 0);
  const asgComp = Number(snap.assignmentsCompleted ?? p.assignmentStats?.completed ?? 0);
  const asgPct = asgTotal > 0 ? Math.round((asgComp / asgTotal) * 100) : null;
  const intAvg = snap.internalAverage ?? p.internalAverage ?? null;
  const examAvg = snap.overallPerformance ?? p.overallPerformance ?? null;
  const cb = snap.categoryBreakdown || p.categoryBreakdown || {};

  const ov = d.studentOverview || {};
  const op = d.overallPerformance || {};
  const strengths = Array.isArray(d.strengths) ? d.strengths : [];
  const painPoints = Array.isArray(d.painPoints) ? d.painPoints : [];
  const subjects = Array.isArray(d.subjectAnalysis) ? d.subjectAnalysis : [];
  const att = d.attendanceAnalysis || {};
  const asg = d.assignmentAnalysis || {};
  const ex = d.examAnalysis || {};
  const plan = d.improvementPlan || {};
  const rec = d.finalRecommendations || {};

  return `
    <div class="space-y-5 text-xs">
      <!-- 1. Student Overview -->
      <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <h4 class="font-headline text-sm font-bold text-[#1E1B4B]">1. Student Overview</h4>
          <span class="px-2.5 py-0.5 rounded-full border font-semibold text-[11px] ${toneBadgeCls(ov.statusTone || ov.overallStatus)}">${esc(ov.overallStatus || 'Assessment Ready')}</span>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <div><span class="text-slate-400 block text-[10px]">Student Name</span><strong class="text-[#1E1B4B]">${esc(p.student?.name || snap.name || '—')}</strong></div>
          <div><span class="text-slate-400 block text-[10px]">Register Number</span><strong class="text-[#1E1B4B]">${esc(p.student?.regNo || snap.regNo || '—')}</strong></div>
          <div><span class="text-slate-400 block text-[10px]">Department &amp; Year</span><strong class="text-[#1E1B4B]">${esc(p.student?.department || snap.department || '—')} · ${esc(p.student?.year || snap.year || '—')}</strong></div>
        </div>
        <div class="text-[11px] text-slate-600 flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-slate-200/70">
          <span>${esc(cleanMarkdownDisplay(ov.summaryLine || ''))}</span>
          <span class="text-slate-400">Generated: ${esc(genDate)}</span>
        </div>
      </div>

      <!-- 2. Overall Academic Performance -->
      <div class="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h4 class="font-headline text-sm font-bold text-[#1E1B4B]">2. Overall Academic Performance</h4>
          ${op.statusLabel ? `<span class="px-2 py-0.5 rounded-full border text-[11px] font-semibold ${toneBadgeCls(op.statusTone)}">${esc(op.statusLabel)}</span>` : ''}
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
            <span class="text-[10px] text-slate-500 block">Attendance</span>
            <strong class="text-sm text-[#1E1B4B]">${attPct !== null ? `${attPct}%` : 'Not marked'}</strong>
            <div class="h-1.5 rounded-full bg-slate-200 mt-1.5 overflow-hidden"><div class="h-full bg-[#2563EB] progress-smooth" style="width:${attPct ?? 0}%"></div></div>
          </div>
          <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
            <span class="text-[10px] text-slate-500 block">Assignments</span>
            <strong class="text-sm text-[#1E1B4B]">${asgPct !== null ? `${asgPct}%` : 'None'}</strong>
            <div class="h-1.5 rounded-full bg-slate-200 mt-1.5 overflow-hidden"><div class="h-full bg-emerald-500 progress-smooth" style="width:${asgPct ?? 0}%"></div></div>
          </div>
          <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
            <span class="text-[10px] text-slate-500 block">Internal Avg</span>
            <strong class="text-sm text-[#1E1B4B]">${intAvg !== null ? `${intAvg}%` : 'No marks'}</strong>
            <div class="h-1.5 rounded-full bg-slate-200 mt-1.5 overflow-hidden"><div class="h-full bg-[#4F46E5] progress-smooth" style="width:${intAvg ?? 0}%"></div></div>
          </div>
          <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
            <span class="text-[10px] text-slate-500 block">Exam Average</span>
            <strong class="text-sm text-[#1E1B4B]">${examAvg !== null ? `${examAvg}%` : 'No marks'}</strong>
            <div class="h-1.5 rounded-full bg-slate-200 mt-1.5 overflow-hidden"><div class="h-full bg-[#7C3AED] progress-smooth" style="width:${examAvg ?? 0}%"></div></div>
          </div>
        </div>
        <p class="text-slate-700 leading-relaxed">${esc(cleanMarkdownDisplay(op.summary || ''))}</p>
        ${op.consistency ? `<p class="text-[11px] text-slate-500"><strong>Consistency:</strong> ${esc(cleanMarkdownDisplay(op.consistency))}</p>` : ''}
      </div>

      <!-- 3. Academic Strengths -->
      <div class="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2.5">
        <h4 class="font-headline text-sm font-bold text-emerald-900">3. Academic Strengths</h4>
        ${strengths.length ? strengths.map((s) => `
          <div class="p-3 rounded-lg bg-white border border-emerald-200/80 space-y-1">
            <div class="font-semibold text-emerald-900">${esc(cleanMarkdownDisplay(s.title))}</div>
            <p class="text-slate-700">${esc(cleanMarkdownDisplay(s.explanation))}</p>
            ${s.evidence ? `<p class="text-[11px] text-emerald-700"><strong>Evidence:</strong> ${esc(cleanMarkdownDisplay(s.evidence))}</p>` : ''}
            ${s.impact ? `<p class="text-[11px] text-slate-500"><strong>Positive Impact:</strong> ${esc(cleanMarkdownDisplay(s.impact))}</p>` : ''}
          </div>
        `).join('') : '<p class="text-slate-600">Insufficient recorded data to establish verified strengths yet.</p>'}
      </div>

      <!-- 4. IMPORTANT PAIN POINTS (Weaknesses & Pain Points) -->
      <div class="p-4 rounded-xl bg-rose-50/70 border-2 border-rose-200 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <h4 class="font-headline text-sm font-bold text-rose-900 flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[18px] text-rose-600">report</span>
            <span>4. Important Pain Points &amp; Weaknesses</span>
          </h4>
        </div>
        ${painPoints.length ? painPoints.map((pp) => `
          <div class="p-3 rounded-lg bg-white border border-rose-200 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <strong class="text-rose-950">${esc(cleanMarkdownDisplay(pp.title))}</strong>
              <span class="px-2 py-0.5 rounded-full border text-[10px] font-semibold ${toneBadgeCls(pp.priority)}">${esc(pp.priority || 'Medium')} Priority</span>
            </div>
            <p class="text-slate-700"><strong>What is wrong:</strong> ${esc(cleanMarkdownDisplay(pp.whatIsWrong))}</p>
            ${pp.evidence ? `<p class="text-[11px] text-slate-600"><strong>Supporting Evidence:</strong> ${esc(cleanMarkdownDisplay(pp.evidence))}</p>` : ''}
            ${pp.whyItMatters ? `<p class="text-[11px] text-slate-600"><strong>Why it matters:</strong> ${esc(cleanMarkdownDisplay(pp.whyItMatters))}</p>` : ''}
            ${pp.consequence ? `<p class="text-[11px] text-rose-700"><strong>Possible Consequence:</strong> ${esc(cleanMarkdownDisplay(pp.consequence))}</p>` : ''}
          </div>
        `).join('') : '<p class="text-slate-600">No critical academic pain points detected from current records.</p>'}
      </div>

      <!-- 5. Subject-Wise Analysis -->
      <div class="p-4 rounded-xl bg-white border border-slate-200 space-y-2.5">
        <h4 class="font-headline text-sm font-bold text-[#1E1B4B]">5. Subject-Wise Analysis</h4>
        ${subjects.length ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${subjects.map((sub) => `
              <div class="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <strong class="text-[#1E1B4B]">${esc(cleanMarkdownDisplay(sub.subject))}</strong>
                  <span class="px-2 py-0.5 rounded-full border text-[10px] font-semibold ${toneBadgeCls(sub.statusTone || sub.status)}">${esc(sub.status || 'Insufficient Data')}</span>
                </div>
                <div class="text-[11px] text-[#4F46E5] font-semibold">${esc(cleanMarkdownDisplay(sub.marksDisplay || 'Insufficient Data'))}</div>
                ${sub.strengths ? `<p class="text-[11px] text-slate-600"><strong>Strengths:</strong> ${esc(cleanMarkdownDisplay(sub.strengths))}</p>` : ''}
                ${sub.weaknesses ? `<p class="text-[11px] text-slate-600"><strong>Weaknesses:</strong> ${esc(cleanMarkdownDisplay(sub.weaknesses))}</p>` : ''}
                ${sub.suggestion ? `<p class="text-[11px] text-slate-700"><strong>Suggestion:</strong> ${esc(cleanMarkdownDisplay(sub.suggestion))}</p>` : ''}
              </div>
            `).join('')}
          </div>
        ` : '<p class="text-slate-500">Insufficient Data — no subject-wise marks have been recorded yet.</p>'}
      </div>

      <!-- 6. Attendance & 7. Assignment Analysis -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="p-4 rounded-xl bg-white border border-slate-200 space-y-2">
          <h4 class="font-headline text-sm font-bold text-[#1E1B4B]">6. Attendance Analysis</h4>
          <p class="text-[11px] text-slate-600">Present: <strong>${snap.presentDays ?? p.presentDays ?? 0}</strong> · Absent: <strong>${snap.absentDays ?? p.absentDays ?? 0}</strong> · Working: <strong>${workingDays}</strong></p>
          ${att.consistency ? `<p class="text-slate-700"><strong>Consistency:</strong> ${esc(cleanMarkdownDisplay(att.consistency))}</p>` : ''}
          ${att.concerns ? `<p class="text-slate-700"><strong>Concerns:</strong> ${esc(cleanMarkdownDisplay(att.concerns))}</p>` : ''}
          ${att.target ? `<p class="text-[11px] text-[#2563EB] font-semibold">Target: ${esc(cleanMarkdownDisplay(att.target))}</p>` : ''}
        </div>
        <div class="p-4 rounded-xl bg-white border border-slate-200 space-y-2">
          <h4 class="font-headline text-sm font-bold text-[#1E1B4B]">7. Assignment &amp; Coursework</h4>
          <p class="text-[11px] text-slate-600">Total: <strong>${asgTotal}</strong> · Completed: <strong>${asgComp}</strong> · Pending: <strong>${snap.assignmentsPending ?? 0}</strong> · Overdue: <strong class="text-rose-600">${snap.assignmentsOverdue ?? 0}</strong></p>
          ${asg.priorities ? `<p class="text-slate-700"><strong>Priorities:</strong> ${esc(cleanMarkdownDisplay(asg.priorities))}</p>` : ''}
          ${asg.schedule ? `<p class="text-slate-700"><strong>Recommended Schedule:</strong> ${esc(cleanMarkdownDisplay(asg.schedule))}</p>` : ''}
        </div>
      </div>

      <!-- 8. Examination & Internal Assessment Analysis -->
      <div class="p-4 rounded-xl bg-white border border-slate-200 space-y-2">
        <h4 class="font-headline text-sm font-bold text-[#1E1B4B]">8. Examination &amp; Internal Assessment Analysis</h4>
        <div class="grid grid-cols-5 gap-1.5 text-center text-[10px]">
          <div class="p-2 rounded bg-slate-50"><span class="text-slate-500 block">Int 1</span><strong>${cb.internal1 ?? '—'}</strong></div>
          <div class="p-2 rounded bg-slate-50"><span class="text-slate-500 block">Int 2</span><strong>${cb.internal2 ?? '—'}</strong></div>
          <div class="p-2 rounded bg-slate-50"><span class="text-slate-500 block">Model</span><strong>${cb.modelExam ?? '—'}</strong></div>
          <div class="p-2 rounded bg-slate-50"><span class="text-slate-500 block">Assign</span><strong>${cb.assignmentMarks ?? '—'}</strong></div>
          <div class="p-2 rounded bg-slate-50"><span class="text-slate-500 block">Pract</span><strong>${cb.practicalMarks ?? '—'}</strong></div>
        </div>
        ${ex.readiness ? `<p class="text-slate-700"><strong>Readiness:</strong> ${esc(cleanMarkdownDisplay(ex.readiness))}</p>` : ''}
        ${ex.summary ? `<p class="text-slate-600">${esc(cleanMarkdownDisplay(ex.summary))}</p>` : ''}
      </div>

      <!-- 9. RECOMMENDED ACTION PLAN (Personalized Improvement Plan) -->
      <div class="p-4 rounded-xl bg-blue-50/70 border-2 border-blue-200 space-y-3">
        <h4 class="font-headline text-sm font-bold text-[#1E3A8A]">9. Recommended Action Plan</h4>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          ${[
            { key: 'today', label: 'TODAY' },
            { key: 'thisWeek', label: 'THIS WEEK' },
            { key: 'thisMonth', label: 'THIS MONTH' },
          ].map(({ key, label }) => {
            const items = Array.isArray(plan[key]) ? plan[key] : [];
            return `
              <div class="p-3 rounded-lg bg-white border border-blue-200/80 space-y-2">
                <div class="text-[11px] font-bold text-[#2563EB] tracking-wide">${label}</div>
                ${items.length ? items.map((it) => `
                  <div class="text-[11px] border-t border-slate-100 pt-1.5 first:border-0 first:pt-0">
                    <div class="font-semibold text-[#1E1B4B]">${esc(cleanMarkdownDisplay(it.action))}</div>
                    <div class="text-slate-500">Expected: ${esc(cleanMarkdownDisplay(it.expectedResult))}</div>
                  </div>
                `).join('') : '<p class="text-[11px] text-slate-400">No immediate items.</p>'}
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- 10. Final Academic Recommendations -->
      <div class="p-4 rounded-xl bg-white border border-slate-200 space-y-2.5">
        <h4 class="font-headline text-sm font-bold text-[#1E1B4B]">10. Final Academic Recommendations</h4>
        ${Array.isArray(rec.topPriorities) && rec.topPriorities.length ? `
          <div>
            <div class="text-[11px] font-semibold text-slate-500 mb-1">Top Priorities</div>
            <ul class="list-disc pl-4 space-y-0.5 text-slate-700">
              ${rec.topPriorities.slice(0, 5).map((item) => `<li>${esc(cleanMarkdownDisplay(item))}</li>`).join('')}
            </ul>
          </div>
        ` : ''}
        ${Array.isArray(rec.studyHabits) && rec.studyHabits.length ? `
          <div>
            <div class="text-[11px] font-semibold text-slate-500 mb-1">Recommended Study Habits</div>
            <ul class="list-disc pl-4 space-y-0.5 text-slate-700">
              ${rec.studyHabits.map((item) => `<li>${esc(cleanMarkdownDisplay(item))}</li>`).join('')}
            </ul>
          </div>
        ` : ''}
        ${rec.finalAssessment ? `<p class="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium">${esc(cleanMarkdownDisplay(rec.finalAssessment))}</p>` : ''}
      </div>
    </div>
  `;
}

export async function renderStudentPersonalAnalytics(container) {
  const token = store.getSession()?.token || '';
  container.innerHTML = `
    <div class="theme-student min-h-screen">
      <div class="student-shell student-shell-frame pb-28 min-h-screen">
        <header class="sticky top-0 z-40 bg-white/90 backdrop-blur-xl border-b border-indigo-100 px-5 py-3.5 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <a href="#student/home" class="btn-3d w-9 h-9 rounded-full bg-indigo-50/70 border border-indigo-100 flex items-center justify-center text-[#4F46E5]">
              <span class="material-symbols-outlined text-[20px]">arrow_back</span>
            </a>
            <div>
              <h1 class="font-headline text-lg font-bold text-[#1E1B4B]">My Academic Progress</h1>
              <p class="text-[11px] font-code text-[#4F46E5]">Personal Attendance, Marks &amp; AI Insights</p>
            </div>
          </div>
        </header>
        <main id="stuAcadMain" class="px-5 pt-5 space-y-5 animate-enter">
          <div class="student-card p-8 text-center text-xs text-slate-500">Loading your personal academic records...</div>
        </main>
      </div>
      ${renderStudentBottomNav('student/analytics')}
    </div>
  `;

  const mainEl = container.querySelector('#stuAcadMain');
  if (store.isAdminPreviewMode()) {
    mainEl.innerHTML = `
      <div class="student-card p-6 space-y-3 text-center">
        <span class="material-symbols-outlined text-amber-500 text-[32px]">visibility</span>
        <h2 class="font-headline text-base font-bold text-[#1E1B4B]">Admin Preview Mode (Read-Only)</h2>
        <p class="text-xs text-slate-600 max-w-md mx-auto">Personal Student Analytics is scoped to an individual student session. Use <strong>Academic Analytics</strong> in the Admin Console to inspect class and student performance.</p>
        <div>
          <a href="#admin/analytics" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] text-white text-xs font-semibold">Open Admin Academic Analytics</a>
        </div>
      </div>
    `;
    return;
  }
  if (!token) {
    window.location.hash = '#auth';
    return;
  }
  try {
    const d = await store.getAcademicMe();
    if (!d || !d.ok) {
      mainEl.innerHTML = `<div class="student-card p-6 text-xs text-rose-600">${esc(d?.error || 'Please sign in as a student to view your academic dashboard.')}</div>`;
      return;
    }
    const p = d.profile;
    const latestRep = (p.aiReports || [])[0];

    mainEl.innerHTML = `
      <section class="student-card p-4 flex items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="w-12 h-12 rounded-2xl bg-[#2563EB] text-white font-headline font-bold flex items-center justify-center text-base">${esc(p.student.initials)}</div>
          <div>
            <h2 class="font-headline text-base font-bold text-[#1E1B4B]">${esc(p.student.name)}</h2>
            <p class="font-code text-xs text-slate-500">${esc(p.student.regNo)} • ${esc(p.student.department || 'CSE')}</p>
          </div>
        </div>
        ${p.lastUpdatedAt ? `<span class="font-code text-[10px] text-slate-400">Updated: ${new Date(p.lastUpdatedAt).toLocaleDateString('en-IN')}</span>` : ''}
      </section>

      ${p.lowAttendanceWarning ? `
        <div class="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <span class="material-symbols-outlined text-[18px]">warning</span>
          <span><strong>Low Attendance Warning:</strong> Your attendance (${p.attendancePercentage}%) is below the minimum ${p.minAttendanceWarning || 75}% requirement.</span>
        </div>
      ` : ''}

      <section class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
        <div class="student-card p-3.5 flex flex-col items-center justify-center gap-1.5">
          <span class="text-[11px] text-slate-500 block">Attendance (${p.presentDays || 0}/${p.workingDays || 0})</span>
          ${renderLiquidAttendanceCircle(p.attendancePercentage || 0, 60)}
        </div>
        <div class="student-card p-3.5"><span class="text-[11px] text-slate-500 block">Overall Marks</span><span class="font-code text-xl font-bold text-emerald-600">${p.overallPerformance !== null ? p.overallPerformance + '%' : 'N/A'}</span></div>
        <div class="student-card p-3.5"><span class="text-[11px] text-slate-500 block">Total Marks</span><span class="font-code text-xl font-bold text-[#7C3AED]">${p.totalMaxMarks > 0 ? `${p.totalMarksObtained}/${p.totalMaxMarks}` : 'N/A'}</span></div>
        <div class="student-card p-3.5"><span class="text-[11px] text-slate-500 block">Assignments</span><span class="font-code text-xl font-bold text-amber-600">${p.assignmentStats.completed}/${p.assignmentStats.total}</span></div>
      </section>

      <section class="student-card p-4 space-y-2.5">
        <h3 class="font-headline text-sm font-bold text-[#1E1B4B]">Assessment &amp; Examination Breakdown</h3>
        <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs">
          <div class="p-2.5 rounded-xl bg-slate-50"><span class="text-[10px] text-slate-500 block">Internal 1</span><span class="font-code font-bold text-[#1E1B4B]">${p.categoryBreakdown?.internal1 !== null && p.categoryBreakdown?.internal1 !== undefined ? p.categoryBreakdown.internal1 + '%' : 'N/A'}</span></div>
          <div class="p-2.5 rounded-xl bg-slate-50"><span class="text-[10px] text-slate-500 block">Internal 2</span><span class="font-code font-bold text-[#1E1B4B]">${p.categoryBreakdown?.internal2 !== null && p.categoryBreakdown?.internal2 !== undefined ? p.categoryBreakdown.internal2 + '%' : 'N/A'}</span></div>
          <div class="p-2.5 rounded-xl bg-slate-50"><span class="text-[10px] text-slate-500 block">Model Exam</span><span class="font-code font-bold text-[#1E1B4B]">${p.categoryBreakdown?.modelExam !== null && p.categoryBreakdown?.modelExam !== undefined ? p.categoryBreakdown.modelExam + '%' : 'N/A'}</span></div>
          <div class="p-2.5 rounded-xl bg-slate-50"><span class="text-[10px] text-slate-500 block">Assignments</span><span class="font-code font-bold text-[#1E1B4B]">${p.categoryBreakdown?.assignmentMarks !== null && p.categoryBreakdown?.assignmentMarks !== undefined ? p.categoryBreakdown.assignmentMarks + '%' : 'N/A'}</span></div>
          <div class="p-2.5 rounded-xl bg-slate-50"><span class="text-[10px] text-slate-500 block">Practical</span><span class="font-code font-bold text-[#1E1B4B]">${p.categoryBreakdown?.practicalMarks !== null && p.categoryBreakdown?.practicalMarks !== undefined ? p.categoryBreakdown.practicalMarks + '%' : 'N/A'}</span></div>
        </div>
      </section>

      <section class="student-card p-4 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h3 class="font-headline text-sm font-bold text-[#1E1B4B]">Today's Attendance</h3>
            <p class="font-code text-xs text-slate-500">${esc(p.todayAttendance?.date || '')} • ${esc(p.student.department || '')} ${p.student.section ? '• ' + esc(p.student.section) : ''}</p>
          </div>
          <span class="px-3 py-1 rounded-full font-code text-xs font-bold border ${p.todayAttendance?.status === 'PRESENT' ? 'bg-emerald-100 text-emerald-700 border-emerald-200' : p.todayAttendance?.status === 'ABSENT' ? 'bg-rose-100 text-rose-700 border-rose-200' : 'bg-slate-100 text-slate-600 border-slate-200'}">
            ${p.todayAttendance?.status === 'NOT_YET_MARKED' ? 'NOT YET MARKED' : esc(p.todayAttendance?.status || 'NOT YET MARKED')}
          </span>
        </div>
        ${p.todayAttendance?.status === 'NOT_YET_MARKED' ? `<p class="text-xs text-slate-500">Today's attendance has not been published yet.</p>` : ''}
      </section>

      <section class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="student-card p-4 space-y-2.5">
          <h3 class="font-headline text-sm font-bold text-[#1E1B4B]">Subject-Wise Marks</h3>
          ${renderBarChart(p.subjectMarks, 'subject', 'percentage', '#2563EB', 'No subject marks recorded yet.')}
        </div>
        <div class="student-card p-4 space-y-2.5">
          <h3 class="font-headline text-sm font-bold text-[#1E1B4B]">Examination Progress</h3>
          ${renderBarChart(p.examComparison, 'examTitle', 'percentage', '#7C3AED', 'No examination results recorded yet.')}
        </div>
      </section>

      <section class="student-card p-4 space-y-2.5">
        <h3 class="font-headline text-sm font-bold text-[#1E1B4B]">Daily Attendance History (${p.presentDays || 0} Present • ${p.absentDays || 0} Absent • ${p.workingDays || 0} Working Days)</h3>
        <div class="max-h-52 overflow-y-auto space-y-1.5 text-xs">
          ${p.attendanceHistory.length ? p.attendanceHistory.map((r) => `
            <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
              <span class="font-code">${esc(r.date)}</span>
              <span class="px-2 py-0.5 rounded-full font-code text-[10px] font-semibold ${r.status === 'PRESENT' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">${esc(r.status)}</span>
            </div>
          `).join('') : '<p class="text-slate-400">No daily attendance records published yet.</p>'}
        </div>
      </section>

      <section class="student-card p-4 space-y-2.5">
        <h3 class="font-headline text-sm font-bold text-[#1E1B4B]">My Examination Marks History</h3>
        <div class="overflow-x-auto rounded-xl border border-slate-200 text-xs">
          ${p.marksHistory && p.marksHistory.length ? `
            <table class="w-full text-left border-collapse">
              <thead><tr class="bg-slate-50 border-b border-slate-200 font-code text-[10px] uppercase text-slate-500"><th class="p-2.5">Subject</th><th class="p-2.5">Exam Type</th><th class="p-2.5">Obtained</th><th class="p-2.5">Max</th></tr></thead>
              <tbody class="divide-y divide-slate-100">
                ${p.marksHistory.map((m) => `
                  <tr>
                    <td class="p-2.5 font-semibold text-[#1E1B4B]">${esc(m.subject)}</td>
                    <td class="p-2.5 font-code text-[#4F46E5]">${esc(m.examType || m.examTitle)}</td>
                    <td class="p-2.5 font-code font-bold">${m.marksObtained}</td>
                    <td class="p-2.5 font-code text-slate-500">${m.maxMarks}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          ` : '<p class="p-4 text-slate-400">No examination marks recorded yet.</p>'}
        </div>
      </section>

      <section class="student-card p-4 space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 class="font-headline text-sm font-bold text-[#1E1B4B] flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[#2563EB] text-[18px]">psychology</span>
              <span>My AI Academic Analysis</span>
            </h3>
            <p class="text-[11px] text-slate-500">University-grade 10-section assessment from your live Supabase records</p>
          </div>
          <button id="genMyAiBtn" type="button" class="px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors">
            <span class="material-symbols-outlined text-[16px]">auto_awesome</span>
            <span>${latestRep ? 'Regenerate Analysis' : 'Generate My Analysis'}</span>
          </button>
        </div>
        <div id="myAiReportBody">${renderStructuredStudentReport(latestRep, p)}</div>
      </section>
    `;

    mainEl.querySelector('#genMyAiBtn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const bodyEl = mainEl.querySelector('#myAiReportBody');
      btn.disabled = true;
      btn.innerHTML = `<span class="material-symbols-outlined text-[16px] animate-spin">progress_activity</span><span>Analyzing Records...</span>`;
      if (bodyEl) {
        bodyEl.innerHTML = `
          <div class="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-2 animate-pulse">
            <span class="material-symbols-outlined text-[#2563EB] text-[24px] animate-spin">progress_activity</span>
            <p class="text-xs font-semibold text-[#1E1B4B]">Generating your 10-section Academic Assessment Report...</p>
            <p class="text-[11px] text-slate-500">Analyzing attendance, marks, assignments, pain points &amp; personalized action plan</p>
          </div>
        `;
      }
      try {
        const r = await fetch('/api/academic/ai-analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Auth-Token': token },
          body: JSON.stringify({ scope: 'student' }),
        });
        const rep = await r.json().catch(() => ({}));
        if (!r.ok || !rep.ok) {
          showToast(rep.error || 'AI analysis failed.', 'error');
          if (bodyEl) bodyEl.innerHTML = renderStructuredStudentReport(latestRep, p);
        } else {
          if (bodyEl) bodyEl.innerHTML = renderStructuredStudentReport(rep.report, p);
          showToast('Your AI Academic Analysis is ready!', 'success');
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = `<span class="material-symbols-outlined text-[16px]">refresh</span><span>Regenerate Analysis</span>`;
      }
    });
  } catch {
    mainEl.innerHTML = '<div class="student-card p-6 text-xs text-rose-600">Unable to load academic dashboard.</div>';
  }
}
