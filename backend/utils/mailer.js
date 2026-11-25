const nodemailer = require('nodemailer');
const { AppError } = require('./errors');

function isPlaceholder(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return (
    !normalized ||
    normalized.includes('your-gmail') ||
    normalized.includes('your_') ||
    normalized.includes('replace_') ||
    normalized === 'changeme'
  );
}

function getSmtpConfig() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const from = String(process.env.SMTP_FROM || user || '').trim();

  return { host, port, user, pass, from };
}

function isSmtpConfigured() {
  const { host, port, user, pass, from } = getSmtpConfig();
  return (
    !isPlaceholder(host) &&
    Number.isInteger(port) &&
    port > 0 &&
    !isPlaceholder(user) &&
    !isPlaceholder(pass) &&
    !isPlaceholder(from)
  );
}

function createTransporter() {
  if (!isSmtpConfigured()) {
    throw new AppError(
      'Email OTP service (Gmail SMTP) is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in backend/.env.',
      503
    );
  }

  const { host, port, user, pass } = getSmtpConfig();
  const isLocalTest = host === '127.0.0.1' || host === 'localhost';

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    ...(isLocalTest ? { ignoreTLS: true } : {})
  });
}

async function sendOtpEmail({ to, recipientName, otp, purpose, expiresMinutes = 5 }) {
  const { from } = getSmtpConfig();
  const transporter = createTransporter();

  const isSignup = purpose === 'signup';
  const subject = isSignup
    ? 'HostelOS Student Portal - Account Activation OTP'
    : 'HostelOS Student Portal - Sign-In OTP';
  const actionLabel = isSignup ? 'verify and activate your Student Portal account' : 'sign in to your Student Portal account';

  const safeName = String(recipientName || 'Student').trim();
  const text = [
    `Hello ${safeName},`,
    '',
    `Your 6-digit HostelOS verification code to ${actionLabel} is: ${otp}`,
    '',
    `This code expires in ${expiresMinutes} minutes and can only be used once.`,
    'If you did not request this code, you can safely ignore this email.',
    '',
    '- HostelOS Administration'
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; color: #1e293b;">
      <h2 style="color: #2563eb; margin-bottom: 12px;">HostelOS Verification Code</h2>
      <p>Hello ${safeName.replace(/[<>&"']/g, '')},</p>
      <p>Use the following 6-digit code to ${actionLabel}:</p>
      <div style="margin: 20px 0; padding: 14px 20px; background: #f1f5f9; border-radius: 8px; text-align: center; font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #0f172a;">
        ${otp}
      </div>
      <p style="font-size: 13px; color: #475569;">This OTP expires in <strong>${expiresMinutes} minutes</strong> and can only be used once.</p>
      <p style="font-size: 12px; color: #64748b;">If you did not request this verification code, please ignore this email.</p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from,
      to,
      subject,
      text,
      html
    });
  } catch (_err) {
    throw new AppError('Failed to deliver OTP email via SMTP. Check Gmail SMTP settings and App Password.', 503);
  }
}

module.exports = {
  isSmtpConfigured,
  sendOtpEmail
};

