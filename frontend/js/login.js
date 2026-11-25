/**
 * HostelOS - Login & Passwordless Student Email OTP Authentication Controller
 */

let activeMode = 'admin'; // 'admin' | 'student-login' | 'student-signup'
let pendingOtpContext = null; // { purpose: 'login' | 'signup', identifier?, rollNo?, email?, maskedEmail? }
let expiryTimerId = null;
let resendTimerId = null;

function maskEmailDisplay(email) {
  const normalized = String(email || '').trim().toLowerCase();
  const atIdx = normalized.indexOf('@');
  if (atIdx <= 0) return 'your registered email';
  const local = normalized.slice(0, atIdx);
  const domain = normalized.slice(atIdx + 1);
  return local.length <= 2 ? `${local[0]}***@${domain}` : `${local.slice(0, 2)}***@${domain}`;
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const sessionRes = await HostelAPI.request('/api/auth/session', { skipAuthRedirect: true });
    if (sessionRes.authenticated && sessionRes.user) {
      window.location.href = '/index.html';
      return;
    }
  } catch (_e) {
    // Not signed in
  }

  const tabAdmin = document.getElementById('tabAdminLogin');
  const tabStudentLogin = document.getElementById('tabStudentLogin');
  const tabStudentSignup = document.getElementById('tabStudentSignup');

  const adminForm = document.getElementById('adminLoginForm');
  const studentLoginForm = document.getElementById('studentLoginRequestForm');
  const studentSignupForm = document.getElementById('studentSignupRequestForm');
  const otpVerifyForm = document.getElementById('otpVerifyForm');

  const alertBox = document.getElementById('authAlertBox');
  const portalHint = document.getElementById('loginPortalHint');

  function showAlert(message, type = 'error') {
    if (!alertBox) return;
    alertBox.className = `auth-alert-box ${type}`;
    alertBox.textContent = message;
    alertBox.style.display = 'block';
  }

  function clearAlert() {
    if (!alertBox) return;
    alertBox.style.display = 'none';
    alertBox.textContent = '';
  }

  function clearTimers() {
    if (expiryTimerId) { clearInterval(expiryTimerId); expiryTimerId = null; }
    if (resendTimerId) { clearInterval(resendTimerId); resendTimerId = null; }
  }

  function hideAllForms() {
    adminForm.style.display = 'none';
    studentLoginForm.style.display = 'none';
    studentSignupForm.style.display = 'none';
    otpVerifyForm.style.display = 'none';
  }

  function setMode(mode) {
    activeMode = mode;
    pendingOtpContext = null;
    clearTimers();
    clearAlert();
    hideAllForms();

    [tabAdmin, tabStudentLogin, tabStudentSignup].forEach((b) => b.classList.remove('active'));

    if (mode === 'admin') {
      tabAdmin.classList.add('active');
      adminForm.style.display = 'block';
      portalHint.textContent = 'Restricted to Hostel Administration';
    } else if (mode === 'student-login') {
      tabStudentLogin.classList.add('active');
      studentLoginForm.style.display = 'block';
      portalHint.textContent = 'Passwordless Student Sign-In via Email OTP';
    } else {
      tabStudentSignup.classList.add('active');
      studentSignupForm.style.display = 'block';
      portalHint.textContent = 'Verify Existing Student Record via Email OTP';
    }
  }

  function formatMmSs(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function startOtpTimers(expiresInSeconds = 300, cooldownSeconds = 60) {
    clearTimers();
    const expiryEl = document.getElementById('otpExpiryCountdown');
    const resendBtn = document.getElementById('otpResendBtn');
    const verifyBtn = document.getElementById('otpVerifySubmitBtn');

    let remainingExpiry = expiresInSeconds;
    let remainingCooldown = cooldownSeconds;

    if (verifyBtn) verifyBtn.disabled = false;
    if (expiryEl) {
      expiryEl.style.color = 'var(--text-muted)';
      expiryEl.textContent = `Expires in ${formatMmSs(remainingExpiry)}`;
    }

    expiryTimerId = setInterval(() => {
      remainingExpiry -= 1;
      if (remainingExpiry <= 0) {
        clearInterval(expiryTimerId);
        expiryTimerId = null;
        if (expiryEl) {
          expiryEl.style.color = 'var(--color-danger)';
          expiryEl.textContent = 'OTP expired. Please resend a new code.';
        }
        if (verifyBtn) verifyBtn.disabled = true;
        showAlert('Your verification code has expired. Click "Resend OTP" to get a new code.', 'error');
      } else if (expiryEl) {
        expiryEl.textContent = `Expires in ${formatMmSs(remainingExpiry)}`;
      }
    }, 1000);

    if (resendBtn) {
      resendBtn.disabled = true;
      resendBtn.textContent = `Resend OTP (${remainingCooldown}s)`;
      resendTimerId = setInterval(() => {
        remainingCooldown -= 1;
        if (remainingCooldown <= 0) {
          clearInterval(resendTimerId);
          resendTimerId = null;
          resendBtn.disabled = false;
          resendBtn.textContent = 'Resend OTP';
        } else {
          resendBtn.textContent = `Resend OTP (${remainingCooldown}s)`;
        }
      }, 1000);
    }
  }

  function openOtpStep(context, responseData) {
    const maskedEmail = responseData.maskedEmail || (context.email ? maskEmailDisplay(context.email) : 'your registered email');
    pendingOtpContext = { ...context, maskedEmail };
    hideAllForms();
    otpVerifyForm.style.display = 'block';
    document.getElementById('otpCodeInput').value = '';
    document.getElementById('otpCodeInput').focus();

    const titleEl = document.getElementById('otpContextTitle');
    const targetEl = document.getElementById('otpTargetDisplay');
    const verifyBtn = document.getElementById('otpVerifySubmitBtn');

    if (context.purpose === 'signup') {
      titleEl.textContent = 'Student Account Activation Email OTP';
      targetEl.textContent = `${context.rollNo} • ${maskedEmail}`;
      verifyBtn.textContent = 'Verify & Activate Account';
    } else {
      titleEl.textContent = 'Passwordless Student Sign-In Email OTP';
      targetEl.textContent = maskedEmail.includes('your registered') ? context.identifier : `${context.identifier} • ${maskedEmail}`;
      verifyBtn.textContent = 'Verify & Sign In';
    }

    showAlert(responseData.message || `Verification code sent to ${maskedEmail}.`, 'info');
    startOtpTimers(responseData.expiresInSeconds || 300, responseData.cooldownSeconds || 60);
  }

  tabAdmin.addEventListener('click', () => setMode('admin'));
  tabStudentLogin.addEventListener('click', () => setMode('student-login'));
  tabStudentSignup.addEventListener('click', () => setMode('student-signup'));

  document.getElementById('switchToSignupLink')?.addEventListener('click', (e) => {
    e.preventDefault();
    setMode('student-signup');
  });
  document.getElementById('switchToStudentLoginLink')?.addEventListener('click', (e) => {
    e.preventDefault();
    setMode('student-login');
  });

  // 1. Admin Login Submit (Unchanged)
  adminForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();

    const email = document.getElementById('adminEmail').value.trim();
    const password = document.getElementById('adminPassword').value;
    if (!email || !password) {
      showAlert('Please enter both administrator email and password.');
      return;
    }

    const btn = document.getElementById('adminSubmitBtn');
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Signing in...';

    try {
      await HostelAPI.request('/api/auth/admin/login', {
        method: 'POST',
        body: { email, password },
        skipAuthRedirect: true
      });
      window.location.href = '/index.html';
    } catch (err) {
      showAlert(err.message || 'Administrator authentication failed.');
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });

  // 2. Student Login Email OTP Request
  studentLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();

    const identifier = document.getElementById('studentLoginIdentifier').value.trim();
    if (!identifier) {
      showAlert('Please enter your registered email address or Roll Number.');
      return;
    }

    const btn = document.getElementById('studentLoginReqBtn');
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Sending OTP...';

    try {
      const res = await HostelAPI.request('/api/auth/student/login/request-otp', {
        method: 'POST',
        body: { identifier },
        skipAuthRedirect: true
      });
      openOtpStep({ purpose: 'login', identifier }, res);
    } catch (err) {
      showAlert(err.message || 'Could not send login OTP.');
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });

  // 3. Student Signup Email OTP Request
  studentSignupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();

    const rollNo = document.getElementById('signupRollNo').value.trim();
    const email = document.getElementById('signupEmail').value.trim();
    if (!rollNo || !email) {
      showAlert('Please enter both your Roll Number and registered Email Address.');
      return;
    }

    const btn = document.getElementById('studentSignupReqBtn');
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Verifying & Sending OTP...';

    try {
      const res = await HostelAPI.request('/api/auth/student/signup/request-otp', {
        method: 'POST',
        body: { rollNo, email },
        skipAuthRedirect: true
      });
      openOtpStep({ purpose: 'signup', rollNo, email }, res);
    } catch (err) {
      showAlert(err.message || 'Could not send verification OTP.');
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });

  // 4. Email OTP Verification Submit
  otpVerifyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();

    if (!pendingOtpContext) return;
    const otp = document.getElementById('otpCodeInput').value.trim();
    if (!/^\d{6}$/.test(otp)) {
      showAlert('Please enter the 6-digit numeric OTP.');
      return;
    }

    const btn = document.getElementById('otpVerifySubmitBtn');
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Verifying...';

    try {
      if (pendingOtpContext.purpose === 'signup') {
        await HostelAPI.request('/api/auth/student/signup/verify-otp', {
          method: 'POST',
          body: {
            rollNo: pendingOtpContext.rollNo,
            email: pendingOtpContext.email,
            otp
          },
          skipAuthRedirect: true
        });
      } else {
        await HostelAPI.request('/api/auth/student/login/verify-otp', {
          method: 'POST',
          body: {
            identifier: pendingOtpContext.identifier,
            otp
          },
          skipAuthRedirect: true
        });
      }

      clearTimers();
      showAlert('Email verified! Redirecting to your Student Portal...', 'success');
      window.location.href = '/index.html';
    } catch (err) {
      showAlert(err.message || 'OTP verification failed.');
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });

  // 5. Back & Resend Controls
  document.getElementById('otpBackBtn').addEventListener('click', () => {
    const mode = pendingOtpContext && pendingOtpContext.purpose === 'signup' ? 'student-signup' : 'student-login';
    setMode(mode);
  });

  document.getElementById('otpResendBtn').addEventListener('click', async () => {
    if (!pendingOtpContext) return;
    clearAlert();
    const resendBtn = document.getElementById('otpResendBtn');
    resendBtn.disabled = true;
    resendBtn.textContent = 'Sending...';

    try {
      const payload = pendingOtpContext.purpose === 'signup'
        ? { purpose: 'signup', rollNo: pendingOtpContext.rollNo, email: pendingOtpContext.email }
        : { purpose: 'login', identifier: pendingOtpContext.identifier };

      const res = await HostelAPI.request('/api/auth/student/otp/resend', {
        method: 'POST',
        body: payload,
        skipAuthRedirect: true
      });
      showAlert(res.message || 'A new OTP has been sent to your email.', 'info');
      startOtpTimers(res.expiresInSeconds || 300, res.cooldownSeconds || 60);
    } catch (err) {
      showAlert(err.message || 'Failed to resend OTP.');
      resendBtn.disabled = false;
      resendBtn.textContent = 'Resend OTP';
    }
  });
});
