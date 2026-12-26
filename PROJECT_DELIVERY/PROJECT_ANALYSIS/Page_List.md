# Complete Page & Route List — Live AI Classroom PRO

All frontend routes are hash-routed in `public/js/app.js` (`ROUTES` map):

| # | Route | Page Name | Role Access | Purpose & Key Features |
|---|---|---|---|---|
| 1 | `#welcome` | Animated Welcome Splash | Public | Branded hero screen with institution logo, tagline, and smooth transition into authentication |
| 2 | `#auth` | Student Sign In & Registration | Public | Dual-tab iOS-styled portal for Student Sign In (Register Number/Email + Password) and New Registration with Register Number validation |
| 3 | `#admin/login` | Administrator Portal Login | Public (Admin Auth) | Dedicated secured login screen for System Administrators with PBKDF2-HMAC-SHA256 verification |
| 4 | `#student/home` | Student Home Dashboard | Student | Live IST date/time hero, Today's Attendance card, Academic Performance summary, Quick Actions, Live/Upcoming Timetable, Campus Events & Pending Tasks |
| 5 | `#student/vault` | Study Materials Vault | Student | Browse, search, filter, preview (PDF.js / image), and download uploaded PDFs, notes, and documents |
| 6 | `#student/assignments` | Assignments & Notices | Student | View pending/completed assignments, due dates, official college notices, and exam schedules |
| 7 | `#student/analytics` | My Academics (Attendance & Marks) | Student | Personal attendance percentage, daily attendance status (after 9:00 AM IST), subject-wise marks, and AI performance insights |
| 8 | `#student/profile` | Student Profile & Settings | Student | View verified Register Number, department/section, change password, and manage Web Push / notification preferences |
| 9 | `#student/ai` | Student AI Hub | Student | 25-tool AI Study Assistant with persistent conversation threads, daily quota indicator, OCR Scan & Solve, and export |
| 10 | `#admin/dashboard` | Central Operations Console | Admin | 4 KPI cards (Students, Faculty, Materials/Notices, Timetable/Events), Live AI Classroom Hub, Recent Notices, Online Students, System Activity log |
| 11 | `#admin/analytics` | Master Academic Analytics | Admin | Institutional academic KPIs, Daily Attendance marking (Class/Section/Date + 9 AM IST), Exam Marks entry, and SheetJS Excel Import with preview modal |
| 12 | `#staff/dashboard` | Staff Academic Dashboard | Staff / Faculty | Scoped academic analytics, attendance marking, and marks management for assigned classes and subjects |
| 13 | `#admin/students` | Student Directory & Enrollment | Admin | Searchable/filterable student directory, Add/Edit/Deactivate/Delete students, CSV export, and Faculty Teaching Schedule viewer |
| 14 | `#admin/teachers` | Faculty & Teacher Management | Admin | Add/Edit/Remove professors, assign courses and rooms, set Staff Portal passwords, and inspect weekly teaching loads |
| 15 | `#admin/resources` | Materials, Assignments & Notices | Admin | Upload/Edit/Delete study materials, post assignments, publish notices, and manage Exam Schedules & Web Push Notification templates |
| 16 | `#admin/timetable` | Timetable & Campus Events | Admin | Manage 35+ weekly class slots, upload/preview official college timetable image, and schedule campus events |
| 17 | `#admin/settings` | College Settings & Security | Admin | Configure institution metadata, attendance thresholds, change Admin password, and inspect server/Supabase sync status |
| 18 | `#admin/ai` | Admin AI Hub | Admin | 25-tool AI Assistant tailored for administrative workflows, lesson planning, notice drafting, and academic analysis |
| 19 | `#teacher/ai` | Teacher AI Hub | Staff / Admin | 25-tool AI Assistant for faculty lecture prep, quiz generation, and student feedback |
