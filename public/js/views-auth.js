import { store } from './store.js';
import { esc, showToast, openModal, closeModal, renderSyncPill, getBrandLogoUrl } from './ui.js';

function openForgotPasswordModal(role = 'student') {
  const isAdmin = role === 'admin';
  openModal(`
    <div class="rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden max-w-md w-full mx-auto">
      <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[#2563EB] text-[20px]">lock_reset</span>
          <h2 class="font-headline text-base font-bold text-[#0F172A]">${isAdmin ? 'Administrator Recovery' : 'Reset Student Password'}</h2>
        </div>
        <button id="closeForgotModalBtn" type="button" aria-label="Close modal" class="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60">
          <span class="material-symbols-outlined text-[18px]">close</span>
        </button>
      </div>
      <form id="forgotPwdModalForm" novalidate class="p-5 space-y-4">
        <p class="text-xs text-slate-600 leading-relaxed">
          ${isAdmin
            ? 'Enter your administrator name or staff email to view institutional recovery instructions.'
            : 'Enter your Register Number, Institutional Email, or Full Name. A recovery request will be logged for your Administrator.'}
        </p>
        <div>
          <label for="forgotIdentifierInput" class="block text-xs font-medium text-slate-700 mb-1.5">${isAdmin ? 'Administrator Name or Email' : 'Register No., Email, or Full Name'}</label>
          <input id="forgotIdentifierInput" type="text" required placeholder="${isAdmin ? 'e.g. Naveen Kumar' : 'e.g. 24CSE001 or student@college.edu'}" class="aura-input" />
        </div>
        <div id="forgotPwdResult" class="hidden p-3 rounded-xl text-xs leading-relaxed border"></div>
        <div class="flex items-center justify-end gap-2 pt-1">
          <button id="cancelForgotModalBtn" type="button" class="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50">Close</button>
          <button id="submitForgotModalBtn" type="submit" class="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold">Request Recovery</button>
        </div>
      </form>
    </div>
  `, (host) => {
    host.querySelector('#closeForgotModalBtn')?.addEventListener('click', closeModal);
    host.querySelector('#cancelForgotModalBtn')?.addEventListener('click', closeModal);
    const form = host.querySelector('#forgotPwdModalForm');
    const inp = host.querySelector('#forgotIdentifierInput');
    const resBox = host.querySelector('#forgotPwdResult');
    const subBtn = host.querySelector('#submitForgotModalBtn');
    let busy = false;

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const val = (inp?.value || '').trim();
      if (!val) {
        inp?.setAttribute('aria-invalid', 'true');
        resBox.className = 'p-3 rounded-xl text-xs leading-relaxed border bg-rose-50 border-rose-200 text-rose-700';
        resBox.textContent = 'Please enter your Register Number, Email, or Name.';
        resBox.classList.remove('hidden');
        return;
      }
      inp?.removeAttribute('aria-invalid');
      busy = true;
      subBtn.disabled = true;
      subBtn.textContent = 'Submitting...';
      try {
        const res = await store.requestPasswordReset(val, role);
        if (res.ok) {
          resBox.className = 'p-3 rounded-xl text-xs leading-relaxed border bg-emerald-50 border-emerald-200 text-emerald-800';
          resBox.textContent = res.message || 'Recovery request processed.';
        } else {
          resBox.className = 'p-3 rounded-xl text-xs leading-relaxed border bg-rose-50 border-rose-200 text-rose-700';
          resBox.textContent = res.error || 'Unable to process request.';
        }
        resBox.classList.remove('hidden');
      } finally {
        busy = false;
        subBtn.disabled = false;
        subBtn.textContent = 'Request Recovery';
      }
    });
  });
}

function bindPasswordToggle(btn, input) {
  if (!btn || !input) return;
  btn.addEventListener('click', () => {
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    const icon = btn.querySelector('.material-symbols-outlined');
    if (icon) icon.textContent = isHidden ? 'visibility_off' : 'visibility';
    btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    btn.setAttribute('aria-pressed', String(isHidden));
  });
}

/* =========================================================================
   ANIMATED WELCOME SCREEN (#welcome)
   ========================================================================= */
export function renderWelcomeView(container) {
  const { settings } = store.state;
  container.innerHTML = `
    <div class="min-h-screen relative overflow-hidden bg-gradient-to-br from-[#0F172A] via-[#1E1B4B] to-[#312E81] text-white flex flex-col items-center justify-center p-6">
      <!-- Ambient Animated Background Elements -->
      <div class="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-[#2563EB]/25 blur-3xl welcome-orb"></div>
      <div class="pointer-events-none absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-[#7C3AED]/25 blur-3xl welcome-orb" style="animation-delay: 2.5s;"></div>

      <div class="relative z-10 max-w-md w-full text-center space-y-6">
        <!-- STEP 1: LOGO INTRO -->
        <div class="relative inline-flex items-center justify-center mx-auto welcome-logo-reveal">
          <div class="absolute inset-0 rounded-3xl bg-gradient-to-tr from-[#2563EB] to-[#7C3AED] blur-xl welcome-glow"></div>
          <div class="relative w-24 h-24 rounded-3xl bg-gradient-to-tr from-[#2563EB] via-[#4F46E5] to-[#7C3AED] p-[3px] shadow-2xl">
            <div class="w-full h-full rounded-[21px] bg-white flex items-center justify-center overflow-hidden">
              <img src="${esc(getBrandLogoUrl(settings))}" class="w-full h-full object-cover" alt="MAHENDRA ONE Logo" />
            </div>
          </div>
        </div>

        <div class="space-y-2 welcome-text-rise">
          <p class="font-code text-[11px] tracking-[0.28em] uppercase text-blue-200 font-semibold">MAHENDRA EDUCATIONAL INSTITUTIONS</p>
          <h1 class="font-headline text-2xl sm:text-3xl font-bold tracking-tight text-white">MAHENDRA ONE</h1>
          <p class="text-xs sm:text-sm text-blue-100/90 font-medium">Mahendra Engineering College • Unified Digital Campus</p>
        </div>

        <!-- STEP 2: CONTINUE SCREEN -->
        <div id="welcomeContinueCard" class="rounded-2xl bg-white/10 backdrop-blur-xl border border-white/15 p-6 space-y-4 shadow-2xl welcome-text-rise-delay">
          <div class="space-y-1">
            <h2 class="font-headline text-lg font-bold text-white">Welcome to MAHENDRA ONE</h2>
            <p class="text-xs text-blue-100/85">Your academic portal, simplified.</p>
          </div>
          <button id="welcomeContinueBtn" type="button" class="btn-3d w-full py-3 rounded-xl bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] hover:brightness-110 text-white font-label font-semibold text-sm shadow-lg flex items-center justify-center gap-2 transition-all">
            <span>Continue</span>
            <span class="material-symbols-outlined text-[18px]">arrow_forward</span>
          </button>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#welcomeContinueBtn')?.addEventListener('click', () => {
    try { localStorage.setItem('live_ai_welcome_seen', '1'); } catch {}
    window.location.hash = '#auth';
  });
}

/* =========================================================================
   STUDENT LOGIN & REGISTRATION (#auth)
   ========================================================================= */
export function renderAuthView(container) {
  const { settings } = store.state;
  const departments = settings.departments || [];
  const programs = settings.programs || [];
  const domain = settings.domain || 'college.edu';

  container.innerHTML = `
    <div class="aura-auth-shell">
      <div class="aura-auth-card px-7 sm:px-8 pt-8 pb-7">
        <div class="aura-card-top-glow"></div>
        <div class="aura-card-top-grid"></div>

        <div class="relative z-10 space-y-5">
          <!-- Brand + Title -->
          <div class="text-center space-y-2">
            <div class="flex justify-center mb-1">${renderSyncPill()}</div>
            <div class="inline-flex items-center justify-center gap-2">
              <img src="${esc(getBrandLogoUrl(settings))}" class="w-7 h-7 rounded-lg object-cover shadow-xs" alt="MAHENDRA ONE Logo" />
              <span class="text-[15px] font-semibold text-[#111827] tracking-[-0.01em]">${esc(settings.shortName === 'Live AI Classroom' ? 'MAHENDRA ONE' : (settings.shortName || 'MAHENDRA ONE'))}</span>
            </div>
            <h1 id="authHeadline" class="text-[28px] sm:text-[30px] font-bold text-[#111827] tracking-[-0.03em] leading-tight">Welcome back</h1>
            <p id="authSubhead" class="text-[13.5px] text-[#6B7280] font-normal">Please enter your details to sign in</p>
          </div>

          <!-- Clean Segmented Switcher -->
          <div class="grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-[#F3F4F6] border border-[#E5E7EB]">
            <button id="loginTabBtn" type="button" class="py-2 rounded-[8px] bg-white text-[#111827] text-xs font-semibold shadow-xs transition-all">
              Student Sign In
            </button>
            <button id="registerTabBtn" type="button" class="py-2 rounded-[8px] text-[#6B7280] hover:text-[#111827] text-xs font-medium transition-all">
              New Registration
            </button>
          </div>

          <!-- STUDENT LOGIN PANEL -->
          <div id="loginPanel" class="space-y-4">
            <div id="studentLoginError" role="alert" class="hidden p-3 rounded-[10px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <span class="material-symbols-outlined text-[16px] text-rose-600 shrink-0">error</span>
              <span id="studentLoginErrorText"></span>
            </div>

            <form id="studentLoginForm" novalidate class="space-y-4">
              <div>
                <label for="loginIdentifier" class="block text-[12.5px] font-medium text-[#374151] mb-1.5">Register No., Email, or Full Name</label>
                <input id="loginIdentifier" type="text" autocomplete="username" placeholder="Your Register No. or Email" class="aura-input" />
              </div>

              <div>
                <label for="loginPassword" class="block text-[12.5px] font-medium text-[#374151] mb-1.5">Password</label>
                <div class="relative flex items-center">
                  <input id="loginPassword" type="password" autocomplete="current-password" placeholder="••••••••••" class="aura-input pr-11" />
                  <button id="togglePwdBtn" type="button" aria-label="Show password" aria-pressed="false" class="absolute right-2 w-8 h-8 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#111827] transition-colors touch-manipulation">
                    <span class="material-symbols-outlined text-[19px]">visibility</span>
                  </button>
                </div>
              </div>

              <div class="flex items-center justify-between text-[13px]">
                <label class="inline-flex items-center gap-2 text-[#374151] cursor-pointer select-none">
                  <input id="rememberMeChk" type="checkbox" checked class="w-4 h-4 rounded-[4px] border-[#D1D5DB] text-[#111827] focus:ring-[#111827]/20" />
                  <span>Remember me</span>
                </label>
                <button id="forgotPwdBtn" type="button" class="font-medium text-[#111827] underline underline-offset-2 hover:text-[#2563EB]">Forgot password?</button>
              </div>

              <button id="studentLoginSubmitBtn" type="submit" class="aura-btn flex items-center justify-center gap-2">
                <span id="studentLoginBtnIcon" class="hidden material-symbols-outlined text-[16px]">login</span>
                <span id="studentLoginBtnText">Sign in</span>
              </button>
            </form>

            <div class="aura-divider">OR</div>

            <div class="text-center space-y-2.5">
              <p class="text-[13px] text-[#6B7280]">
                Don't have an account? <button id="switchToRegLink" type="button" class="font-semibold text-[#111827] hover:underline">Sign up</button>
              </p>
              <div>
                <a href="#admin/login" class="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#6B7280] hover:text-[#111827] transition-colors">
                  <span class="material-symbols-outlined text-[15px]">admin_panel_settings</span>
                  <span>Administrator / Staff Sign In →</span>
                </a>
              </div>
            </div>
          </div>

          <!-- STUDENT REGISTER PANEL -->
          <div id="registerPanel" class="hidden space-y-3.5">
            <div id="studentRegError" role="alert" class="hidden p-3 rounded-[10px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <span class="material-symbols-outlined text-[16px] text-rose-600 shrink-0">error</span>
              <span id="studentRegErrorText"></span>
            </div>

            <form id="studentRegisterForm" class="space-y-3">
              <div>
                <label for="regName" class="block text-[12.5px] font-medium text-[#374151] mb-1">Full Name</label>
                <input id="regName" type="text" required placeholder="Enter full name" class="aura-input" />
              </div>

              <div>
                <label for="regEmail" class="block text-[12.5px] font-medium text-[#374151] mb-1">Institutional Email</label>
                <input id="regEmail" type="email" required placeholder="student@${esc(domain)}" class="aura-input" />
              </div>

              <div>
                <label for="regPhone" class="block text-[12.5px] font-medium text-[#374151] mb-1">Phone Number</label>
                <input id="regPhone" type="tel" autocomplete="tel" placeholder="e.g. +91 9876543210" pattern="[0-9+\-\s()]{7,15}" class="aura-input" />
              </div>

              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label for="regNo" class="block text-[12.5px] font-medium text-[#374151] mb-1">Register Number</label>
                  <input id="regNo" type="text" required placeholder="Register no." class="aura-input" />
                </div>
                <div>
                  <label for="regSection" class="block text-[12.5px] font-medium text-[#374151] mb-1">Section</label>
                  <input id="regSection" type="text" value="Sec A" placeholder="e.g. Sec A" class="aura-input" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label for="regDept" class="block text-[12.5px] font-medium text-[#374151] mb-1">Department</label>
                  ${departments.length > 0 ? `
                    <select id="regDept" required class="aura-input">
                      <option value="">Select department</option>
                      ${departments.map((d) => `<option value="${esc(d.shortName || d.name)}">${esc(d.shortName || d.name)}</option>`).join('')}
                    </select>
                  ` : `
                    <input id="regDept" type="text" required placeholder="Department" class="aura-input" />
                  `}
                </div>
                <div>
                  <label for="regYear" class="block text-[12.5px] font-medium text-[#374151] mb-1">Year</label>
                  <select id="regYear" class="aura-input">
                    <option>Year 1</option>
                    <option>Year 2</option>
                    <option>Year 3</option>
                    <option>Year 4</option>
                  </select>
                </div>
              </div>

              ${programs.length > 0 ? `
                <div>
                  <label for="regProgram" class="block text-[12.5px] font-medium text-[#374151] mb-1">Academic Program</label>
                  <select id="regProgram" class="aura-input">
                    <option value="">Select program</option>
                    ${programs.map((p) => `<option value="${esc(p.code ? `${p.code} — ${p.name}` : p.name)}">${esc(p.code ? `${p.code} — ${p.name}` : p.name)}</option>`).join('')}
                  </select>
                </div>
              ` : ''}

              <div>
                <label for="regPassword" class="block text-[12.5px] font-medium text-[#374151] mb-1">Create Password</label>
                <div class="relative flex items-center">
                  <input id="regPassword" type="password" required minlength="6" placeholder="Minimum 6 characters" class="aura-input pr-11" />
                  <button id="toggleRegPwdBtn" type="button" aria-label="Show password" class="absolute right-2 w-8 h-8 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#111827] transition-colors">
                    <span class="material-symbols-outlined text-[19px]">visibility</span>
                  </button>
                </div>
              </div>

              <button id="studentRegSubmitBtn" type="submit" class="aura-btn flex items-center justify-center gap-2 mt-1">
                <span id="studentRegBtnText">Register &amp; Sign in</span>
              </button>
            </form>

            <p class="text-center text-[13px] text-[#6B7280] pt-1">
              Already have an account? <button id="switchToLoginLink" type="button" class="font-semibold text-[#111827] hover:underline">Sign in</button>
            </p>
          </div>
        </div>
      </div>

      <footer class="text-center mt-5 space-y-1">
        <p class="text-[11px] text-[#9CA3AF]">${esc(settings.collegeName || 'Mahendra Engineering College')} • MAHENDRA ONE</p>
      </footer>
    </div>
  `;

  const loginPanel = container.querySelector('#loginPanel');
  const registerPanel = container.querySelector('#registerPanel');
  const loginTabBtn = container.querySelector('#loginTabBtn');
  const registerTabBtn = container.querySelector('#registerTabBtn');
  const authHeadline = container.querySelector('#authHeadline');
  const authSubhead = container.querySelector('#authSubhead');

  function showTab(tab) {
    const activeCls = ['bg-white', 'text-[#111827]', 'font-semibold', 'shadow-xs'];
    const inactiveCls = ['text-[#6B7280]', 'font-medium', 'hover:text-[#111827]'];
    if (tab === 'login') {
      loginPanel.classList.remove('hidden');
      registerPanel.classList.add('hidden');
      loginTabBtn.classList.add(...activeCls);
      loginTabBtn.classList.remove(...inactiveCls);
      registerTabBtn.classList.remove(...activeCls);
      registerTabBtn.classList.add(...inactiveCls);
      if (authHeadline) authHeadline.textContent = 'Welcome back';
      if (authSubhead) authSubhead.textContent = 'Please enter your details to sign in';
    } else {
      loginPanel.classList.add('hidden');
      registerPanel.classList.remove('hidden');
      registerTabBtn.classList.add(...activeCls);
      registerTabBtn.classList.remove(...inactiveCls);
      loginTabBtn.classList.remove(...activeCls);
      loginTabBtn.classList.add(...inactiveCls);
      if (authHeadline) authHeadline.textContent = 'Create account';
      if (authSubhead) authSubhead.textContent = 'Enter your academic details to register';
    }
  }

  loginTabBtn.addEventListener('click', () => showTab('login'));
  registerTabBtn.addEventListener('click', () => showTab('register'));
  container.querySelector('#switchToRegLink')?.addEventListener('click', () => showTab('register'));
  container.querySelector('#switchToLoginLink')?.addEventListener('click', () => showTab('login'));

  bindPasswordToggle(container.querySelector('#togglePwdBtn'), container.querySelector('#loginPassword'));
  bindPasswordToggle(container.querySelector('#toggleRegPwdBtn'), container.querySelector('#regPassword'));

  container.querySelector('#forgotPwdBtn').addEventListener('click', () => {
    openForgotPasswordModal('student');
  });

  // Student Login with full validation, loading state & duplicate-submit guard
  let loginInFlight = false;
  const loginErrBox = container.querySelector('#studentLoginError');
  const loginErrText = container.querySelector('#studentLoginErrorText');
  const loginBtn = container.querySelector('#studentLoginSubmitBtn');
  const loginBtnIcon = container.querySelector('#studentLoginBtnIcon');
  const loginBtnText = container.querySelector('#studentLoginBtnText');

  const showLoginErr = (msg, invalidInput = null) => {
    loginErrText.textContent = msg;
    loginErrBox.classList.remove('hidden');
    if (invalidInput) invalidInput.setAttribute('aria-invalid', 'true');
  };
  const clearLoginErr = () => {
    loginErrBox.classList.add('hidden');
    container.querySelector('#loginIdentifier')?.removeAttribute('aria-invalid');
    container.querySelector('#loginPassword')?.removeAttribute('aria-invalid');
  };

  container.querySelector('#loginIdentifier').addEventListener('input', clearLoginErr);
  container.querySelector('#loginPassword').addEventListener('input', clearLoginErr);

  container.querySelector('#studentLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (loginInFlight) return;
    clearLoginErr();

    const ident = container.querySelector('#loginIdentifier').value.replace(/\s+/g, ' ').trim();
    const pwd = container.querySelector('#loginPassword').value;

    if (!ident) {
      showLoginErr('Please enter your register number, email, or name', container.querySelector('#loginIdentifier'));
      return;
    }
    if (!pwd) {
      showLoginErr('Please enter your password', container.querySelector('#loginPassword'));
      return;
    }

    loginInFlight = true;
    loginBtn.disabled = true;
    loginBtnIcon.textContent = 'progress_activity';
    loginBtnIcon.classList.add('animate-spin');
    loginBtnText.textContent = 'Signing In...';

    try {
      const result = await store.loginStudent(ident, pwd);
      if (!result.ok) {
        showLoginErr(result.error || 'Incorrect Password');
        return;
      }
      showToast(`Welcome, ${result.student.name}!`, 'success');
      window.location.hash = '#student/home';
    } catch {
      showLoginErr('Unable to reach authentication server.');
    } finally {
      loginInFlight = false;
      loginBtn.disabled = false;
      loginBtnIcon.textContent = 'login';
      loginBtnIcon.classList.remove('animate-spin');
      loginBtnText.textContent = 'Sign In to Student Portal';
    }
  });

  // Student Registration via backend
  let regInFlight = false;
  const regErrBox = container.querySelector('#studentRegError');
  const regErrText = container.querySelector('#studentRegErrorText');
  const regBtn = container.querySelector('#studentRegSubmitBtn');
  const regBtnText = container.querySelector('#studentRegBtnText');

  container.querySelector('#studentRegisterForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (regInFlight) return;
    regErrBox.classList.add('hidden');

    const payload = {
      name: container.querySelector('#regName').value.trim(),
      email: container.querySelector('#regEmail').value.trim(),
      phone: (container.querySelector('#regPhone')?.value || '').trim(),
      regNo: container.querySelector('#regNo').value.trim().toUpperCase(),
      section: container.querySelector('#regSection').value.trim() || 'Sec A',
      department: container.querySelector('#regDept').value.trim(),
      program: container.querySelector('#regProgram')?.value || '',
      year: container.querySelector('#regYear').value,
      password: container.querySelector('#regPassword').value,
    };

    // Client-side validation
    if (!payload.name) { regErrText.textContent = 'Full name is required'; regErrBox.classList.remove('hidden'); return; }
    if (!payload.email || !payload.email.includes('@')) { regErrText.textContent = 'A valid institutional email is required'; regErrBox.classList.remove('hidden'); return; }
    if (!payload.regNo) { regErrText.textContent = 'Register number is required'; regErrBox.classList.remove('hidden'); return; }
    if (payload.phone) {
      const digits = payload.phone.replace(/[^0-9]/g, '');
      if (digits.length < 7 || digits.length > 15) { regErrText.textContent = 'Phone number must be 7-15 digits'; regErrBox.classList.remove('hidden'); return; }
    }
    if (!payload.password || payload.password.length < 6) { regErrText.textContent = 'Password must be at least 6 characters'; regErrBox.classList.remove('hidden'); return; }

    regInFlight = true;
    regBtn.disabled = true;
    regBtnText.textContent = 'Creating Account...';

    try {
      const result = await store.registerStudentAccount(payload);
      if (!result.ok) {
        regErrText.textContent = result.error || 'Registration failed';
        regErrBox.classList.remove('hidden');
        return;
      }
      showToast(`Registered & signed in as ${result.student.name}!`, 'success');
      window.location.hash = '#student/home';
    } catch {
      regErrText.textContent = 'Unable to reach authentication server.';
      regErrBox.classList.remove('hidden');
    } finally {
      regInFlight = false;
      regBtn.disabled = false;
      regBtnText.textContent = 'Register & Sign In';
    }
  });
}

/* =========================================================================
   SEPARATE ADMINISTRATOR LOGIN PAGE (#admin/login)
   ========================================================================= */
export function renderAdminLoginView(container) {
  const { settings } = store.state;

  // If already authenticated as admin, go straight to Admin Dashboard
  if (store.isAdminAuthenticated()) {
    window.location.hash = '#admin/dashboard';
    return;
  }

  container.innerHTML = `
    <div class="aura-auth-shell">
      <div class="aura-auth-card px-7 sm:px-8 pt-8 pb-7">
        <div class="aura-card-top-glow"></div>
        <div class="aura-card-top-grid"></div>

        <div class="relative z-10 space-y-5">
          <div class="text-center space-y-2">
            <div class="flex justify-center mb-1">${renderSyncPill()}</div>
            <div class="inline-flex items-center justify-center gap-2">
              <img src="${esc(getBrandLogoUrl(settings))}" class="w-7 h-7 rounded-lg object-cover shadow-xs" alt="MAHENDRA ONE Logo" />
              <span class="text-[15px] font-semibold text-[#111827] tracking-[-0.01em]">${esc(settings.shortName === 'Live AI Classroom' ? 'MAHENDRA ONE' : (settings.shortName || 'MAHENDRA ONE'))}</span>
            </div>
            <h1 id="adminHeadline" class="text-[28px] sm:text-[30px] font-bold text-[#111827] tracking-[-0.03em] leading-tight">Admin sign in</h1>
            <p class="text-[13.5px] text-[#6B7280] font-normal">Restricted to authorized administrators &amp; faculty</p>
          </div>

          <div class="grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-[#F3F4F6] border border-[#E5E7EB]">
            <button id="modeAdminBtn" type="button" class="py-2 rounded-[8px] bg-white text-[#111827] text-xs font-semibold shadow-xs transition-all">Administrator</button>
            <button id="modeStaffBtn" type="button" class="py-2 rounded-[8px] text-[#6B7280] hover:text-[#111827] text-xs font-medium transition-all">Staff / Faculty</button>
          </div>

          <div id="adminLoginError" role="alert" class="hidden p-3 rounded-[10px] bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
            <span class="material-symbols-outlined text-[16px] text-rose-600 shrink-0">error</span>
            <span id="adminLoginErrorText"></span>
          </div>

          <form id="adminLoginForm" novalidate class="space-y-4">
            <div>
              <label for="adminNameInput" class="block text-[12.5px] font-medium text-[#374151] mb-1.5">Administrator Name</label>
              <input id="adminNameInput" type="text" autocomplete="username" placeholder="Enter administrator name" class="aura-input" />
            </div>

            <div>
              <label for="adminPwdInput" class="block text-[12.5px] font-medium text-[#374151] mb-1.5">Password</label>
              <div class="relative flex items-center">
                <input id="adminPwdInput" type="password" autocomplete="current-password" placeholder="••••••••••" class="aura-input pr-11" />
                <button id="toggleAdminPwdBtn" type="button" aria-label="Show password" aria-pressed="false" class="absolute right-2 w-8 h-8 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#111827] transition-colors touch-manipulation">
                  <span class="material-symbols-outlined text-[19px]">visibility</span>
                </button>
              </div>
            </div>

            <div class="flex justify-end">
              <button id="adminForgotPwdBtn" type="button" class="text-[12px] font-medium text-[#6B7280] underline underline-offset-2 hover:text-[#2563EB]">Forgot password?</button>
            </div>

            <button id="adminLoginSubmitBtn" type="submit" class="aura-btn flex items-center justify-center gap-2">
              <span id="adminLoginBtnIcon" class="hidden material-symbols-outlined text-[16px]">shield_person</span>
              <span id="adminLoginBtnText">Sign In as Administrator</span>
            </button>
          </form>

          <div class="aura-divider">OR</div>

          <div class="text-center">
            <a href="#auth" class="text-[13px] font-medium text-[#6B7280] hover:text-[#111827] transition-colors">
              Student account? <span class="font-semibold text-[#111827] underline underline-offset-2">Sign in</span>
            </a>
          </div>
        </div>
      </div>

      <footer class="text-center mt-5">
        <p class="text-[11px] text-[#9CA3AF]">${esc(settings.collegeName || 'Mahendra Engineering College')} • MAHENDRA ONE</p>
      </footer>
    </div>
  `;

  bindPasswordToggle(container.querySelector('#toggleAdminPwdBtn'), container.querySelector('#adminPwdInput'));
  container.querySelector('#adminForgotPwdBtn')?.addEventListener('click', () => {
    openForgotPasswordModal('admin');
  });

  let inFlight = false;
  let loginRole = 'admin';
  const errBox = container.querySelector('#adminLoginError');
  const errText = container.querySelector('#adminLoginErrorText');
  const submitBtn = container.querySelector('#adminLoginSubmitBtn');
  const btnIcon = container.querySelector('#adminLoginBtnIcon');
  const btnText = container.querySelector('#adminLoginBtnText');
  const modeAdminBtn = container.querySelector('#modeAdminBtn');
  const modeStaffBtn = container.querySelector('#modeStaffBtn');
  const nameInp = container.querySelector('#adminNameInput');

  const setRoleMode = (r) => {
    loginRole = r;
    const activeCls = 'py-2 rounded-[8px] bg-white text-[#111827] text-xs font-semibold shadow-xs transition-all';
    const inactiveCls = 'py-2 rounded-[8px] text-[#6B7280] hover:text-[#111827] text-xs font-medium transition-all';
    const hl = container.querySelector('#adminHeadline');
    if (r === 'staff') {
      modeStaffBtn.className = activeCls;
      modeAdminBtn.className = inactiveCls;
      if (hl) hl.textContent = 'Staff sign in';
      nameInp.placeholder = 'Enter staff email or name';
      btnText.textContent = 'Sign In as Staff / Faculty';
    } else {
      modeAdminBtn.className = activeCls;
      modeStaffBtn.className = inactiveCls;
      if (hl) hl.textContent = 'Admin sign in';
      nameInp.placeholder = 'Enter administrator name';
      btnText.textContent = 'Sign In as Administrator';
    }
  };
  modeAdminBtn?.addEventListener('click', () => setRoleMode('admin'));
  modeStaffBtn?.addEventListener('click', () => setRoleMode('staff'));

  const showErr = (msg) => { errText.textContent = msg; errBox.classList.remove('hidden'); };
  const clearErr = () => errBox.classList.add('hidden');

  nameInp.addEventListener('input', clearErr);
  container.querySelector('#adminPwdInput').addEventListener('input', clearErr);

  container.querySelector('#adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (inFlight) return;
    clearErr();

    const name = nameInp.value.trim();
    const pwd = container.querySelector('#adminPwdInput').value;

    if (!name) { showErr(loginRole === 'staff' ? 'Please enter staff email or name' : 'Please enter the administrator name'); return; }
    if (!pwd) { showErr('Please enter your password'); return; }

    inFlight = true;
    submitBtn.disabled = true;
    btnIcon.textContent = 'progress_activity';
    btnIcon.classList.add('animate-spin');
    btnText.textContent = 'Verifying Credentials...';

    try {
      if (loginRole === 'staff') {
        const result = await store.loginStaff(name, pwd);
        if (!result.ok) { showErr(result.error || 'Invalid staff credentials'); return; }
        showToast(`Signed in as Staff (${result.teacher?.name || name})`, 'success');
        window.location.hash = '#staff/dashboard';
      } else {
        const result = await store.loginAdmin(name, pwd);
        if (!result.ok) {
          showErr(result.error || 'Invalid administrator name or password');
          return;
        }
        showToast(`Signed in as Administrator (${result.admin?.name || name})`, 'success');
        window.location.hash = '#admin/dashboard';
      }
    } catch {
      showErr('Unable to reach authentication server.');
    } finally {
      inFlight = false;
      submitBtn.disabled = false;
      btnIcon.textContent = 'shield_person';
      btnIcon.classList.remove('animate-spin');
      btnText.textContent = loginRole === 'staff' ? 'Sign In as Staff / Faculty' : 'Sign In as Administrator';
    }
  });
}
