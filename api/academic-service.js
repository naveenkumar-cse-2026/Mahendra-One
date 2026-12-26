/**
 * Student Academic Analytics & Monitoring Service
 * Computes real-time academic metrics from actual database records,
 * enforces strict role-based data isolation (Admin, Staff, Student),
 * and generates grounded AI academic performance reports.
 */

const { callGeminiServer } = require('./ai-service');

function normalizeRegNo(raw) {
  return String(raw || '').replace(/\s+/g, '').trim().toUpperCase();
}

function getTodayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function computeAttendancePublishAt(dateStr, markedAtIso = new Date().toISOString()) {
  const markedMs = Date.parse(markedAtIso) || Date.now();
  const nineAmMs = Date.parse(`${dateStr}T09:00:00+05:30`);
  if (!Number.isNaN(nineAmMs) && markedMs < nineAmMs) {
    return new Date(nineAmMs).toISOString();
  }
  return new Date(markedMs).toISOString();
}

function isAttendancePublishedNow(record, nowMs = Date.now()) {
  if (!record) return false;
  if (record.publishAt) {
    const pMs = Date.parse(record.publishAt);
    if (!Number.isNaN(pMs)) return nowMs >= pMs;
  }
  const todayIST = getTodayIST();
  if (record.date && record.date < todayIST) return true;
  if (record.date === todayIST) {
    const nineAmMs = Date.parse(`${todayIST}T09:00:00+05:30`);
    return Number.isNaN(nineAmMs) ? true : nowMs >= nineAmMs;
  }
  return false;
}

function normalizeDailyStatus(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'PRESENT' || s === 'P' || s === 'LATE' || s === 'L') return 'PRESENT';
  if (s === 'ABSENT' || s === 'A') return 'ABSENT';
  return '';
}

function findStudentByRegNo(students, regNo) {
  const norm = normalizeRegNo(regNo);
  if (!norm) return null;
  return (Array.isArray(students) ? students : []).find((s) => s && normalizeRegNo(s.regNo) === norm) || null;
}

function staffCanAccessStudent(staffUser, student) {
  if (!staffUser || !student) return false;
  const assigned = Array.isArray(staffUser.assignedClasses) && staffUser.assignedClasses.length > 0
    ? staffUser.assignedClasses
    : (staffUser.department ? [staffUser.department] : []);
  if (assigned.some((c) => String(c).trim().toUpperCase() === 'ALL')) return true;
  const stuClass = `${student.department || ''} ${student.program || ''} ${student.section || ''}`.toUpperCase();
  return assigned.some((c) => {
    const token = String(c || '').trim().toUpperCase();
    return token && stuClass.includes(token);
  });
}

function getStudentAssignmentList(db, student) {
  const all = Array.isArray(db.assignments) ? db.assignments : [];
  const stuClass = `${student.department || ''} ${student.program || ''} ${student.section || ''}`.toUpperCase();
  const submissions = db.assignmentSubmissions && typeof db.assignmentSubmissions === 'object'
    ? db.assignmentSubmissions
    : {};

  return all
    .filter((a) => {
      if (!a) return false;
      const tc = String(a.targetClass || 'ALL').trim().toUpperCase();
      return tc === 'ALL' || (stuClass && stuClass.includes(tc));
    })
    .map((a) => {
      const subKey = `${a.id}:${student.id}`;
      const sub = submissions[subKey] || null;
      const status = sub?.status || a.status || 'Pending';
      const score = sub?.score ?? a.score ?? null;
      return {
        id: a.id,
        title: a.title,
        course: a.course,
        dueDate: a.dueDate || a.dueLabel || '',
        dueAt: a.dueAt || '',
        points: Number(a.points) || 100,
        status,
        score,
        feedback: sub?.feedback || a.feedback || '',
        submittedAt: sub?.submittedAt || '',
      };
    });
}

function computeStudentAcademicProfile(db, student, options = {}) {
  const stuRegNorm = normalizeRegNo(student.regNo);
  const includeUnpublished = Boolean(options.includeUnpublished);
  const nowMs = options.nowMs ?? Date.now();
  const todayIST = options.todayIST || getTodayIST();

  // Deduplicate to 1 official daily record per date (keeping latest updatedAt)
  const byDate = new Map();
  const rawAtt = (Array.isArray(db.attendanceRecords) ? db.attendanceRecords : [])
    .filter((r) => r && (r.studentId === student.id || (stuRegNorm && normalizeRegNo(r.regNo) === stuRegNorm)) && r.status !== 'Holiday');

  for (const r of rawAtt) {
    const dKey = String(r.date || '').slice(0, 10);
    if (!dKey) continue;
    const prev = byDate.get(dKey);
    if (!prev || String(r.updatedAt || '').localeCompare(String(prev.updatedAt || '')) >= 0) {
      byDate.set(dKey, {
        ...r,
        date: dKey,
        status: normalizeDailyStatus(r.status) || 'ABSENT',
      });
    }
  }

  const allDaily = [...byDate.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const visibleDaily = includeUnpublished
    ? allDaily
    : allDaily.filter((r) => isAttendancePublishedNow(r, nowMs));

  const todayRec = byDate.get(todayIST) || null;
  const todayPublished = todayRec ? (includeUnpublished || isAttendancePublishedNow(todayRec, nowMs)) : false;
  const todayAttendance = {
    date: todayIST,
    status: todayPublished && todayRec ? todayRec.status : 'NOT_YET_MARKED',
    published: todayPublished,
    publishAt: todayRec?.publishAt || '',
    className: student.department || '',
    section: student.section || '',
  };

  const summaries = db.attendanceSummaries && typeof db.attendanceSummaries === 'object' ? db.attendanceSummaries : {};
  const summaryRec = summaries[student.id] || (stuRegNorm ? summaries[stuRegNorm] : null);

  let workingDays = visibleDaily.length;
  let presentDays = visibleDaily.filter((r) => r.status === 'PRESENT').length;
  let absentDays = visibleDaily.filter((r) => r.status === 'ABSENT').length;
  let attendancePercentage = Number(student.attendance ?? 0);

  if (workingDays > 0) {
    attendancePercentage = Math.round((presentDays / workingDays) * 100);
  } else if (summaryRec && Number(summaryRec.workingDays) > 0) {
    workingDays = Number(summaryRec.workingDays);
    presentDays = Number(summaryRec.presentDays) || 0;
    absentDays = Number(summaryRec.absentDays ?? Math.max(0, workingDays - presentDays));
    attendancePercentage = Math.round((presentDays / workingDays) * 100);
  }

  const marksAll = (Array.isArray(db.examMarks) ? db.examMarks : [])
    .filter((m) => m && (m.studentId === student.id || (stuRegNorm && normalizeRegNo(m.regNo) === stuRegNorm)))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

  const subjectMap = new Map();
  const examMap = new Map();
  let totalObtained = 0;
  let totalMax = 0;
  let internalObtained = 0;
  let internalMax = 0;

  for (const m of marksAll) {
    const maxM = Math.max(1, Number(m.maxMarks) || 100);
    const obt = Math.max(0, Math.min(maxM, Number(m.marksObtained) || 0));
    totalObtained += obt;
    totalMax += maxM;

    if (String(m.examType || 'Internal').toLowerCase().includes('internal') || String(m.examType || '').toLowerCase() === 'assessment') {
      internalObtained += obt;
      internalMax += maxM;
    }

    const subjKey = String(m.subject || 'General').trim();
    if (!subjectMap.has(subjKey)) subjectMap.set(subjKey, { subject: subjKey, obtained: 0, max: 0, count: 0 });
    const sEntry = subjectMap.get(subjKey);
    sEntry.obtained += obt;
    sEntry.max += maxM;
    sEntry.count += 1;

    const exKey = String(m.examTitle || 'Exam').trim();
    if (!examMap.has(exKey)) examMap.set(exKey, { examTitle: exKey, examType: m.examType || 'Internal', obtained: 0, max: 0, count: 0 });
    const eEntry = examMap.get(exKey);
    eEntry.obtained += obt;
    eEntry.max += maxM;
    eEntry.count += 1;
  }

  const overallPerformance = totalMax > 0 ? Math.round((totalObtained / totalMax) * 100) : null;
  const internalAverage = internalMax > 0 ? Math.round((internalObtained / internalMax) * 100) : null;

  const subjectMarks = [...subjectMap.values()].map((s) => ({
    subject: s.subject,
    percentage: Math.round((s.obtained / s.max) * 100),
    obtained: s.obtained,
    max: s.max,
    assessments: s.count,
  }));

  const examComparison = [...examMap.values()].map((e) => ({
    examTitle: e.examTitle,
    examType: e.examType,
    percentage: Math.round((e.obtained / e.max) * 100),
    obtained: e.obtained,
    max: e.max,
  }));

  const assignments = getStudentAssignmentList(db, student);
  const completedCount = assignments.filter((a) => a.status === 'Graded' || a.status === 'Submitted' || a.status === 'Completed').length;
  const assignmentCompletion = assignments.length > 0 ? Math.round((completedCount / assignments.length) * 100) : null;

  const avgForMatcher = (matcherFn) => {
    const matched = marksAll.filter(matcherFn);
    if (!matched.length) return null;
    const obt = matched.reduce((acc, m) => acc + Math.max(0, Number(m.marksObtained) || 0), 0);
    const max = matched.reduce((acc, m) => acc + Math.max(1, Number(m.maxMarks) || 100), 0);
    return max > 0 ? Math.round((obt / max) * 100) : null;
  };
  const gradedAsgs = assignments.filter((a) => a.score !== null && a.score !== undefined);
  const assignmentMarksAvg = gradedAsgs.length > 0
    ? Math.round((gradedAsgs.reduce((acc, a) => acc + (Number(a.score) || 0), 0) / gradedAsgs.reduce((acc, a) => acc + (Number(a.points) || 100), 0)) * 100)
    : avgForMatcher((m) => String(m.examType || '').toLowerCase().includes('assignment'));

  const categoryBreakdown = {
    internal1: avgForMatcher((m) => /internal\s*(assessment)?\s*1/i.test(`${m.examType} ${m.examTitle}`)),
    internal2: avgForMatcher((m) => /internal\s*(assessment)?\s*2/i.test(`${m.examType} ${m.examTitle}`)),
    modelExam: avgForMatcher((m) => /model/i.test(`${m.examType} ${m.examTitle}`)),
    assignmentMarks: assignmentMarksAvg,
    practicalMarks: avgForMatcher((m) => /practical|lab/i.test(`${m.examType} ${m.examTitle}`)),
  };

  const reports = (Array.isArray(db.academicReports) ? db.academicReports : [])
    .filter((r) => r && r.scope === 'student' && r.targetId === student.id)
    .slice(0, 5);

  const missingDataFlags = [];
  if (visibleDaily.length === 0) missingDataFlags.push('No daily attendance records published yet.');
  if (marksAll.length === 0) missingDataFlags.push('No examination or internal marks recorded yet.');
  if (assignments.length === 0) missingDataFlags.push('No assignments assigned yet.');

  const minAttendanceWarning = Number(db.settings?.minAttendanceWarning ?? 75);
  const lowAttendanceWarning = workingDays > 0 && attendancePercentage < minAttendanceWarning;
  const needsSupport = (workingDays > 0 && attendancePercentage < minAttendanceWarning) || (overallPerformance !== null && overallPerformance < 50);

  const timestamps = [
    ...visibleDaily.map((r) => r.updatedAt),
    ...marksAll.map((m) => m.updatedAt),
    summaryRec?.updatedAt,
  ].filter(Boolean).sort();
  const lastUpdatedAt = timestamps.length ? timestamps[timestamps.length - 1] : '';

  return {
    student: {
      id: student.id,
      name: student.name,
      regNo: student.regNo,
      department: student.department || '',
      program: student.program || '',
      section: student.section || '',
      email: student.email || '',
      avatarDataUrl: student.avatarDataUrl || '',
      initials: student.initials || (student.name || 'S').slice(0, 2).toUpperCase(),
      status: student.status || 'Active',
    },
    todayAttendance,
    attendancePercentage,
    minAttendanceWarning,
    lowAttendanceWarning,
    lastUpdatedAt,
    workingDays,
    presentDays,
    absentDays,
    attendanceRecordCount: visibleDaily.length,
    attendanceHistory: visibleDaily.slice(0, 60),
    overallPerformance,
    totalMarksObtained: totalObtained,
    totalMaxMarks: totalMax,
    internalAverage,
    categoryBreakdown,
    marksRecordCount: marksAll.length,
    marksHistory: marksAll.slice(0, 60),
    subjectMarks,
    examComparison,
    assignments,
    assignmentStats: {
      total: assignments.length,
      completed: completedCount,
      pending: assignments.length - completedCount,
      completionRate: assignmentCompletion,
    },
    needsSupport,
    aiReports: reports,
    missingDataFlags,
  };
}

function computeAdminAnalyticsOverview(db, staffUser = null) {
  const allStudents = (Array.isArray(db.students) ? db.students : []).filter(Boolean);
  const visibleStudents = staffUser
    ? allStudents.filter((s) => staffCanAccessStudent(staffUser, s))
    : allStudents;

  const profiles = visibleStudents.map((s) => computeStudentAcademicProfile(db, s));
  const totalStudents = profiles.length;

  const avgAttendance = totalStudents > 0
    ? Math.round(profiles.reduce((acc, p) => acc + (p.attendancePercentage || 0), 0) / totalStudents)
    : 0;

  const perfProfiles = profiles.filter((p) => p.overallPerformance !== null);
  const overallPerformance = perfProfiles.length > 0
    ? Math.round(perfProfiles.reduce((acc, p) => acc + p.overallPerformance, 0) / perfProfiles.length)
    : 0;

  const intProfiles = profiles.filter((p) => p.internalAverage !== null);
  const avgInternalMarks = intProfiles.length > 0
    ? Math.round(intProfiles.reduce((acc, p) => acc + p.internalAverage, 0) / intProfiles.length)
    : 0;

  const asgProfiles = profiles.filter((p) => p.assignmentStats.completionRate !== null);
  const assignmentCompletionRate = asgProfiles.length > 0
    ? Math.round(asgProfiles.reduce((acc, p) => acc + p.assignmentStats.completionRate, 0) / asgProfiles.length)
    : 0;

  const studentsRequiringSupport = profiles.filter((p) => p.needsSupport).length;

  // Subject-wise averages
  const subjAgg = new Map();
  const classAgg = new Map();
  const examAgg = new Map();
  const buckets = { '90-100': 0, '75-89': 0, '60-74': 0, '50-59': 0, '<50': 0, 'No Marks': 0 };

  let totalAsg = 0;
  let completedAsg = 0;

  for (const p of profiles) {
    totalAsg += p.assignmentStats.total;
    completedAsg += p.assignmentStats.completed;

    if (p.overallPerformance === null) buckets['No Marks']++;
    else if (p.overallPerformance >= 90) buckets['90-100']++;
    else if (p.overallPerformance >= 75) buckets['75-89']++;
    else if (p.overallPerformance >= 60) buckets['60-74']++;
    else if (p.overallPerformance >= 50) buckets['50-59']++;
    else buckets['<50']++;

    const cls = p.student.department || 'Unassigned';
    if (!classAgg.has(cls)) classAgg.set(cls, { className: cls, students: 0, attSum: 0, perfSum: 0, perfCount: 0 });
    const cEntry = classAgg.get(cls);
    cEntry.students++;
    cEntry.attSum += p.attendancePercentage || 0;
    if (p.overallPerformance !== null) {
      cEntry.perfSum += p.overallPerformance;
      cEntry.perfCount++;
    }

    for (const sm of p.subjectMarks) {
      if (!subjAgg.has(sm.subject)) subjAgg.set(sm.subject, { subject: sm.subject, sum: 0, count: 0 });
      const se = subjAgg.get(sm.subject);
      se.sum += sm.percentage;
      se.count++;
    }

    for (const ec of p.examComparison) {
      if (!examAgg.has(ec.examTitle)) examAgg.set(ec.examTitle, { examTitle: ec.examTitle, sum: 0, count: 0 });
      const ee = examAgg.get(ec.examTitle);
      ee.sum += ec.percentage;
      ee.count++;
    }
  }

  const subjectAverages = [...subjAgg.values()].map((s) => ({
    subject: s.subject,
    average: Math.round(s.sum / s.count),
    records: s.count,
  }));

  const classComparison = [...classAgg.values()].map((c) => ({
    className: c.className,
    students: c.students,
    avgAttendance: Math.round(c.attSum / c.students),
    avgPerformance: c.perfCount > 0 ? Math.round(c.perfSum / c.perfCount) : null,
  }));

  const examTrends = [...examAgg.values()].map((e) => ({
    examTitle: e.examTitle,
    average: Math.round(e.sum / e.count),
    entries: e.count,
  }));

  const studentSummaries = profiles.map((p) => ({
    id: p.student.id,
    name: p.student.name,
    regNo: p.student.regNo,
    department: p.student.department,
    section: p.student.section,
    attendancePercentage: p.attendancePercentage,
    overallPerformance: p.overallPerformance,
    internalAverage: p.internalAverage,
    assignmentCompletion: p.assignmentStats.completionRate,
    needsSupport: p.needsSupport,
    marksCount: p.marksRecordCount,
    attendanceCount: p.attendanceRecordCount,
  }));

  return {
    kpis: {
      totalStudents,
      avgAttendance,
      overallPerformance,
      avgInternalMarks,
      assignmentCompletionRate,
      studentsRequiringSupport,
    },
    charts: {
      performanceBuckets: buckets,
      subjectAverages,
      classComparison,
      examTrends,
      assignmentStats: {
        total: totalAsg,
        completed: completedAsg,
        pending: Math.max(0, totalAsg - completedAsg),
      },
    },
    students: studentSummaries,
    auditLogs: (db.academicAuditLogs || []).slice(0, 40),
    classReports: (db.academicReports || []).filter((r) => r.scope === 'class').slice(0, 5),
    importHistory: (db.academicImportHistory || []).slice(0, 30),
    minAttendanceWarning: Number(db.settings?.minAttendanceWarning ?? 75),
  };
}

function safeParseAcademicJson(rawText) {
  let s = String(rawText || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const firstBrace = s.indexOf('{');
  const lastBrace = s.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(s.slice(firstBrace, lastBrace + 1));
    } catch {}
  }
  return null;
}

function stripRawMarkdown(text) {
  return String(text || '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

async function generateAiAcademicReport({ db, scope, targetId, staffUser = null, actor }) {
  let prompt = '';
  let profileSnapshot = null;
  if (scope === 'student') {
    const stu = (db.students || []).find((s) => s && s.id === targetId);
    if (!stu) return { ok: false, statusCode: 404, error: 'Student not found' };
    if (staffUser && !staffCanAccessStudent(staffUser, stu)) {
      return { ok: false, statusCode: 403, error: 'You are not authorized to analyze students outside your assigned classes.' };
    }
    const profile = computeStudentAcademicProfile(db, stu);
    const now = Date.now();
    const visibleAsgs = (db.assignments || []).filter((a) => !a.targetClass || a.targetClass === 'ALL' || (stu.department && String(a.targetClass).toLowerCase().includes(String(stu.department).toLowerCase())));
    const pendingAsgs = visibleAsgs.filter((a) => a.status === 'Pending');
    const overdueAsgs = pendingAsgs.filter((a) => a.dueDate && !Number.isNaN(Date.parse(a.dueDate)) && Date.parse(a.dueDate) < now);
    const deptMaterialsCount = (db.materials || []).filter((m) => !m.department || !stu.department || String(m.department).toLowerCase() === String(stu.department).toLowerCase()).length;

    profileSnapshot = {
      name: profile.student.name,
      regNo: profile.student.regNo,
      department: profile.student.department || 'Not specified',
      year: profile.student.year || 'Not specified',
      section: profile.student.section || '',
      attendancePercentage: profile.attendancePercentage,
      workingDays: profile.workingDays || 0,
      presentDays: profile.presentDays || 0,
      absentDays: profile.absentDays || 0,
      attendanceRecordCount: profile.attendanceRecordCount || 0,
      minAttendanceWarning: profile.minAttendanceWarning || 75,
      overallPerformance: profile.overallPerformance,
      internalAverage: profile.internalAverage,
      totalMarksObtained: profile.totalMarksObtained || 0,
      totalMaxMarks: profile.totalMaxMarks || 0,
      categoryBreakdown: profile.categoryBreakdown || {},
      subjectMarks: profile.subjectMarks || [],
      examComparison: profile.examComparison || [],
      assignmentsTotal: visibleAsgs.length,
      assignmentsCompleted: visibleAsgs.length - pendingAsgs.length,
      assignmentsPending: pendingAsgs.length,
      assignmentsOverdue: overdueAsgs.length,
      studyMaterialsCount: deptMaterialsCount,
    };

    prompt = [
      'You are a Senior Academic Performance Analyst & University Mentor for MAHENDRA ONE (Mahendra Engineering College).',
      'STRICT DATA ACCURACY RULES:',
      '1. Use ONLY the actual recorded data provided below. NEVER invent marks, subjects, dates, or achievements.',
      '2. NEVER assume missing attendance or missing marks mean 0% performance — explicitly state "Insufficient Data" or "Not yet recorded" when records are empty.',
      '3. Return ONLY valid JSON (no markdown, no ###, no **, no code fences) matching this exact structure:',
      '{',
      '  "studentOverview": { "overallStatus": "Good Standing | Needs Attention | Critical Attention | Insufficient Data", "statusTone": "green|blue|orange|red", "summaryLine": "1 concise sentence" },',
      '  "overallPerformance": { "summary": "2-3 clear sentences in simple English", "consistency": "string", "statusLabel": "string", "statusTone": "green|blue|orange|red" },',
      '  "strengths": [ { "title": "string", "explanation": "string", "evidence": "string", "impact": "string" } ],',
      '  "painPoints": [ { "title": "string", "whatIsWrong": "string", "evidence": "string", "whyItMatters": "string", "consequence": "string", "priority": "High|Medium|Low" } ],',
      '  "subjectAnalysis": [ { "subject": "string", "marksDisplay": "string", "status": "Good|Needs Improvement|Critical|Insufficient Data", "statusTone": "green|blue|orange|red", "strengths": "string", "weaknesses": "string", "suggestion": "string" } ],',
      '  "attendanceAnalysis": { "consistency": "string", "concerns": "string", "target": "string", "note": "string" },',
      '  "assignmentAnalysis": { "priorities": "string", "schedule": "string", "note": "string" },',
      '  "examAnalysis": { "readiness": "string", "attentionSubjects": ["string"], "summary": "string" },',
      '  "improvementPlan": { "today": [ { "action": "string", "expectedResult": "string" } ], "thisWeek": [ { "action": "string", "expectedResult": "string" } ], "thisMonth": [ { "action": "string", "expectedResult": "string" } ] },',
      '  "finalRecommendations": { "topPriorities": ["string"], "studyHabits": ["string"], "targets": ["string"], "finalAssessment": "string" }',
      '}',
      '',
      'STUDENT RECORDS:',
      JSON.stringify(profileSnapshot),
    ].join('\n');
  } else {
    const overview = computeAdminAnalyticsOverview(db, staffUser);
    prompt = [
      'You are an Academic Performance Analyst for MAHENDRA ONE (Mahendra Engineering College).',
      'STRICT RULE: Use ONLY the actual recorded statistics below. Never invent numbers or students. Explicitly note any missing data. Do not use raw markdown symbols like ### or **.',
      `KPIs: ${JSON.stringify(overview.kpis)}`,
      `Subject Averages: ${JSON.stringify(overview.charts.subjectAvgs || overview.charts.subjectAverages)}`,
      `Class Comparison: ${JSON.stringify(overview.charts.classComparison)}`,
      `Exam Trends: ${JSON.stringify(overview.charts.examTrends)}`,
      'Provide a concise executive academic report with class strengths, risk areas, and concrete faculty interventions.',
    ].join('\n');
  }

  const gemRes = await callGeminiServer({ prompt });
  if (!gemRes.ok || !String(gemRes.text || '').trim()) {
    return {
      ok: false,
      statusCode: gemRes.statusCode || 502,
      error: gemRes.error || 'AI service unavailable for academic analysis.',
    };
  }

  const parsedJson = scope === 'student' ? safeParseAcademicJson(gemRes.text) : null;
  const cleanText = parsedJson
    ? (parsedJson.finalRecommendations?.finalAssessment || parsedJson.overallPerformance?.summary || 'Structured academic analysis generated.')
    : stripRawMarkdown(gemRes.text);

  db.academicReports = Array.isArray(db.academicReports) ? db.academicReports : [];
  const report = {
    id: 'rep-' + Date.now(),
    scope,
    targetId: targetId || 'ALL',
    reportData: parsedJson || null,
    profileSnapshot: profileSnapshot || null,
    reportText: cleanText,
    model: gemRes.model || 'gemini',
    generatedBy: actor?.name || 'System',
    createdAt: new Date().toISOString(),
  };
  db.academicReports.unshift(report);
  if (db.academicReports.length > 100) db.academicReports = db.academicReports.slice(0, 100);

  return { ok: true, report };
}

function validateExcelImportRows({ db, type, rows = [], staffUser = null }) {
  const students = Array.isArray(db.students) ? db.students : [];
  const validRows = [];
  const unmatchedRows = [];
  const duplicateRows = [];
  const errorRows = [];
  const seenKeys = new Set();

  rows.forEach((raw, idx) => {
    const rowNum = idx + 2;
    const regNo = normalizeRegNo(raw?.regNo);
    if (!regNo) {
      errorRows.push({ rowNum, regNo: '', reason: 'Missing Register Number', raw });
      return;
    }
    const stu = findStudentByRegNo(students, regNo);
    if (!stu) {
      unmatchedRows.push({ rowNum, regNo, studentName: String(raw?.studentName || ''), reason: 'Register Number not found in student directory', raw });
      return;
    }
    if (staffUser && !staffCanAccessStudent(staffUser, stu)) {
      unmatchedRows.push({ rowNum, regNo, studentName: stu.name, reason: 'Student is outside your assigned classes', raw });
      return;
    }

    if (type === 'attendance') {
      const dateStr = String(raw?.date || '').trim();
      const subject = String(raw?.subject || 'General').trim() || 'General';
      const statusRaw = String(raw?.status || '').trim();
      const hasDaily = Boolean(dateStr || statusRaw);
      if (hasDaily) {
        const normStatus = /^p/i.test(statusRaw) ? 'Present'
          : /^a/i.test(statusRaw) ? 'Absent'
          : /^l/i.test(statusRaw) ? 'Late'
          : /^h/i.test(statusRaw) ? 'Holiday'
          : '';
        if (!normStatus) {
          errorRows.push({ rowNum, regNo, reason: `Invalid attendance status "${statusRaw}" (use Present/Absent/Late/Holiday)`, raw });
          return;
        }
        const finalDate = dateStr || new Date().toISOString().slice(0, 10);
        const key = `att:${regNo}:${finalDate}:${subject.toLowerCase()}`;
        if (seenKeys.has(key)) {
          duplicateRows.push({ rowNum, regNo, reason: `Duplicate row for ${regNo} on ${finalDate} (${subject})`, raw });
          return;
        }
        seenKeys.add(key);
        validRows.push({ rowNum, mode: 'daily', studentId: stu.id, studentName: stu.name, regNo, date: finalDate, subject, status: normStatus });
      } else {
        const presentDays = Number(raw?.presentDays);
        const workingDays = Number(raw?.workingDays);
        const absentDays = raw?.absentDays !== undefined && raw?.absentDays !== '' ? Number(raw.absentDays) : Math.max(0, workingDays - presentDays);
        if (Number.isNaN(presentDays) || Number.isNaN(workingDays) || workingDays <= 0 || presentDays < 0 || presentDays > workingDays) {
          errorRows.push({ rowNum, regNo, reason: 'Invalid Present Days / Working Days totals', raw });
          return;
        }
        const key = `attsum:${regNo}`;
        if (seenKeys.has(key)) {
          duplicateRows.push({ rowNum, regNo, reason: `Duplicate summary row for ${regNo}`, raw });
          return;
        }
        seenKeys.add(key);
        validRows.push({
          rowNum,
          mode: 'summary',
          studentId: stu.id,
          studentName: stu.name,
          regNo,
          presentDays,
          absentDays,
          workingDays,
          percentage: Math.round((presentDays / workingDays) * 100),
        });
      }
    } else {
      const subject = String(raw?.subject || '').trim();
      const examTitle = String(raw?.examTitle || raw?.examType || 'Examination').trim();
      const examType = String(raw?.examType || examTitle || 'Examination').trim();
      const maxMarks = raw?.maxMarks !== undefined && raw?.maxMarks !== '' ? Number(raw.maxMarks) : 100;
      const marksObtained = Number(raw?.marksObtained);
      if (!subject || Number.isNaN(marksObtained) || Number.isNaN(maxMarks) || maxMarks <= 0 || marksObtained < 0 || marksObtained > maxMarks) {
        errorRows.push({ rowNum, regNo, reason: 'Missing subject or invalid marks (must be 0 <= obtained <= max)', raw });
        return;
      }
      const key = `mk:${regNo}:${subject.toLowerCase()}:${examTitle.toLowerCase()}`;
      if (seenKeys.has(key)) {
        duplicateRows.push({ rowNum, regNo, reason: `Duplicate marks row for ${regNo} • ${subject} • ${examTitle}`, raw });
        return;
      }
      seenKeys.add(key);
      validRows.push({ rowNum, studentId: stu.id, studentName: stu.name, regNo, subject, examTitle, examType, marksObtained, maxMarks });
    }
  });

  return {
    ok: true,
    validRows,
    unmatchedRows,
    duplicateRows,
    errorRows,
    summary: {
      total: rows.length,
      valid: validRows.length,
      unmatched: unmatchedRows.length,
      duplicates: duplicateRows.length,
      errors: errorRows.length,
    },
  };
}

function applyExcelImport({ db, type, rows = [], fileName = 'upload.xlsx', sheetName = 'Sheet1', overwriteExisting = false, staffUser = null, actor }) {
  const val = validateExcelImportRows({ db, type, rows, staffUser });
  const nowIso = new Date().toISOString();
  let importedCount = 0;
  let skippedCount = 0;

  db.attendanceRecords = Array.isArray(db.attendanceRecords) ? db.attendanceRecords : [];
  db.attendanceSummaries = db.attendanceSummaries && typeof db.attendanceSummaries === 'object' ? db.attendanceSummaries : {};
  db.examMarks = Array.isArray(db.examMarks) ? db.examMarks : [];
  db.academicAuditLogs = Array.isArray(db.academicAuditLogs) ? db.academicAuditLogs : [];
  db.academicImportHistory = Array.isArray(db.academicImportHistory) ? db.academicImportHistory : [];

  const touchedStudents = new Set();

  if (type === 'attendance') {
    for (const r of val.validRows) {
      if (r.mode === 'daily') {
        const idx = db.attendanceRecords.findIndex(
          (x) => x && (x.studentId === r.studentId || normalizeRegNo(x.regNo) === r.regNo) && x.date === r.date && x.subject.toLowerCase() === r.subject.toLowerCase()
        );
        if (idx >= 0 && !overwriteExisting) {
          skippedCount++;
          continue;
        }
        const rec = {
          id: idx >= 0 ? db.attendanceRecords[idx].id : `att-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          studentId: r.studentId,
          regNo: r.regNo,
          date: r.date,
          subject: r.subject,
          status: r.status,
          markedBy: actor?.name || 'Excel Import',
          markedByRole: actor?.role || 'admin',
          updatedAt: nowIso,
        };
        if (idx >= 0) db.attendanceRecords[idx] = rec;
        else db.attendanceRecords.unshift(rec);
        touchedStudents.add(r.studentId);
        importedCount++;
      } else {
        const existingSum = db.attendanceSummaries[r.studentId];
        if (existingSum && !overwriteExisting) {
          skippedCount++;
          continue;
        }
        db.attendanceSummaries[r.studentId] = {
          studentId: r.studentId,
          regNo: r.regNo,
          presentDays: r.presentDays,
          absentDays: r.absentDays,
          workingDays: r.workingDays,
          percentage: r.percentage,
          updatedAt: nowIso,
        };
        const stu = (db.students || []).find((s) => s && s.id === r.studentId);
        if (stu) stu.attendance = r.percentage;
        importedCount++;
      }
    }
    // Recalculate aggregate attendance % for students with daily records
    for (const stuId of touchedStudents) {
      const stu = (db.students || []).find((s) => s && s.id === stuId);
      if (!stu) continue;
      const recs = db.attendanceRecords.filter((x) => x && x.studentId === stuId && x.status !== 'Holiday');
      if (recs.length > 0) {
        const pres = recs.filter((x) => x.status === 'Present' || x.status === 'Late').length;
        stu.attendance = Math.round((pres / recs.length) * 100);
      }
    }
  } else {
    for (const r of val.validRows) {
      const idx = db.examMarks.findIndex(
        (m) => m && (m.studentId === r.studentId || normalizeRegNo(m.regNo) === r.regNo) && m.subject.toLowerCase() === r.subject.toLowerCase() && m.examTitle.toLowerCase() === r.examTitle.toLowerCase()
      );
      if (idx >= 0 && !overwriteExisting) {
        skippedCount++;
        continue;
      }
      const entry = {
        id: idx >= 0 ? db.examMarks[idx].id : `mk-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        studentId: r.studentId,
        regNo: r.regNo,
        subject: r.subject,
        examTitle: r.examTitle,
        examType: r.examType,
        marksObtained: r.marksObtained,
        maxMarks: r.maxMarks,
        recordedBy: actor?.name || 'Excel Import',
        recordedByRole: actor?.role || 'admin',
        updatedAt: nowIso,
      };
      if (idx >= 0) db.examMarks[idx] = entry;
      else db.examMarks.unshift(entry);
      importedCount++;
    }
  }

  const importRecord = {
    id: 'imp-' + Date.now(),
    type,
    fileName: String(fileName || 'upload.xlsx').slice(0, 120),
    sheetName: String(sheetName || 'Sheet1').slice(0, 80),
    importedCount,
    skippedCount,
    unmatchedCount: val.unmatchedRows.length,
    errorCount: val.errorRows.length + val.duplicateRows.length,
    importedBy: actor?.name || 'Administrator',
    createdAt: nowIso,
  };
  db.academicImportHistory.unshift(importRecord);
  if (db.academicImportHistory.length > 100) db.academicImportHistory = db.academicImportHistory.slice(0, 100);

  db.academicAuditLogs.unshift({
    id: 'aud-' + Date.now(),
    action: type === 'attendance' ? 'EXCEL_ATTENDANCE_IMPORT' : 'EXCEL_MARKS_IMPORT',
    targetStudentId: 'BULK',
    targetStudentName: `${importedCount} record(s)`,
    actorId: actor?.id || 'admin',
    actorName: actor?.name || 'Administrator',
    actorRole: actor?.role || 'admin',
    summary: `Imported ${importedCount} ${type} record(s) from ${importRecord.fileName} (skipped ${skippedCount}, unmatched ${importRecord.unmatchedCount})`,
    createdAt: nowIso,
  });

  return { ok: true, importRecord, validation: val };
}

function getDailyAttendanceSheet(db, { date = getTodayIST(), className = 'ALL', section = 'ALL', statusFilter = 'ALL', search = '', staffUser = null } = {}) {
  const targetDate = String(date || getTodayIST()).slice(0, 10);
  const allStudents = (Array.isArray(db.students) ? db.students : []).filter(Boolean);
  const scoped = staffUser ? allStudents.filter((s) => staffCanAccessStudent(staffUser, s)) : allStudents;
  const attList = Array.isArray(db.attendanceRecords) ? db.attendanceRecords : [];

  const q = String(search || '').trim().toLowerCase();
  const rows = [];
  for (const stu of scoped) {
    if (className && className !== 'ALL' && String(stu.department || '').trim().toLowerCase() !== className.toLowerCase()) continue;
    if (section && section !== 'ALL' && String(stu.section || '').trim().toLowerCase() !== section.toLowerCase()) continue;
    if (q && !String(stu.name || '').toLowerCase().includes(q) && !String(stu.regNo || '').toLowerCase().includes(q)) continue;

    const stuRegNorm = normalizeRegNo(stu.regNo);
    const rec = attList.find(
      (r) => r && String(r.date || '').slice(0, 10) === targetDate && (r.studentId === stu.id || (stuRegNorm && normalizeRegNo(r.regNo) === stuRegNorm))
    );
    const status = rec ? (normalizeDailyStatus(rec.status) || 'ABSENT') : 'NOT_MARKED';
    if (statusFilter && statusFilter !== 'ALL' && status !== statusFilter.toUpperCase()) continue;

    rows.push({
      studentId: stu.id,
      regNo: stu.regNo,
      name: stu.name,
      className: stu.department || '',
      section: stu.section || '',
      date: targetDate,
      status,
      markedBy: rec?.markedBy || '',
      markedAt: rec?.markedAt || rec?.updatedAt || '',
      publishAt: rec?.publishAt || '',
      published: rec ? isAttendancePublishedNow(rec) : false,
    });
  }

  const totalStudents = rows.length;
  const presentCount = rows.filter((r) => r.status === 'PRESENT').length;
  const absentCount = rows.filter((r) => r.status === 'ABSENT').length;
  const notMarkedCount = rows.filter((r) => r.status === 'NOT_MARKED').length;
  const markedTotal = presentCount + absentCount;
  const attendancePercentage = markedTotal > 0 ? Math.round((presentCount / markedTotal) * 100) : 0;

  const classes = ['ALL', ...new Set(scoped.map((s) => s.department).filter(Boolean))];
  const sections = ['ALL', ...new Set(scoped.map((s) => s.section).filter(Boolean))];
  const savedDates = [...new Set(attList.map((r) => String(r?.date || '').slice(0, 10)).filter(Boolean))].sort().reverse().slice(0, 30);

  return {
    date: targetDate,
    classes,
    sections,
    savedDates,
    summary: { totalStudents, presentCount, absentCount, notMarkedCount, attendancePercentage },
    rows,
  };
}

module.exports = {
  normalizeRegNo,
  getTodayIST,
  computeAttendancePublishAt,
  isAttendancePublishedNow,
  normalizeDailyStatus,
  findStudentByRegNo,
  staffCanAccessStudent,
  computeStudentAcademicProfile,
  computeAdminAnalyticsOverview,
  generateAiAcademicReport,
  validateExcelImportRows,
  applyExcelImport,
  getDailyAttendanceSheet,
};
