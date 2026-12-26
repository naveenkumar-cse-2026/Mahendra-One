import { store } from './store.js';
import { runAiPrecheckGrader } from './ai-engine.js';
import {
  OFFICIAL_TIMETABLE_META,
  OFFICIAL_PERIOD_TIMINGS,
  OFFICIAL_COURSES,
  OFFICIAL_TIMETABLE_SLOTS,
  validateOfficialTimetable,
  getOfficialISTStatus,
} from './official-timetable.js';
import {
  esc,
  showToast,
  openModal,
  closeModal,
  renderStudentBottomNav,
  renderStudentSidebar,
  renderSyncPill,
  downloadTextFile,
  downloadDataUrl,
  downloadFromUrl,
  getDeadlineBadge,
  getDeadlineDetails,
  getPushStatus,
  enableWebPushNotifications,
  disableWebPushNotifications,
  sendTestWebPush,
  openNotificationsDrawer,
} from './ui.js';

let activeCameraStream = null;
let timetableLiveTimer = null;
let selectedTimetableDay = null; // null defaults to current IST day
let studentTimetableTab = 'daily'; // 'daily' | 'weekly' | 'stats'

export function cleanupStudentViews() {
  if (timetableLiveTimer) {
    clearInterval(timetableLiveTimer);
    timetableLiveTimer = null;
  }
  if (activeCameraStream) {
    activeCameraStream.getTracks().forEach((t) => t.stop());
    activeCameraStream = null;
  }
}

export function getISTDateInfo() {
  const now = new Date();
  const istFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
  const parts = istFormatter.formatToParts(now);
  const getPart = (type) => parts.find((p) => p.type === type)?.value || '';

  const weekdayShort = getPart('weekday'); // 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'
  const hour = parseInt(getPart('hour'), 10) || 0;
  const minute = parseInt(getPart('minute'), 10) || 0;
  const currentMinutes = hour * 60 + minute;
  const dateStr = `${getPart('weekday')}, ${getPart('month')} ${getPart('day')}, ${getPart('year')}`;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour > 12 ? hour - 12 : (hour === 0 ? 12 : hour);
  const timeStr = `${String(displayHour).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${ampm}`;

  return {
    day: weekdayShort,
    hour,
    minute,
    currentMinutes,
    dateStr,
    timeStr,
  };
}

export function parseSlotMinutes(slotStr) {
  if (!slotStr) return null;
  const normalized = slotStr.replace(/(\d+)\.(\d+)/g, '$1:$2').trim();
  const parts = normalized.split(/\s*-\s*/);
  if (parts.length < 2) return null;

  const parseSingle = (timePart) => {
    let t = timePart.trim().toUpperCase();
    let isPM = t.includes('PM');
    let isAM = t.includes('AM');
    t = t.replace(/[AP]M/gi, '').trim();
    const [hStr, mStr] = t.split(':');
    let h = parseInt(hStr, 10);
    const m = parseInt(mStr || '0', 10);
    if (isNaN(h)) return 0;
    if (!isPM && !isAM) {
      if (h >= 1 && h <= 6) isPM = true;
    }
    if (isPM && h < 12) h += 12;
    if (isAM && h === 12) h = 0;
    return h * 60 + m;
  };

  const start = parseSingle(parts[0]);
  const end = parseSingle(parts[1]);
  return { start, end };
}

function getStudentOrPrompt(container) {
  const student = store.getCurrentStudent();
  if (student) return student;
  const { settings } = store.state;
  container.innerHTML = `
    <div class="student-shell student-shell-frame min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-5">
      <div class="w-16 h-16 rounded-2xl bg-[#4A90E2]/10 border border-[#4A90E2]/30 text-[#4A90E2] flex items-center justify-center shadow-[0_0_25px_rgba(74,144,226,0.1)]">
        <span class="material-symbols-outlined text-[32px]">lock</span>
      </div>
      <div class="space-y-1.5">
        <h1 class="font-headline text-headline-sm text-[#172B4D]">Student Sign-In Required</h1>
        <p class="text-xs text-[#64748B]/70 max-w-xs mx-auto">
          Sign in with your student credentials registered by ${esc(settings.collegeName || 'your administrator')} to access the Student Portal.
        </p>
      </div>
      <div class="flex flex-col gap-2.5 w-full max-w-xs">
        <a href="#auth" class="w-full py-2.5 rounded-lg bg-gradient-to-r from-[#4A90E2] to-[#2563EB] text-white text-xs font-label shadow-[0_0_20px_rgba(74,144,226,0.2)]">
          Go to Student Login
        </a>
        <a href="#admin/login" class="w-full py-2.5 rounded-lg bg-[#F0F8FF] border border-[#4A90E2]/10 text-[#64748B] hover:text-[#172B4D] text-xs font-label">
          Administrator Login
        </a>
      </div>
    </div>
  `;
  return null;
}

/* =========================================================================
   LIVE CLASSROOM MODAL
   ========================================================================= */
function openLiveClassroomModal(classId) {
  const student = store.getCurrentStudent();
  if (!student) return;
  const cls = store.state.liveClasses.find((c) => c.id === classId);
  if (!cls) return;

  openModal(`
    <div class="rounded-2xl bg-white/92 border border-[#4A90E2]/30 shadow-[0_0_50px_rgba(74,144,226,0.15)] overflow-hidden">
      <div class="px-5 py-4 border-b border-glass-border bg-gradient-to-r from-[#EBF4FF] to-[#E6F4FF] flex items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <span class="px-2 py-0.5 rounded-full bg-success/20 border border-success/40 text-success font-code text-[10px] inline-flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full bg-success animate-pulse"></span> LIVE SESSION
            </span>
            <span class="font-code text-xs text-neon-purple">${esc(cls.code)} ${cls.room ? `• ${esc(cls.room)}` : ''}</span>
          </div>
          <h3 class="font-headline text-title-lg text-[#172B4D] mt-1">${esc(cls.title)}</h3>
          <p class="text-xs text-[#64748B]/70">${esc(cls.instructor || 'Faculty')} • ${esc(cls.timeRange || '')}</p>
        </div>
        <button type="button" data-close-modal class="w-8 h-8 rounded-full bg-[#F0F8FF] hover:bg-[#E6F4FF] text-[#64748B] flex items-center justify-center">
          <span class="material-symbols-outlined text-[18px]">close</span>
        </button>
      </div>

      <div class="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
        <div class="space-y-2">
          <h4 class="font-headline text-sm text-[#172B4D] flex items-center gap-1.5">
            <span class="material-symbols-outlined text-electric-violet text-[18px]">forum</span>
            Live Classroom Q&amp;A
          </h4>
          <div class="space-y-2 max-h-44 overflow-y-auto pr-1">
            ${(cls.qa || []).length === 0 ? `
              <p class="text-xs text-[#64748B]/60 p-3 rounded-lg bg-white/85 border border-glass-border">No questions posted yet. Ask a question below.</p>
            ` : (cls.qa || []).map((q) => `
              <div class="p-2.5 rounded-lg bg-[#F0F8FF] border border-[#4A90E2]/10 text-xs">
                <div class="flex items-center justify-between mb-0.5">
                  <span class="font-semibold text-[#172B4D]">${esc(q.author)} <span class="font-code text-[10px] text-neon-purple">${esc(q.regNo)}</span></span>
                  <span class="font-code text-[10px] text-[#64748B]/50">${esc(q.time)}</span>
                </div>
                <p class="text-[#64748B]/85">${esc(q.text)}</p>
              </div>
            `).join('')}
          </div>
          <form id="liveQaForm" class="flex items-center gap-2 pt-1">
            <input id="liveQaInput" type="text" required placeholder="Ask a live classroom question..." class="flex-1 px-3 py-2 rounded-lg bg-white/85 border border-glass-border text-[#172B4D] text-xs placeholder-[#64748B]/40 focus:border-[#4A90E2] outline-none" />
            <button type="submit" class="px-3.5 py-2 rounded-lg bg-gradient-to-r from-[#4A90E2] to-[#2563EB] text-white text-xs font-label flex items-center gap-1 border border-[#4A90E2]/35">
              <span class="material-symbols-outlined text-[15px]">send</span> Ask
            </button>
          </form>
        </div>
      </div>
    </div>
  `, (host) => {
    host.querySelector('#liveQaForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const txt = host.querySelector('#liveQaInput').value.trim();
      if (!txt) return;
      await store.postLiveQA(classId, student.name, student.regNo, txt);
      showToast('Question posted!', 'purple');
      openLiveClassroomModal(classId);
    });
  });
}

/* =========================================================================
   SCREEN 2: STUDENT HOME DASHBOARD
   ========================================================================= */
export function renderStudentHome(container) {
  const student = getStudentOrPrompt(container);
  if (!student) return;

  const { settings, assignments, notices, materials, liveClasses, timetable, timetableImage, events } = store.state;
  const pendingCount = assignments.filter((a) => a.status === 'Pending').length;
  const updatedTimeStr = store.state.updatedAt
    ? new Date(store.state.updatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : 'Just now';

  const visibleAsgs = (assignments || []).filter((a) => !a.targetClass || a.targetClass === 'ALL' || (student.department && a.targetClass.toLowerCase().includes(student.department.toLowerCase())));
  const visibleExams = (store.state.exams || []).filter((ex) => !ex.targetClass || ex.targetClass === 'ALL' || (student.department && ex.targetClass.toLowerCase().includes(student.department.toLowerCase())));
  const pendingList = visibleAsgs.filter((a) => a.status === 'Pending').map((a) => ({ a, dl: getDeadlineDetails(a, 'assignment') }));
  const overdueCount = pendingList.filter((x) => x.dl.isOverdue).length;
  const todayCount = pendingList.filter((x) => x.dl.isToday).length;

  container.innerHTML = `
    <div class="m1-student-home lg:flex">
      ${renderStudentSidebar('student/home', student)}

      <div class="flex-1 min-w-0 pb-24 lg:pb-12">
        <div class="max-w-[1040px] mx-auto px-4 sm:px-8 pt-6 sm:pt-8 space-y-6">
          <!-- Merged Plain Header + Next Class Line -->
          <header class="flex items-start justify-between gap-4 pb-5 border-b border-[#E4E4EA]">
            <div class="min-w-0">
              <div class="flex items-center gap-2 text-[12px] text-[#5F6170] m1-tabular">
                <span>${esc(student.regNo)}</span>
                ${student.department ? `<span>·</span><span class="truncate">${esc(student.department)}</span>` : ''}
                <span>·</span>
                <span id="heroDayDateText">${esc(OFFICIAL_TIMETABLE_META.className)}</span>
              </div>
              <h1 class="text-[24px] leading-[32px] font-semibold text-[#18181F] tracking-[-0.02em] mt-1 truncate">Hi, ${esc(student.name)}</h1>
              <p id="heroPeriodSummaryText" class="text-[14px] leading-[20px] text-[#5F6170] mt-1 m1-tabular"></p>
            </div>

            <div class="flex items-center gap-2.5 shrink-0">
              <span class="hidden sm:inline text-[12px] text-[#5F6170] m1-tabular">Updated ${esc(updatedTimeStr)}</span>
              <button id="notifBellBtn" type="button" aria-label="Notifications" class="m1-control w-9 h-9 bg-white border border-[#E4E4EA] flex items-center justify-center text-[#18181F] hover:bg-[#F3F4F6] relative transition-colors">
                <span class="material-symbols-outlined text-[19px]">notifications</span>
                ${notices.length > 0 ? `<span class="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#4F46E5]"></span>` : ''}
              </button>
            </div>
          </header>

          <!-- Main 2-Column Workspace (Desktop) / Single Column (Mobile) -->
          <div class="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-6 items-start">
            <!-- Left Column: Day Timeline / Timetable -->
            <section id="timetableDynamicSection" class="m1-panel p-5 space-y-4 order-2 lg:order-1"></section>

            <!-- Right Column: Deadlines, Attendance & Marks, Quick Links -->
            <div class="space-y-5 order-1 lg:order-2">
              <!-- Deadlines with Filter Tabs -->
              <section id="smartDeadlinesDash" class="m1-panel overflow-hidden">
                <div class="px-4 pt-4 pb-3 border-b border-[#E4E4EA] flex items-center justify-between gap-2">
                  <h2 class="text-[17px] leading-[24px] font-semibold text-[#18181F]">Due${overdueCount > 0 ? ` <span class="text-[12px] font-medium text-rose-600 m1-tabular">(${overdueCount} late)</span>` : ''}</h2>
                  <a href="#student/assignments" class="text-[12px] font-medium text-[#4F46E5] hover:underline">View all</a>
                </div>
                <div class="px-4 pt-2 border-b border-[#E4E4EA] flex items-center gap-4 text-[12px] font-medium overflow-x-auto no-scrollbar">
                  <button type="button" data-dl-filter="all" class="pb-2 border-b-2 border-[#4F46E5] text-[#18181F] whitespace-nowrap">All (${pendingList.length})</button>
                  <button type="button" data-dl-filter="overdue" class="pb-2 border-b-2 border-transparent text-[#5F6170] hover:text-[#18181F] whitespace-nowrap">Overdue (${overdueCount})</button>
                  <button type="button" data-dl-filter="today" class="pb-2 border-b-2 border-transparent text-[#5F6170] hover:text-[#18181F] whitespace-nowrap">Today (${todayCount})</button>
                  <button type="button" data-dl-filter="exams" class="pb-2 border-b-2 border-transparent text-[#5F6170] hover:text-[#18181F] whitespace-nowrap">Exams (${visibleExams.length})</button>
                </div>
                <div id="deadlinesListHost" class="divide-y divide-[#E4E4EA]"></div>
              </section>

              <!-- Live Attendance & Marks Flat Panels -->
              <div id="studentLiveAcademicsHost" class="space-y-4">
                <div class="m1-panel p-4 text-[13px] text-[#5F6170]">Loading attendance &amp; marks…</div>
              </div>

              <!-- Compact Quick List -->
              <section class="m1-panel divide-y divide-[#E4E4EA] overflow-hidden">
                <a href="#student/vault" class="px-4 py-3 flex items-center justify-between text-[14px] hover:bg-[#FAFAFB] transition-colors">
                  <span class="flex items-center gap-2.5 font-medium text-[#18181F]"><span class="material-symbols-outlined text-[18px] text-[#5F6170]">menu_book</span>Study Vault</span>
                  <span class="text-[12px] text-[#5F6170] m1-tabular">${materials.length} files</span>
                </a>
                <a href="#student/assignments" class="px-4 py-3 flex items-center justify-between text-[14px] hover:bg-[#FAFAFB] transition-colors">
                  <span class="flex items-center gap-2.5 font-medium text-[#18181F]"><span class="material-symbols-outlined text-[18px] text-[#5F6170]">assignment</span>Assignments</span>
                  <span class="text-[12px] text-[#5F6170] m1-tabular">${pendingCount} due</span>
                </a>
                <a href="#student/assignments?tab=notices" class="px-4 py-3 flex items-center justify-between text-[14px] hover:bg-[#FAFAFB] transition-colors">
                  <span class="flex items-center gap-2.5 font-medium text-[#18181F]"><span class="material-symbols-outlined text-[18px] text-[#5F6170]">campaign</span>Notices</span>
                  <span class="text-[12px] text-[#5F6170] m1-tabular">${notices.length} alerts</span>
                </a>
                <a href="#student/analytics" class="px-4 py-3 flex items-center justify-between text-[14px] hover:bg-[#FAFAFB] transition-colors">
                  <span class="flex items-center gap-2.5 font-medium text-[#18181F]"><span class="material-symbols-outlined text-[18px] text-[#5F6170]">monitoring</span>My Academics</span>
                  <span class="text-[12px] text-[#4F46E5] font-medium">Full report</span>
                </a>
              </section>
            </div>
          </div>

          ${events.length > 0 ? `
            <section class="m1-panel overflow-hidden">
              <div class="px-5 py-3.5 border-b border-[#E4E4EA]">
                <h2 class="text-[17px] leading-[24px] font-semibold text-[#18181F]">Campus Events</h2>
              </div>
              <div class="divide-y divide-[#E4E4EA]">
                ${events.slice(0, 4).map((ev) => `
                  <div class="px-5 py-3 flex items-center justify-between gap-3">
                    <div class="min-w-0">
                      <h3 class="text-[14px] font-medium text-[#18181F] truncate">${esc(ev.title)}</h3>
                      ${ev.venue ? `<p class="text-[12px] text-[#5F6170]">${esc(ev.venue)}</p>` : ''}
                    </div>
                    <span class="text-[12px] text-[#5F6170] m1-tabular shrink-0">${esc(ev.date)}</span>
                  </div>
                `).join('')}
              </div>
            </section>
          ` : ''}
        </div>
      </div>

      ${renderStudentBottomNav('student/home')}
    </div>
  `;

  // Deadlines filter state & renderer
  let dlFilter = 'all';
  const dlHost = container.querySelector('#deadlinesListHost');
  function renderDeadlinesList() {
    if (!dlHost) return;
    if (dlFilter === 'exams') {
      dlHost.innerHTML = visibleExams.length === 0
        ? `<div class="p-4 text-[13px] text-[#5F6170]">No upcoming examinations scheduled.</div>`
        : visibleExams.slice(0, 5).map((ex) => {
            const dl = getDeadlineDetails(ex, 'exam');
            return `
              <div class="px-4 py-3 flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <div class="text-[14px] font-medium text-[#18181F] truncate">${esc(ex.title)}</div>
                  <div class="text-[12px] text-[#5F6170] m1-tabular">${esc(ex.courseCode || 'Exam')} · ${esc(dl.formattedDate)} ${ex.time ? '· ' + esc(ex.time) : ''}</div>
                </div>
                <span class="text-[12px] font-medium text-[#4F46E5] m1-tabular shrink-0">${esc(dl.remainingText)}</span>
              </div>
            `;
          }).join('');
      return;
    }
    const filtered = dlFilter === 'overdue'
      ? pendingList.filter((x) => x.dl.isOverdue)
      : dlFilter === 'today'
      ? pendingList.filter((x) => x.dl.isToday)
      : pendingList;
    dlHost.innerHTML = filtered.length === 0
      ? `<div class="p-4 text-[13px] text-[#5F6170]">No ${dlFilter === 'all' ? 'pending' : dlFilter} assignments.</div>`
      : filtered.slice(0, 5).map(({ a, dl }) => `
          <a href="#student/assignments" class="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAFAFB] transition-colors">
            <div class="min-w-0">
              <div class="text-[14px] font-medium text-[#18181F] truncate">${esc(a.title)}</div>
              <div class="text-[12px] text-[#5F6170] m1-tabular mt-0.5">${esc(a.course)} · Due ${esc(dl.formattedDate)}</div>
            </div>
            ${dl.isOverdue
              ? `<span class="px-2 py-0.5 rounded-[6px] bg-rose-50 text-rose-700 text-[11px] font-medium shrink-0">Overdue</span>`
              : `<span class="text-[12px] text-[#5F6170] m1-tabular shrink-0">${esc(dl.remainingText)}</span>`}
          </a>
        `).join('');
  }
  renderDeadlinesList();
  container.querySelectorAll('[data-dl-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dlFilter = btn.dataset.dlFilter;
      container.querySelectorAll('[data-dl-filter]').forEach((b) => {
        const active = b.dataset.dlFilter === dlFilter;
        b.className = `pb-2 border-b-2 whitespace-nowrap ${active ? 'border-[#4F46E5] text-[#18181F]' : 'border-transparent text-[#5F6170] hover:text-[#18181F]'}`;
      });
      renderDeadlinesList();
    });
  });

  // Attach live classroom join buttons
  container.querySelectorAll('[data-join-live]').forEach((btn) => {
    btn.addEventListener('click', () => openLiveClassroomModal(btn.dataset.joinLive));
  });

  // Live Attendance & Academic Performance Loader
  (async () => {
    const acadHost = container.querySelector('#studentLiveAcademicsHost');
    const tok = store.getSession()?.token || '';
    if (!acadHost || !tok) return;
    try {
      const data = await store.getAcademicMe();
      if (!data || !data.ok || !data.profile) {
        acadHost.innerHTML = `<div class="student-card p-4 text-xs text-slate-500">Unable to load live academic records right now.</div>`;
        return;
      }
      const p = data.profile;
      const workingDays = Number(p.workingDays || 0);
      const hasAttendance = workingDays > 0;
      const attPct = hasAttendance ? Math.max(0, Math.min(100, Number(p.attendancePercentage || 0))) : null;
      const hasMarks = Number(p.totalMaxMarks || 0) > 0;
      const todayStatus = p.todayAttendance?.status || 'NOT_YET_MARKED';

      acadHost.innerHTML = `
        ${hasAttendance && p.lowAttendanceWarning ? `
          <div class="m1-panel p-3.5 border-rose-200 bg-rose-50/70 text-[13px] text-rose-700 flex items-center gap-2">
            <span class="material-symbols-outlined text-[18px]">warning</span>
            <span><strong>Low attendance:</strong> <span class="m1-tabular">${attPct}%</span> is below ${p.minAttendanceWarning || 75}%.</span>
          </div>
        ` : ''}

        <!-- Flat Attendance Panel -->
        <section class="m1-panel p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-[17px] leading-[24px] font-semibold text-[#18181F]">Attendance</h2>
            <a href="#student/analytics" class="text-[12px] font-medium text-[#4F46E5] hover:underline">History</a>
          </div>
          <div class="flex items-baseline justify-between gap-3">
            <div class="text-[24px] leading-[32px] font-semibold text-[#18181F] m1-tabular">${hasAttendance ? `${attPct}%` : '—'}</div>
            <span class="text-[12px] font-medium ${todayStatus === 'PRESENT' ? 'text-emerald-700' : todayStatus === 'ABSENT' ? 'text-rose-700' : 'text-[#5F6170]'}">
              ${todayStatus === 'NOT_YET_MARKED' ? 'Not marked yet' : esc(todayStatus)}
            </span>
          </div>
          ${hasAttendance ? `
            <div class="pt-2 border-t border-[#E4E4EA] flex items-center justify-between text-[12px] text-[#5F6170] m1-tabular">
              <span>Working: <strong class="text-[#18181F]">${workingDays}</strong></span>
              <span>Present: <strong class="text-emerald-700">${p.presentDays || 0}</strong></span>
              <span>Absent: <strong class="text-rose-700">${p.absentDays || 0}</strong></span>
            </div>
          ` : `
            <p class="text-[12px] text-[#5F6170]">No working days recorded yet.</p>
          `}
        </section>

        <!-- Flat Marks Panel -->
        <section class="m1-panel p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-[17px] leading-[24px] font-semibold text-[#18181F]">Marks</h2>
            <a href="#student/analytics" class="text-[12px] font-medium text-[#4F46E5] hover:underline">Full report</a>
          </div>
          ${hasMarks ? `
            <div class="flex items-baseline justify-between gap-3">
              <div class="text-[24px] leading-[32px] font-semibold text-[#18181F] m1-tabular">${p.overallPerformance !== null ? p.overallPerformance + '%' : '—'}</div>
              <span class="text-[12px] text-[#5F6170] m1-tabular">${p.totalMarksObtained}/${p.totalMaxMarks}</span>
            </div>
          ` : `
            <p class="text-[13px] text-[#5F6170]">No examination marks recorded yet.</p>
          `}
        </section>
      `;
    } catch {
      acadHost.innerHTML = `<div class="student-card p-4 text-xs text-slate-500">Offline or unable to sync attendance &amp; marks.</div>`;
    }
  })();

  // Attach notification bell drawer (in-app notifications + notices + deadlines)
  container.querySelector('#notifBellBtn')?.addEventListener('click', () => {
    openNotificationsDrawer(store.getSession()?.token || '');
  });

  // Dynamic Official CSE 1-A Timetable Engine
  const daysOfWeek = OFFICIAL_TIMETABLE_META.workingDays;
  const validationSummary = validateOfficialTimetable();

  function openCourseFacultyModal(slot) {
    if (!slot) return;
    openModal(`
      <div class="rounded-2xl bg-white border border-indigo-100 shadow-xl overflow-hidden">
        <div class="px-5 py-4 border-b border-indigo-100 bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] text-white flex items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="px-2 py-0.5 rounded-full bg-white/20 font-code text-[11px] font-semibold">${esc(slot.shortName)}</span>
              ${slot.courseCode ? `<span class="font-code text-xs text-indigo-100">${esc(slot.courseCode)}</span>` : '<span class="font-code text-xs text-indigo-100">Library Session</span>'}
              <span class="px-2 py-0.5 rounded-full bg-white/15 font-code text-[10px]">${esc(slot.sessionType)}</span>
            </div>
            <h3 class="font-headline text-lg font-bold mt-1">${esc(slot.title)}</h3>
          </div>
          <button type="button" data-close-modal class="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
        <div class="p-5 space-y-4 text-xs">
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-slate-400 block">Schedule</span>
              <span class="font-code font-semibold text-[#1E1B4B] mt-0.5 block">${esc(OFFICIAL_TIMETABLE_META.dayLabels[slot.day] || slot.day)} • Period ${slot.period}</span>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-slate-400 block">Timing (IST)</span>
              <span class="font-code font-semibold text-[#1E1B4B] mt-0.5 block">${esc(slot.start)} – ${esc(slot.end)}</span>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-slate-400 block">Credits</span>
              <span class="font-code font-semibold text-[#4F46E5] mt-0.5 block">${slot.credits !== null && slot.credits !== undefined ? `${slot.credits} Credits` : 'Not specified'}</span>
            </div>
          </div>

          ${slot.room ? `
            <div class="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 flex items-center gap-2 text-[#1E1B4B]">
              <span class="material-symbols-outlined text-[#4F46E5] text-[18px]">meeting_room</span>
              <span>Laboratory / Venue: <strong class="font-code">${esc(slot.room)}</strong></span>
            </div>
          ` : ''}

          <div class="space-y-2">
            <h4 class="font-headline text-sm font-bold text-[#1E1B4B]">${slot.isTeam ? 'Faculty Team' : 'Assigned Faculty'}</h4>
            <div class="space-y-2">
              ${(slot.faculty || []).map((f) => `
                <div class="p-3 rounded-xl bg-white border border-indigo-100 flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5">
                    <div class="w-8 h-8 rounded-full bg-indigo-50 text-[#4F46E5] font-headline font-bold flex items-center justify-center text-xs">
                      ${esc(f.name.split(' ').slice(-1)[0]?.[0] || 'F')}
                    </div>
                    <div>
                      <div class="font-semibold text-[#1E1B4B]">${esc(f.name)}</div>
                      <div class="text-[11px] font-code text-slate-500">${esc(f.designation)}</div>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `);
  }

  function renderTimetableEngine() {
    const ist = getISTDateInfo();
    const isWeekend = ist.day === 'Sat' || ist.day === 'Sun';
    const activeDay = selectedTimetableDay || (isWeekend ? 'Mon' : ist.day);
    const isTodayActive = !isWeekend && activeDay.toLowerCase() === ist.day.toLowerCase();
    const istStatus = getOfficialISTStatus(OFFICIAL_TIMETABLE_SLOTS, ist);

    // Filter official periods strictly for active day
    const daySlots = OFFICIAL_TIMETABLE_SLOTS
      .filter((s) => s.day.toLowerCase() === activeDay.toLowerCase())
      .sort((a, b) => a.period - b.period);

    // Update Plain Header Next-Class Line (single source of truth)
    const heroDayDate = container.querySelector('#heroDayDateText');
    const heroSummary = container.querySelector('#heroPeriodSummaryText');
    if (heroDayDate) heroDayDate.textContent = `${ist.dateStr} · ${OFFICIAL_TIMETABLE_META.className}`;

    if (heroSummary) {
      if (istStatus.status === 'WEEKEND') {
        const monFirst = OFFICIAL_TIMETABLE_SLOTS.find((s) => s.day === 'Mon' && s.period === 1);
        heroSummary.textContent = monFirst
          ? `Next: ${monFirst.display} · Mon ${monFirst.start}`
          : 'Next class: Mon, 9:20 AM';
      } else if (istStatus.status === 'BEFORE_CLASSES') {
        const nxt = istStatus.nextPeriod;
        heroSummary.textContent = nxt
          ? `Next: ${nxt.display} · ${nxt.start} (in ${560 - ist.currentMinutes}m)`
          : 'Classes start at 9:20 AM';
      } else if (istStatus.status === 'LUNCH_BREAK') {
        heroSummary.textContent = `Lunch break · ${770 - ist.currentMinutes}m left`;
      } else if (istStatus.status === 'SHORT_BREAK') {
        heroSummary.textContent = `Short break · ${890 - ist.currentMinutes}m left`;
      } else if (istStatus.status === 'COMPLETED') {
        heroSummary.textContent = "Today's classes completed · Next class 9:20 AM";
      } else if (istStatus.currentPeriod) {
        const left = istStatus.currentPeriod.endMin - ist.currentMinutes;
        heroSummary.textContent = `Now: ${istStatus.currentPeriod.display} · ${left}m left${istStatus.nextPeriod ? ` · Next: ${istStatus.nextPeriod.display} (${istStatus.nextPeriod.start})` : ''}`;
      } else {
        heroSummary.textContent = `${OFFICIAL_TIMETABLE_META.department}`;
      }
    }

    const host = container.querySelector('#timetableDynamicSection');
    if (!host) return;

    // Underline View Switcher (Timeline | Weekly | Courses)
    const viewTabsHtml = `
      <div class="flex items-center gap-5 border-b border-[#E4E4EA] text-[13px] font-medium">
        <button type="button" data-tt-tab="daily" class="pb-2.5 border-b-2 transition-colors ${studentTimetableTab === 'daily' ? 'border-[#4F46E5] text-[#18181F]' : 'border-transparent text-[#5F6170] hover:text-[#18181F]'}">
          Timeline
        </button>
        <button type="button" data-tt-tab="weekly" class="pb-2.5 border-b-2 transition-colors ${studentTimetableTab === 'weekly' ? 'border-[#4F46E5] text-[#18181F]' : 'border-transparent text-[#5F6170] hover:text-[#18181F]'}">
          Weekly (Mon–Fri)
        </button>
        <button type="button" data-tt-tab="stats" class="pb-2.5 border-b-2 transition-colors ${studentTimetableTab === 'stats' ? 'border-[#4F46E5] text-[#18181F]' : 'border-transparent text-[#5F6170] hover:text-[#18181F]'}">
          Courses &amp; Credits
        </button>
      </div>
    `;

    // Single Day Selector (only ONE pill selected at a time)
    const dayPillsHtml = `
      <div class="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        ${daysOfWeek.map((d) => {
          const isSelected = activeDay.toLowerCase() === d.toLowerCase();
          const isTodayCol = !isWeekend && d.toLowerCase() === ist.day.toLowerCase();
          return `
            <button type="button" data-select-day="${d}" class="m1-control px-3 py-1.5 text-[12px] font-medium transition-colors shrink-0 ${
              isSelected
                ? 'bg-[#4F46E5] text-white'
                : 'bg-white border border-[#E4E4EA] text-[#5F6170] hover:text-[#18181F]'
            }">
              ${d}${isTodayCol ? ' (Today)' : ''}
            </button>
          `;
        }).join('')}
      </div>
    `;

    // Build merged consecutive timeline blocks per day (preserving breaks between blocks)
    const timelineBlocks = [];
    let currentGroup = null;
    for (const row of OFFICIAL_PERIOD_TIMINGS) {
      if (row.kind === 'BREAK') {
        if (currentGroup) {
          timelineBlocks.push({ kind: 'CLASS', ...currentGroup });
          currentGroup = null;
        }
        timelineBlocks.push({ kind: 'BREAK', ...row });
        continue;
      }
      const slot = daySlots.find((s) => s.period === row.period);
      if (!slot) continue;
      if (
        currentGroup &&
        currentGroup.shortName === slot.shortName &&
        currentGroup.sessionType === slot.sessionType
      ) {
        currentGroup.end = slot.end;
        currentGroup.endMin = slot.endMin;
        currentGroup.periods.push(slot.period);
        currentGroup.slots.push(slot);
      } else {
        if (currentGroup) timelineBlocks.push({ kind: 'CLASS', ...currentGroup });
        currentGroup = {
          id: slot.id,
          shortName: slot.shortName,
          display: slot.display,
          title: slot.title,
          sessionType: slot.sessionType,
          courseCode: slot.courseCode,
          room: slot.room,
          facultyText: slot.facultyText,
          start: slot.start,
          end: slot.end,
          startMin: slot.startMin,
          endMin: slot.endMin,
          periods: [slot.period],
          slots: [slot],
        };
      }
    }
    if (currentGroup) timelineBlocks.push({ kind: 'CLASS', ...currentGroup });

    const dailyTimelineHtml = `
      <div class="divide-y divide-[#E4E4EA] border-t border-[#E4E4EA]">
        ${timelineBlocks.map((blk) => {
          if (blk.kind === 'BREAK') {
            const isActiveBreak = isTodayActive && ist.currentMinutes >= blk.startMin && ist.currentMinutes < blk.endMin;
            return `
              <div class="py-2.5 flex items-center gap-4 text-[12px] ${isActiveBreak ? 'text-amber-700 font-medium' : 'text-[#5F6170]'}">
                <span class="w-[104px] shrink-0 m1-tabular">${esc(blk.start)} – ${esc(blk.end)}</span>
                <span>${esc(blk.label)}${isActiveBreak ? ' · Now' : ''}</span>
              </div>
            `;
          }
          const isLive = isTodayActive && blk.slots.some((s) => istStatus.currentPeriod?.id === s.id);
          const isDone = isTodayActive && ist.currentMinutes >= blk.endMin;
          const periodLabel = blk.periods.length > 1
            ? `Periods ${blk.periods[0]}–${blk.periods[blk.periods.length - 1]}`
            : `Period ${blk.periods[0]}`;
          return `
            <button type="button" data-open-course-slot="${esc(blk.id)}" class="w-full text-left py-3.5 flex items-start gap-4 hover:bg-[#FAFAFB] transition-colors ${isDone ? 'opacity-65' : ''}">
              <span class="w-[104px] shrink-0 text-[13px] font-medium m1-tabular ${isLive ? 'text-[#4F46E5]' : 'text-[#18181F]'}">${esc(blk.start)} – ${esc(blk.end)}</span>
              <div class="min-w-0 flex-1">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[14px] font-semibold text-[#18181F] truncate">${esc(blk.display)} — ${esc(blk.title)}</span>
                  ${isLive ? `<span class="text-[11px] font-medium text-emerald-700 shrink-0">Live</span>` : ''}
                </div>
                <div class="text-[12px] text-[#5F6170] mt-0.5 m1-tabular">
                  ${periodLabel}${blk.room ? ` · ${esc(blk.room)}` : ''}${blk.facultyText ? ` · ${esc(blk.facultyText)}` : ''}
                </div>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    `;

    // Full Weekly Grid (Mon–Fri × 7 Periods + Break Rows)
    const weeklyGridHtml = `
      <div class="student-card overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full min-w-[760px] text-left border-collapse text-xs">
            <thead>
              <tr class="bg-indigo-50/80 border-b border-indigo-100 font-code text-[11px] text-slate-600">
                <th class="p-3 w-36">Timing</th>
                ${daysOfWeek.map((d) => {
                  const isTodayCol = !isWeekend && d === ist.day;
                  return `<th class="p-3 text-center ${isTodayCol ? 'bg-[#4F46E5] text-white' : ''}">${OFFICIAL_TIMETABLE_META.dayLabels[d]} ${isTodayCol ? '(Today)' : ''}</th>`;
                }).join('')}
              </tr>
            </thead>
            <tbody class="divide-y divide-indigo-100/70">
              ${OFFICIAL_PERIOD_TIMINGS.map((row) => {
                if (row.kind === 'BREAK') {
                  return `
                    <tr class="bg-amber-50/70">
                      <td class="p-2.5 font-code text-[11px] font-semibold text-amber-900">${esc(row.start)} – ${esc(row.end)}</td>
                      <td colspan="5" class="p-2.5 text-center font-headline text-xs font-bold text-amber-900 tracking-wide">
                        ${esc(row.banner)}
                      </td>
                    </tr>
                  `;
                }
                return `
                  <tr>
                    <td class="p-2.5 bg-slate-50/80 font-code text-[11px] text-slate-600">
                      <div class="font-semibold text-[#1E1B4B]">Period ${row.period}</div>
                      <div class="text-[10px]">${esc(row.start)} – ${esc(row.end)}</div>
                    </td>
                    ${daysOfWeek.map((d) => {
                      const cell = OFFICIAL_TIMETABLE_SLOTS.find((s) => s.day === d && s.period === row.period);
                      const isTodayCol = !isWeekend && d === ist.day;
                      const isLiveCell = isTodayCol && istStatus.currentPeriod?.id === cell?.id;
                      const isLab = cell?.sessionType === 'LAB';
                      return `
                        <td class="p-1.5 align-top ${isTodayCol ? 'bg-indigo-50/35' : ''}">
                          ${cell ? `
                            <button type="button" data-open-course-slot="${esc(cell.id)}" class="w-full text-left p-2 rounded-lg border transition-all ${isLiveCell ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500' : isLab ? 'bg-purple-50/70 border-purple-200 hover:border-purple-400' : 'bg-white border-indigo-100 hover:border-indigo-300'}">
                              <div class="flex items-center justify-between gap-1">
                                <span class="font-headline font-bold text-[11px] text-[#1E1B4B]">${esc(cell.display)}</span>
                                ${isLab ? `<span class="font-code text-[9px] px-1 rounded bg-purple-100 text-[#7C3AED]">LAB</span>` : ''}
                              </div>
                              <span class="block text-[10px] text-slate-500 truncate mt-0.5">${esc(cell.courseCode || 'Library')}</span>
                            </button>
                          ` : ''}
                        </td>
                      `;
                    }).join('')}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    // Courses, Credits & Weekly Period Statistics
    const coursesStatsHtml = `
      <div class="student-card overflow-hidden">
        <div class="p-4 border-b border-indigo-100 bg-indigo-50/50 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="font-headline text-sm font-bold text-[#1E1B4B]">Official Courses, Faculty &amp; Credits</h3>
            <p class="text-[11px] text-slate-500">${esc(OFFICIAL_TIMETABLE_META.department)} • ${esc(OFFICIAL_TIMETABLE_META.className)} • Effective ${esc(OFFICIAL_TIMETABLE_META.effectiveDate)}</p>
          </div>
          <span class="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-code text-[11px] font-semibold">
            ${validationSummary.totalPeriods} / ${validationSummary.expectedTotalPeriods} Weekly Periods
          </span>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[600px] text-left border-collapse text-xs">
            <thead>
              <tr class="bg-slate-50 border-b border-slate-200 font-code text-[10px] uppercase text-slate-500">
                <th class="p-3">Code</th>
                <th class="p-3">Subject</th>
                <th class="p-3">Faculty</th>
                <th class="p-3 text-center">Credits</th>
                <th class="p-3 text-center">Periods / Wk</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${validationSummary.courseValidation.map((c) => `
                <tr class="hover:bg-indigo-50/30">
                  <td class="p-3 font-code text-[#4F46E5] font-semibold">${esc(c.courseCode || '—')}</td>
                  <td class="p-3">
                    <div class="font-semibold text-[#1E1B4B]">${esc(c.title)}</div>
                    <div class="font-code text-[10px] text-slate-500">${esc(c.shortName)}</div>
                  </td>
                  <td class="p-3 text-slate-700">${c.faculty.map((f) => `${esc(f.name)} (${esc(f.designation)})`).join('<br/>')}</td>
                  <td class="p-3 text-center font-code">${c.credits !== null ? c.credits : 'Not specified'}</td>
                  <td class="p-3 text-center font-code font-bold text-[#1E1B4B]">${c.actualPeriods}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    host.innerHTML = `
      <div class="flex items-center justify-between flex-wrap gap-2">
        <h2 class="text-[17px] leading-[24px] font-semibold text-[#18181F]">Timetable</h2>
        <span class="text-[12px] text-[#5F6170] m1-tabular">${esc(OFFICIAL_TIMETABLE_META.academicYear)} (${esc(OFFICIAL_TIMETABLE_META.semester)})</span>
      </div>

      ${viewTabsHtml}
      ${studentTimetableTab === 'daily' ? `${dayPillsHtml}${dailyTimelineHtml}` : ''}
      ${studentTimetableTab === 'weekly' ? weeklyGridHtml : ''}
      ${studentTimetableTab === 'stats' ? coursesStatsHtml : ''}
    `;

    host.querySelectorAll('[data-tt-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        studentTimetableTab = btn.dataset.ttTab;
        renderTimetableEngine();
      });
    });

    host.querySelectorAll('[data-select-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.selectDay;
        selectedTimetableDay = d === 'today' ? null : d;
        renderTimetableEngine();
      });
    });

    host.querySelectorAll('[data-open-course-slot]').forEach((el) => {
      el.addEventListener('click', () => {
        const slot = OFFICIAL_TIMETABLE_SLOTS.find((s) => s.id === el.dataset.openCourseSlot);
        if (slot) openCourseFacultyModal(slot);
      });
    });
  }

  // Initial render of timetable engine
  renderTimetableEngine();

  // Periodic real-time update every 15 seconds without full page reload
  if (timetableLiveTimer) clearInterval(timetableLiveTimer);
  timetableLiveTimer = setInterval(() => {
    renderTimetableEngine();
  }, 15000);
}

// AI Tutor feature removed per specification

// Scan & Solve feature removed per specification

/* =========================================================================
   SCREEN 5: STUDY MATERIALS VAULT (100% REAL ADMIN UPLOADS ONLY)
   ========================================================================= */
let vaultFilter = 'ALL';
let vaultSearch = '';

export function renderStudyVault(container) {
  const { materials } = store.state;
  const courses = [...new Set(materials.map((m) => m.course).filter(Boolean))];
  if (vaultFilter !== 'ALL' && !courses.includes(vaultFilter)) vaultFilter = 'ALL';

  const filtered = materials.filter((m) => {
    const matchCourse = vaultFilter === 'ALL' || m.course === vaultFilter;
    const q = vaultSearch.toLowerCase();
    const matchQ = !q || (m.title || '').toLowerCase().includes(q) || (m.courseTag || '').toLowerCase().includes(q) || (m.author || '').toLowerCase().includes(q);
    return matchCourse && matchQ;
  });

  const iconFor = (type) => {
    if (type === 'image') return { icon: 'image', cls: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400', tag: 'text-emerald-400' };
    if (type === 'slides') return { icon: 'slideshow', cls: 'bg-electric-violet/20 border-electric-violet/40 text-electric-violet', tag: 'text-electric-violet' };
    if (type === 'code') return { icon: 'code', cls: 'bg-amber-500/20 border-amber-500/40 text-amber-400', tag: 'text-amber-400' };
    if (type === 'doc') return { icon: 'description', cls: 'bg-sky-500/20 border-sky-500/40 text-sky-400', tag: 'text-sky-400' };
    return { icon: 'picture_as_pdf', cls: 'bg-neon-purple/20 border-[#4A90E2]/25 text-neon-purple', tag: 'text-neon-purple' };
  };

  container.innerHTML = `
    <div class="theme-student min-h-screen">
      <div class="student-shell student-shell-frame pb-28 min-h-screen">
        <header class="sticky top-0 z-40 bg-white/90 backdrop-blur-xl border-b border-indigo-100 px-5 py-3.5 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <a href="#student/home" class="btn-3d w-9 h-9 rounded-full bg-indigo-50/70 border border-indigo-100 flex items-center justify-center text-[#4F46E5] hover:bg-indigo-100">
              <span class="material-symbols-outlined text-[20px]">arrow_back</span>
            </a>
            <div>
              <h1 class="font-headline text-lg font-bold text-[#1E1B4B]">Study Materials Vault</h1>
              <p class="text-[11px] font-code text-[#4F46E5]">Uploaded Faculty Notes &amp; Documents</p>
            </div>
          </div>
          <span class="font-code text-xs px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[#4F46E5] font-semibold">${materials.length}</span>
        </header>

        <main class="px-5 pt-5 space-y-5 animate-enter">
          <div class="space-y-3">
            <div class="relative flex items-center">
              <span class="material-symbols-outlined absolute left-3.5 text-slate-400 text-[18px]">search</span>
              <input id="vaultSearchInput" type="text" value="${esc(vaultSearch)}" placeholder="Search uploaded notes, PDFs, images..." class="glass-input w-full pl-10 pr-4 py-2.5 text-xs placeholder-slate-400" />
            </div>

            ${courses.length > 0 ? `
              <div class="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                <button type="button" data-vault-filter="ALL" class="btn-3d px-3.5 py-1.5 rounded-full text-xs font-label whitespace-nowrap ${vaultFilter === 'ALL' ? 'bg-gradient-to-r from-[#2563EB] to-[#4F46E5] text-white shadow-xs' : 'bg-white text-slate-600 border border-indigo-100'}">
                  All (${materials.length})
                </button>
                ${courses.map((c) => `
                  <button type="button" data-vault-filter="${esc(c)}" class="btn-3d px-3.5 py-1.5 rounded-full text-xs font-label whitespace-nowrap ${vaultFilter === c ? 'bg-gradient-to-r from-[#2563EB] to-[#4F46E5] text-white shadow-xs' : 'bg-white text-slate-600 border border-indigo-100'}">
                    ${esc(c)}
                  </button>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <section class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            ${materials.length === 0 ? `
              <div class="md:col-span-2 student-card p-10 border-dashed text-center space-y-2">
                <span class="material-symbols-outlined text-slate-300 text-[34px]">folder_open</span>
                <h3 class="font-headline text-sm font-semibold text-[#1E1B4B]">No Study Materials Yet</h3>
                <p class="text-xs text-slate-500">Materials uploaded by your administrator will appear here automatically.</p>
              </div>
            ` : filtered.length === 0 ? `
              <div class="md:col-span-2 student-card p-8 text-center text-xs text-slate-500">
                No study materials match your search.
              </div>
            ` : filtered.map((m) => {
              const st = iconFor(m.type);
              return `
                <article data-open-mat="${esc(m.id)}" class="student-card card-3d p-4 flex items-start justify-between gap-3 group cursor-pointer">
                  <div class="flex items-start gap-3 min-w-0">
                    <div class="w-10 h-10 rounded-xl ${st.cls} border flex items-center justify-center flex-shrink-0">
                      <span class="material-symbols-outlined text-[22px]">${st.icon}</span>
                    </div>
                    <div class="min-w-0">
                      <span class="font-code text-[11px] ${st.tag} uppercase block truncate">${esc(m.courseTag)}</span>
                      <h4 class="font-headline text-sm font-semibold text-[#1E1B4B] mt-0.5 break-words">${esc(m.title)}</h4>
                      <p class="text-[11px] text-slate-500 mt-0.5">${esc(m.meta || m.author)}</p>
                    </div>
                  </div>
                  <button type="button" data-download-mat="${esc(m.id)}" class="btn-3d p-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-[#4F46E5] flex-shrink-0" title="Download">
                    <span class="material-symbols-outlined text-[20px]">download</span>
                  </button>
                </article>
              `;
            }).join('')}
          </section>
        </main>

        ${renderStudentBottomNav('student/vault')}
      </div>
    </div>
  `;

  container.querySelector('#vaultSearchInput').addEventListener('input', (e) => {
    vaultSearch = e.target.value;
    renderStudyVault(container);
    const inp = container.querySelector('#vaultSearchInput');
    inp.focus();
    inp.setSelectionRange(vaultSearch.length, vaultSearch.length);
  });

  container.querySelectorAll('[data-vault-filter]').forEach((btn) => {
    btn.addEventListener('click', () => { vaultFilter = btn.dataset.vaultFilter; renderStudyVault(container); });
  });

  container.querySelectorAll('[data-download-mat]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const mat = materials.find((x) => x.id === btn.dataset.downloadMat);
      if (!mat) return;
      showToast(`Downloading "${mat.fileName || mat.title}"...`, 'info');
      try {
        if (mat.fileUrl) {
          await downloadFromUrl(mat.fileUrl, mat.fileName || `${mat.title}.${mat.type || 'pdf'}`);
        } else if (mat.fileDataUrl) {
          downloadDataUrl(mat.fileName || `${mat.title}.${mat.type || 'pdf'}`, mat.fileDataUrl);
        } else {
          downloadTextFile(`${mat.title.replace(/[^a-z0-9]+/gi, '_')}.txt`, `${mat.title}\n${mat.courseTag}\n\n${mat.summary || ''}\n`);
        }
        showToast(`Downloaded "${mat.fileName || mat.title}"`, 'success');
      } catch (err) {
        showToast('Download failed. Please try again.', 'error');
      }
    });
  });

  container.querySelectorAll('[data-open-mat]').forEach((card) => {
    card.addEventListener('click', () => {
      const mat = materials.find((x) => x.id === card.dataset.openMat);
      if (!mat) return;
      openModal(`
        <div class="rounded-2xl bg-white/92 border border-[#4A90E2]/30 overflow-hidden">
          <div class="px-5 py-4 border-b border-glass-border flex items-center justify-between bg-[#E6F4FF]/60">
            <div>
              <span class="font-code text-[11px] text-neon-purple uppercase">${esc(mat.courseTag)}</span>
              <h3 class="font-headline text-title-lg text-[#172B4D] mt-0.5">${esc(mat.title)}</h3>
            </div>
            <button data-close-modal class="text-[#64748B] hover:text-[#172B4D]"><span class="material-symbols-outlined">close</span></button>
          </div>
          <div class="p-5 space-y-4">
            ${mat.type === 'image' && mat.fileDataUrl ? `<img loading="lazy" decoding="async" src="${mat.fileDataUrl}" alt="${esc(mat.title)}" class="w-full max-h-80 object-contain rounded-lg bg-[#E6F4FF] border border-glass-border" />` : ''}
            ${mat.summary ? `<div class="p-4 rounded-xl bg-white/85 border border-glass-border text-xs text-[#172B4D] whitespace-pre-wrap">${esc(mat.summary)}</div>` : ''}
            <div class="flex items-center gap-2">
              <button id="modalDlMatBtn" type="button" class="flex-1 py-2.5 rounded-lg bg-gradient-to-r from-[#4A90E2] to-[#2563EB] text-white text-xs font-label flex items-center justify-center gap-1.5">
                <span class="material-symbols-outlined text-[16px]">download</span> Download File
              </button>
            </div>
          </div>
        </div>
      `, (host) => {
        host.querySelector('#modalDlMatBtn')?.addEventListener('click', async () => {
          showToast(`Downloading "${mat.fileName || mat.title}"...`, 'info');
          try {
            if (mat.fileUrl) {
              await downloadFromUrl(mat.fileUrl, mat.fileName || `${mat.title}.${mat.type || 'pdf'}`);
            } else if (mat.fileDataUrl) {
              downloadDataUrl(mat.fileName || `${mat.title}.${mat.type || 'pdf'}`, mat.fileDataUrl);
            } else {
              downloadTextFile(`${mat.title.replace(/[^a-z0-9]+/gi, '_')}.txt`, `${mat.title}\n\n${mat.summary || ''}\n`);
            }
            showToast(`Downloaded "${mat.fileName || mat.title}"`, 'success');
          } catch {
            showToast('Download failed. Please try again.', 'error');
          }
        });
      });
    });
  });
}

/* =========================================================================
   SCREEN 6: ASSIGNMENTS & NOTICES
   ========================================================================= */
export function renderAssignmentsNotices(container, queryParams = {}) {
  const { assignments, notices } = store.state;
  const activeTab = queryParams.tab === 'notices' ? 'notices' : 'assignments';
  const pending = assignments.filter((a) => a.status === 'Pending');

  container.innerHTML = `
    <div class="theme-student min-h-screen">
      <div class="student-shell student-shell-frame pb-28 min-h-screen">
        <header class="sticky top-0 z-40 bg-white/90 backdrop-blur-xl border-b border-indigo-100 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <a href="#student/home" class="btn-3d w-9 h-9 rounded-full bg-indigo-50/70 border border-indigo-100 flex items-center justify-center text-[#4F46E5] hover:bg-indigo-100 shrink-0">
              <span class="material-symbols-outlined text-[20px]">arrow_back</span>
            </a>
            <h1 class="font-headline text-base font-bold text-[#1E1B4B]">Assignments &amp; Notices</h1>
          </div>
          <div class="flex items-center gap-1 p-1 rounded-full bg-indigo-50 border border-indigo-100 shrink-0">
            <button id="assignTabBtn" type="button" class="btn-3d px-3 py-1 rounded-full text-xs font-label ${activeTab === 'assignments' ? 'bg-gradient-to-r from-[#2563EB] to-[#4F46E5] text-white font-semibold shadow-xs' : 'text-slate-600'}">Assignments (${assignments.length})</button>
            <button id="noticeTabBtn" type="button" class="btn-3d px-3 py-1 rounded-full text-xs font-label ${activeTab === 'notices' ? 'bg-gradient-to-r from-[#2563EB] to-[#4F46E5] text-white font-semibold shadow-xs' : 'text-slate-600'}">Notices (${notices.length})</button>
          </div>
        </header>

        <main class="px-5 pt-5 space-y-5 animate-enter">
          <div id="assignmentsSection" class="${activeTab === 'assignments' ? '' : 'hidden'} space-y-4">
            ${assignments.length === 0 ? `
              <div class="student-card p-10 border-dashed text-center space-y-2">
                <span class="material-symbols-outlined text-slate-300 text-[34px]">assignment</span>
                <h3 class="font-headline text-sm font-semibold text-[#1E1B4B]">No Assignments Posted</h3>
                <p class="text-xs text-slate-500">Assignments posted by your administrator will appear here.</p>
              </div>
            ` : `
              ${pending.length > 0 ? `
                <div class="p-4 rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50/60 border border-amber-200 flex items-center justify-between">
                  <div class="flex items-center gap-3">
                    <div class="w-10 h-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center border border-amber-200">
                      <span class="material-symbols-outlined text-[22px]">timer</span>
                    </div>
                    <div>
                      <h3 class="font-headline text-sm font-semibold text-[#1E1B4B]">${pending.length} Pending Submission${pending.length > 1 ? 's' : ''}</h3>
                      <p class="text-[11px] text-slate-600">${esc(pending[0].title)}</p>
                    </div>
                  </div>
                </div>
              ` : ''}

              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                ${assignments.map((a) => {
                  const dl = getDeadlineDetails(a, 'assignment');
                  return a.status === 'Pending' ? `
                  <article class="student-card card-3d p-4 space-y-3">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="font-code text-[11px] text-[#4F46E5] font-semibold">${esc(a.course)}</span>
                          ${a.priority ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-code text-[10px]">${esc(a.priority)}</span>` : ''}
                        </div>
                        <h4 class="font-headline text-base font-bold text-[#1E1B4B] mt-0.5">${esc(a.title)}</h4>
                        ${a.teacherName ? `<p class="text-[11px] text-slate-500">Faculty: ${esc(a.teacherName)}</p>` : ''}
                        <p class="text-xs text-slate-500 mt-1">${esc(a.description)}</p>
                        <div class="mt-2 text-[11px] font-code space-y-0.5">
                          <div class="text-slate-600">Due Date: ${esc(dl.formattedDate)} ${dl.formattedTime ? '• ' + esc(dl.formattedTime) : ''}</div>
                          <div class="font-semibold ${dl.isOverdue ? 'text-rose-600' : 'text-[#2563EB]'}">Remaining: ${esc(dl.remainingText)}</div>
                        </div>
                      </div>
                      <span class="px-2.5 py-0.5 rounded-full font-code text-[10px] font-semibold border shrink-0 ${dl.badgeTone}">${esc(dl.statusText)}</span>
                    </div>
                    <div class="flex items-center gap-2 pt-1">
                      ${a.attachmentUrl ? `<a href="${esc(a.attachmentUrl)}" target="_blank" rel="noopener" class="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">Attachment</a>` : ''}
                      <button type="button" data-upload-asg="${esc(a.id)}" class="btn-3d flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#4F46E5] text-white text-xs font-label font-semibold flex items-center justify-center gap-1.5 shadow-sm">
                        <span class="material-symbols-outlined text-[16px]">upload_file</span>
                        <span>Upload Solution</span>
                      </button>
                    </div>
                  </article>
                ` : `
                  <article class="student-card card-3d p-4 space-y-2">
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <span class="font-code text-[11px] text-[#7C3AED] font-semibold">${esc(a.course)}</span>
                        <h4 class="font-headline text-base font-bold text-[#1E1B4B] mt-0.5">${esc(a.title)}</h4>
                      </div>
                      <span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-code text-[11px] border border-emerald-200 shrink-0">Graded: ${a.score}/${a.points}</span>
                    </div>
                    ${a.feedback ? `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600"><strong class="text-[#1E1B4B]">Feedback:</strong> ${esc(a.feedback)}</div>` : ''}
                  </article>
                `; }).join('')}
              </div>
            `}

            ${(store.state.exams || []).length > 0 ? `
              <div class="pt-4 space-y-2.5">
                <h3 class="font-headline text-sm font-bold text-[#1E1B4B] flex items-center gap-1.5">
                  <span class="material-symbols-outlined text-[18px] text-[#7C3AED]">quiz</span>
                  <span>Upcoming Examinations &amp; Smart Countdowns</span>
                </h3>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                  ${(store.state.exams || []).map((ex) => {
                    const dl = getDeadlineDetails(ex, 'exam');
                    return `
                      <div class="student-card p-3.5 flex items-center justify-between gap-3">
                        <div class="min-w-0">
                          <p class="font-code text-[10px] text-[#4F46E5] font-semibold">${esc(ex.courseCode || ex.course || ex.subject || 'Exam')}</p>
                          <h4 class="font-headline text-sm font-bold text-[#1E1B4B] truncate">${esc(ex.title || ex.subject || 'Examination')}</h4>
                          <p class="text-[11px] font-code text-slate-500 mt-0.5">${esc(dl.formattedDate)} ${ex.time ? '• ' + esc(ex.time) : ''}${ex.venue ? ' • ' + esc(ex.venue) : ''}</p>
                          <p class="text-[11px] font-code font-semibold ${dl.isOverdue ? 'text-rose-600' : 'text-[#7C3AED]'} mt-0.5">${esc(dl.remainingText)}</p>
                        </div>
                        <span class="px-2.5 py-1 rounded-full font-code text-[11px] font-semibold border shrink-0 ${dl.badgeTone}">${esc(dl.statusText)}</span>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : ''}
          </div>

          <div id="noticesSection" class="${activeTab === 'notices' ? '' : 'hidden'} space-y-4">
            ${notices.length === 0 ? `
              <div class="student-card p-10 border-dashed text-center space-y-2">
                <span class="material-symbols-outlined text-slate-300 text-[34px]">campaign</span>
                <h3 class="font-headline text-sm font-semibold text-[#1E1B4B]">No Notices Yet</h3>
                <p class="text-xs text-slate-500">Official college announcements will appear here.</p>
              </div>
            ` : `
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                ${notices.map((n) => `
                  <article class="student-card card-3d p-4 space-y-2">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-code text-[11px] px-2.5 py-0.5 rounded-full border text-[#4F46E5] bg-indigo-50 border-indigo-200 font-semibold">${esc(n.category)}</span>
                      <span class="font-code text-[11px] text-slate-400">${esc(n.timeLabel)}</span>
                    </div>
                    <h4 class="font-headline text-base font-bold text-[#1E1B4B]">${esc(n.title)}</h4>
                    <p class="text-xs text-slate-600 leading-relaxed">${esc(n.body)}</p>
                    ${n.hasAttachment ? `
                      <button type="button" data-dl-notice="${esc(n.id)}" class="btn-3d px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-[#4F46E5] font-medium flex items-center gap-1">
                        <span class="material-symbols-outlined text-sm">download</span> Download Circular
                      </button>
                    ` : ''}
                  </article>
                `).join('')}
              </div>
            `}
          </div>
        </main>

        ${renderStudentBottomNav('student/assignments')}
      </div>
    </div>
  `;

  container.querySelector('#assignTabBtn').addEventListener('click', () => { window.location.hash = '#student/assignments'; });
  container.querySelector('#noticeTabBtn').addEventListener('click', () => { window.location.hash = '#student/assignments?tab=notices'; });

  container.querySelectorAll('[data-dl-notice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const n = notices.find((x) => x.id === btn.dataset.dlNotice);
      if (n) downloadTextFile(`${n.title.replace(/[^a-z0-9]+/gi, '_')}.txt`, `${n.category}\n${n.title}\n\n${n.body}\n`);
    });
  });

  container.querySelectorAll('[data-upload-asg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const asg = assignments.find((x) => x.id === btn.dataset.uploadAsg);
      if (!asg) return;
      openModal(`
        <div class="rounded-2xl bg-white/92 border border-[#4A90E2]/30 overflow-hidden">
          <div class="px-5 py-4 border-b border-glass-border flex items-center justify-between bg-[#E6F4FF]/60">
            <h3 class="font-headline text-title-lg text-[#172B4D]">${esc(asg.title)}</h3>
            <button data-close-modal class="text-[#64748B] hover:text-[#172B4D]"><span class="material-symbols-outlined">close</span></button>
          </div>
          <form id="submitAsgForm" class="p-5 space-y-4">
            <div>
              <label class="block text-xs font-label text-[#64748B] mb-1">Select File</label>
              <input id="asgFileInp" type="file" class="w-full text-xs text-[#64748B] file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:bg-[#4A90E2]/20 file:text-[#172B4D]" />
            </div>
            <div>
              <label class="block text-xs font-label text-[#64748B] mb-1">Submission Notes</label>
              <textarea id="asgNotesInp" rows="3" required placeholder="Briefly describe your solution..." class="w-full px-3 py-2 rounded-lg bg-white/85 border border-glass-border text-[#172B4D] text-xs"></textarea>
            </div>
            <div class="flex justify-end gap-2 pt-2 border-t border-glass-border">
              <button type="button" data-close-modal class="px-4 py-2 rounded-md bg-white/80 text-[#64748B] text-xs">Cancel</button>
              <button type="submit" class="px-5 py-2 rounded-md bg-[#4A90E2] text-white text-xs font-label">Submit Solution</button>
            </div>
          </form>
        </div>
      `, (host) => {
        host.querySelector('#submitAsgForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const file = host.querySelector('#asgFileInp').files?.[0];
          const stu = store.getCurrentStudent();
          const fileName = file ? file.name : `${(stu?.name || 'Student').replace(/\s+/g, '')}_Submission.pdf`;
          const notes = host.querySelector('#asgNotesInp').value;
          const result = runAiPrecheckGrader(asg.title, fileName, notes);
          await store.submitAssignment(asg.id, { fileName, ...result });
          closeModal();
          showToast(`Submitted & Graded: ${result.score}/${asg.points}!`, 'success');
        });
      });
    });
  });
}

/* =========================================================================
   SCREEN 7: STUDENT PROFILE & SECURITY
   ========================================================================= */
export function renderStudentProfile(container) {
  const student = getStudentOrPrompt(container);
  if (!student) return;

  container.innerHTML = `
    <div class="theme-student min-h-screen">
      <div class="student-shell student-shell-frame pb-28 min-h-screen">
        <header class="sticky top-0 z-40 bg-white/90 backdrop-blur-xl border-b border-indigo-100 px-5 py-3.5 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <a href="#student/home" class="btn-3d w-9 h-9 rounded-full bg-indigo-50/70 border border-indigo-100 flex items-center justify-center text-[#4F46E5] hover:bg-indigo-100">
              <span class="material-symbols-outlined text-[20px]">arrow_back</span>
            </a>
            <h1 class="font-headline text-lg font-bold text-[#1E1B4B]">Student Profile &amp; Settings</h1>
          </div>
          <span class="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-code font-medium">Active</span>
        </header>

        <main class="px-5 pt-6 space-y-6 max-w-xl mx-auto animate-enter">
          <section class="student-card card-3d p-6 text-center">
            <input id="avatarUploadInp" type="file" accept="image/*" class="hidden" />
            <div class="relative w-24 h-24 mx-auto mb-4">
              <div class="w-full h-full rounded-full bg-gradient-to-tr from-[#2563EB] via-[#4F46E5] to-[#7C3AED] p-[2.5px]">
                <div class="w-full h-full rounded-full bg-white flex items-center justify-center text-[#1E1B4B] font-headline text-2xl font-bold overflow-hidden">
                  ${student.avatarDataUrl ? `<img src="${esc(student.avatarDataUrl)}" class="w-full h-full object-cover" />` : esc(student.initials)}
                </div>
              </div>
              <button id="changeAvatarBtn" type="button" class="btn-3d absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#4F46E5] border-2 border-white text-white flex items-center justify-center shadow-sm">
                <span class="material-symbols-outlined text-[16px]">photo_camera</span>
              </button>
            </div>
            <h2 class="font-headline text-xl font-bold text-[#1E1B4B]">${esc(student.name)}</h2>
            <p class="font-code text-xs text-[#4F46E5] font-semibold mt-0.5">${esc(student.regNo)}</p>
            <p class="text-xs text-slate-500 mt-1">${esc(student.email)}${student.phone ? ` • <span class="font-code text-[#4F46E5]">${esc(student.phone)}</span>` : ''}</p>

            <div class="mt-5 pt-4 border-t border-indigo-100 flex items-center justify-around text-xs font-code">
              <div>
                <span class="text-slate-400 block">Department</span>
                <span class="text-[#1E1B4B] font-semibold block mt-0.5">${esc(student.department || '—')}</span>
              </div>
              <div class="w-[1px] h-7 bg-indigo-100"></div>
              <div>
                <span class="text-slate-400 block">Year &amp; Sec</span>
                <span class="text-[#1E1B4B] font-semibold block mt-0.5">${esc(student.year)} • ${esc(student.section)}</span>
              </div>
              <div class="w-[1px] h-7 bg-indigo-100"></div>
              <div>
                <span class="text-slate-400 block">Attendance</span>
                <span class="text-[#4F46E5] font-bold block mt-0.5">${Number(student.attendance ?? 0)}%</span>
              </div>
            </div>
          </section>

          <section class="student-card p-5 space-y-4">
            <div class="flex items-center justify-between border-b border-indigo-100 pb-2.5">
              <div>
                <h3 class="font-headline text-base font-bold text-[#1E1B4B]">Browser &amp; Android Push Notifications</h3>
                <p class="text-[11px] text-slate-500">Receive real-time exam, assignment &amp; notice alerts even when the browser is closed.</p>
              </div>
              <span id="pushStatusPill" class="px-2.5 py-0.5 rounded-full font-code text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">Checking...</span>
            </div>
            <div class="flex flex-wrap gap-2">
              <button id="enablePushBtn" type="button" class="btn-3d px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-label font-semibold flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[16px]">notifications_active</span>
                <span>Enable Push Alerts</span>
              </button>
              <button id="testPushBtn" type="button" class="btn-3d px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F172A] text-xs font-label font-semibold">
                Send Test Push
              </button>
              <button id="disablePushBtn" type="button" class="hidden px-3 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-label font-semibold">
                Disable
              </button>
            </div>
          </section>

          <section class="student-card p-4 flex items-center justify-between gap-3">
            <div>
              <h3 class="font-headline text-sm font-bold text-[#1E1B4B]">Account Security</h3>
              <p class="text-[11px] text-slate-500">Change your student portal password securely.</p>
            </div>
            <button id="openUpdatePwdModalBtn" type="button" class="btn-3d px-4 py-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#4F46E5] text-white font-label font-semibold text-xs flex items-center gap-1.5 shadow-sm shrink-0">
              <span class="material-symbols-outlined text-[16px]">lock_reset</span>
              <span>Update Password</span>
            </button>
          </section>

          <div class="space-y-2.5">
            <button id="studentSignOutBtn" type="button" class="btn-3d w-full py-2.5 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-600 hover:text-white text-rose-600 font-label font-semibold text-xs flex items-center justify-center gap-2 transition-colors">
              <span class="material-symbols-outlined text-[18px]">logout</span>
              <span>Sign Out</span>
            </button>
          </div>
        </main>

        ${renderStudentBottomNav('student/profile')}
      </div>
    </div>
  `;

  container.querySelectorAll('[data-eye-for]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inp = container.querySelector(`#${btn.dataset.eyeFor}`);
      if (!inp) return;
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.querySelector('.material-symbols-outlined').textContent = show ? 'visibility_off' : 'visibility';
    });
  });

  const avatarInp = container.querySelector('#avatarUploadInp');
  container.querySelector('#changeAvatarBtn').addEventListener('click', () => avatarInp.click());
  avatarInp.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      await store.updateOwnAvatar(student.id, reader.result);
      showToast('Profile photo updated!', 'success');
    };
    reader.readAsDataURL(file);
  });

  container.querySelector('#openUpdatePwdModalBtn')?.addEventListener('click', () => {
    openModal(`
      <div class="p-5 sm:p-6 space-y-4">
        <div class="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 class="font-headline text-base font-bold text-[#1E1B4B]">Update Password</h3>
          <button type="button" data-close-modal class="text-slate-400 hover:text-[#1E1B4B]"><span class="material-symbols-outlined text-[18px]">close</span></button>
        </div>
        <div id="pwdModalErr" class="hidden p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs"></div>
        <form id="updatePwdModalForm" class="space-y-3">
          <div class="relative flex items-center">
            <input id="curPwd" type="password" required placeholder="Current password" class="glass-input w-full pl-3.5 pr-10 py-2.5 text-xs font-code" />
            <button type="button" data-modal-eye="curPwd" class="absolute right-2 text-slate-400 hover:text-[#1E1B4B]"><span class="material-symbols-outlined text-[18px]">visibility</span></button>
          </div>
          <div class="relative flex items-center">
            <input id="newPwd" type="password" required minlength="6" placeholder="New password (min 6 chars)" class="glass-input w-full pl-3.5 pr-10 py-2.5 text-xs font-code" />
            <button type="button" data-modal-eye="newPwd" class="absolute right-2 text-slate-400 hover:text-[#1E1B4B]"><span class="material-symbols-outlined text-[18px]">visibility</span></button>
          </div>
          <div class="relative flex items-center">
            <input id="confPwd" type="password" required minlength="6" placeholder="Confirm new password" class="glass-input w-full pl-3.5 pr-10 py-2.5 text-xs font-code" />
            <button type="button" data-modal-eye="confPwd" class="absolute right-2 text-slate-400 hover:text-[#1E1B4B]"><span class="material-symbols-outlined text-[18px]">visibility</span></button>
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" data-close-modal class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600">Cancel</button>
            <button type="submit" id="savePwdBtn" class="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#4F46E5] text-white text-xs font-semibold">Save Changes</button>
          </div>
        </form>
      </div>
    `, { maxWidth: 'max-w-md' }, (host) => {
      host.querySelectorAll('[data-modal-eye]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const inp = host.querySelector(`#${btn.dataset.modalEye}`);
          if (!inp) return;
          const show = inp.type === 'password';
          inp.type = show ? 'text' : 'password';
          btn.querySelector('.material-symbols-outlined').textContent = show ? 'visibility_off' : 'visibility';
        });
      });
      host.querySelector('#updatePwdModalForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = host.querySelector('#pwdModalErr');
        const cur = host.querySelector('#curPwd').value;
        const n1 = host.querySelector('#newPwd').value;
        const n2 = host.querySelector('#confPwd').value;
        const showErr = (m) => { errEl.textContent = m; errEl.classList.remove('hidden'); };
        if (n1.length < 6) return showErr('New password must be at least 6 characters.');
        if (n1 !== n2) return showErr('New password and confirmation do not match.');
        const btn = host.querySelector('#savePwdBtn');
        btn.disabled = true;
        btn.textContent = 'Saving...';
        const res = await store.changeStudentPassword(cur, n1);
        if (!res.ok) {
          btn.disabled = false;
          btn.textContent = 'Save Changes';
          return showErr(res.error || 'Failed to update password.');
        }
        closeModal();
        showToast('Password updated securely!', 'success');
      });
    });
  });

  container.querySelector('#studentSignOutBtn').addEventListener('click', async () => {
    await store.logoutStudent();
    showToast('Signed out.', 'purple');
    window.location.hash = '#auth';
  });

  // SMS & Push Notification Settings Handlers
  const stuToken = store.getSession()?.token || '';
  async function refreshPushStatusUi() {
    const pill = container.querySelector('#pushStatusPill');
    const disBtn = container.querySelector('#disablePushBtn');
    const enBtn = container.querySelector('#enablePushBtn');
    if (!pill) return;
    const st = await getPushStatus(stuToken);
    if (!st.supported) {
      pill.textContent = 'Unsupported Browser';
      pill.className = 'px-2.5 py-0.5 rounded-full font-code text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200';
      return;
    }
    if (st.subscribed) {
      pill.textContent = `Subscribed (${st.serverDeviceCount || 1} device)`;
      pill.className = 'px-2.5 py-0.5 rounded-full font-code text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';
      disBtn?.classList.remove('hidden');
      if (enBtn) enBtn.querySelector('span:last-child').textContent = 'Re-sync Push';
    } else {
      pill.textContent = st.permission === 'denied' ? 'Blocked in Browser' : 'Not Subscribed';
      pill.className = 'px-2.5 py-0.5 rounded-full font-code text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200';
      disBtn?.classList.add('hidden');
      if (enBtn) enBtn.querySelector('span:last-child').textContent = 'Enable Push Alerts';
    }
  }
  refreshPushStatusUi();

  container.querySelector('#enablePushBtn')?.addEventListener('click', async () => {
    await enableWebPushNotifications(stuToken);
    await refreshPushStatusUi();
  });
  container.querySelector('#testPushBtn')?.addEventListener('click', async () => {
    await sendTestWebPush(stuToken);
    await refreshPushStatusUi();
  });
  container.querySelector('#disablePushBtn')?.addEventListener('click', async () => {
    await disableWebPushNotifications(stuToken);
    await refreshPushStatusUi();
  });
}
