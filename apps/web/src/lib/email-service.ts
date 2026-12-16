import nodemailer from 'nodemailer';

export interface SendHodCredentialsEmailParams {
  name: string;
  email: string;
  temporaryPassword: string;
  departmentName?: string;
  loginUrl: string;
}

export interface SendAccountDeletedEmailParams {
  name: string;
  email: string;
  role: string;
}

export interface SendEmailResult {
  success: boolean;
  messageId?: string;
  mode: 'smtp' | 'resend' | 'development';
  recipient: string;
  error?: string;
  statusMessage?: string;
}

/**
 * Returns current email transport configuration status.
 */
export function getEmailTransportInfo() {
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();

  if (smtpUser && smtpPass) {
    const isGmail = process.env.SMTP_SERVICE?.trim() === 'gmail' || smtpHost?.includes('gmail');
    return {
      configured: true,
      provider: isGmail ? 'Gmail SMTP' : `Custom SMTP (${smtpHost || 'smtp'})`,
      sender: process.env.EMAIL_FROM?.trim() || smtpUser,
      mode: 'smtp' as const,
    };
  }

  if (resendKey) {
    return {
      configured: true,
      provider: 'Resend API',
      sender: process.env.EMAIL_FROM?.trim() || 'onboarding@resend.dev',
      mode: 'resend' as const,
    };
  }

  return {
    configured: false,
    provider: 'Local Development Simulator (Console)',
    sender: 'system@local',
    mode: 'development' as const,
  };
}

/**
 * Core email dispatcher with multi-transport support (Gmail, custom SMTP, Resend, or dev fallback).
 */
export async function sendRawMail(options: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<SendEmailResult> {
  const { to, subject, text, html } = options;
  const normalizedTo = to.trim();

  // 1. Try Resend if configured
  if (process.env.RESEND_API_KEY) {
    try {
      const fromEmail = process.env.EMAIL_FROM || 'EduVerse Admin <onboarding@resend.dev>';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [normalizedTo],
          subject,
          text,
          html,
        }),
      });

      const responseData = await res.json().catch(() => ({}));
      if (res.ok) {
        return {
          success: true,
          messageId: responseData.id,
          mode: 'resend',
          recipient: normalizedTo,
          statusMessage: `Email successfully delivered to ${normalizedTo} via Resend.`,
        };
      }
      console.warn('Resend API failed, trying SMTP or dev fallback:', responseData);
    } catch (err: any) {
      console.warn('Resend request failed:', err?.message);
    }
  }

  // 2. Try SMTP if credentials are provided
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  if (smtpUser && smtpPass) {
    try {
      const isGmail = process.env.SMTP_SERVICE?.trim() === 'gmail' || smtpHost?.includes('gmail');
      
      let transporter: any;
      if (isGmail) {
        transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            user: smtpUser,
            pass: smtpPass,
          },
        });
      } else {
        transporter = nodemailer.createTransport({
          host: smtpHost || 'smtp.gmail.com',
          port: parseInt(process.env.SMTP_PORT || '587', 10),
          secure: process.env.SMTP_SECURE === 'true' || process.env.SMTP_PORT === '465',
          auth: {
            user: smtpUser,
            pass: smtpPass,
          },
          tls: {
            rejectUnauthorized: false,
          },
        });
      }

      const fromAddress = process.env.EMAIL_FROM?.trim() || `"EduVerse Platform" <${smtpUser}>`;
      const info = await transporter.sendMail({
        from: fromAddress,
        to: normalizedTo,
        subject,
        text,
        html,
      });

      return {
        success: true,
        messageId: info.messageId,
        mode: 'smtp',
        recipient: normalizedTo,
        statusMessage: `Email successfully delivered to ${normalizedTo} via SMTP.`,
      };
    } catch (err: any) {
      console.error('SMTP email dispatch error:', err?.message);
      // If live SMTP was configured and explicitly failed, record error
      return {
        success: false,
        mode: 'smtp',
        recipient: normalizedTo,
        error: `SMTP dispatch failed: ${err?.message}`,
        statusMessage: `Could not deliver email to ${normalizedTo} via SMTP: ${err?.message}`,
      };
    }
  }

  // 3. Fallback: Local Development Simulator logger
  console.log(`
======================================================================
📧 [EDUVERSE EMAIL SIMULATOR — NO LIVE SMTP CONFIGURED]
To: ${normalizedTo}
Subject: ${subject}
----------------------------------------------------------------------
${text}
======================================================================
💡 To send real emails to ${normalizedTo}, configure SMTP_USER & SMTP_PASS in .env.local
`);

  return {
    success: true,
    mode: 'development',
    recipient: normalizedTo,
    statusMessage: `Development Mode: Email simulated. Configure SMTP in .env.local to send to real inbox.`,
  };
}

/**
 * Sends official HOD onboarding email with temporary login credentials.
 */
export async function sendHodCredentialsEmail(
  params: SendHodCredentialsEmailParams
): Promise<SendEmailResult> {
  const { name, email, temporaryPassword, departmentName, loginUrl } = params;

  const subject = `Welcome to EduVerse — Your HOD Account Credentials`;
  const text = `
Dear ${name},

Your Head of Department (HOD) account on EduVerse has been created by the Campus Administrator${departmentName ? ` for the Department of ${departmentName}` : ''}.

Here are your temporary login details:
- Portal URL: ${loginUrl}
- Role: Head of Department (HOD)
- Email: ${email}
- Temporary Password: ${temporaryPassword}

IMPORTANT SECURITY NOTICE:
For your protection, you will be prompted to change your temporary password immediately upon your first sign-in.

Best regards,
EduVerse Campus Administration Team
`.trim();

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .card { max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: #0f172a; padding: 28px 32px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.025em; }
    .header p { margin: 6px 0 0 0; font-size: 12px; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; }
    .content { padding: 32px; }
    .greeting { font-size: 15px; font-weight: 600; margin-bottom: 12px; }
    .body-text { font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 24px; }
    .creds-box { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 12px; padding: 20px; margin-bottom: 24px; }
    .cred-row { margin-bottom: 10px; font-size: 13px; }
    .cred-row:last-child { margin-bottom: 0; }
    .cred-label { font-weight: 600; color: #475569; width: 130px; display: inline-block; }
    .cred-value { font-family: monospace; font-size: 14px; color: #0f172a; font-weight: 700; }
    .notice { background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 16px; font-size: 12px; color: #92400e; margin-bottom: 24px; line-height: 1.5; }
    .btn { display: inline-block; background: #4f46e5; color: #ffffff !important; padding: 12px 24px; border-radius: 10px; font-weight: 600; font-size: 14px; text-decoration: none; text-align: center; }
    .footer { padding: 20px 32px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11px; color: #94a3b8; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>EduVerse Campus Portal</h1>
      <p>Higher Education Platform</p>
    </div>
    <div class="content">
      <div class="greeting">Dear ${name},</div>
      <p class="body-text">
        An official Head of Department (HOD) account has been created for you${departmentName ? ` for <strong>${departmentName}</strong>` : ''} on the EduVerse platform.
      </p>

      <div class="creds-box">
        <div class="cred-row">
          <span class="cred-label">Login Portal:</span>
          <span><a href="${loginUrl}" style="color: #4f46e5; text-decoration: none;">${loginUrl}</a></span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Portal Role:</span>
          <span>Head of Department (HOD)</span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Username / Email:</span>
          <span class="cred-value">${email}</span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Temp Password:</span>
          <span class="cred-value" style="background: #e2e8f0; padding: 2px 8px; border-radius: 4px;">${temporaryPassword}</span>
        </div>
      </div>

      <div class="notice">
        <strong>Security Policy:</strong> You will be required to create your permanent password immediately upon your first login.
      </div>

      <div style="text-align: center; margin-bottom: 8px;">
        <a href="${loginUrl}" class="btn">Sign In to HOD Portal</a>
      </div>
    </div>
    <div class="footer">
      EduVerse Platform Inc. • Strictly confidential credentials notification.
    </div>
  </div>
</body>
</html>
`.trim();

  return sendRawMail({ to: email, subject, text, html });
}

/**
 * Sends account termination/deletion notice to the original email address.
 */
export async function sendAccountDeletedEmail(
  params: SendAccountDeletedEmailParams
): Promise<SendEmailResult> {
  const { name, email, role } = params;

  const subject = `EduVerse Account Notification: Account Removed`;
  const text = `
Dear ${name},

This notification is to inform you that your EduVerse account (${email}) as ${role.toUpperCase()} has been deleted and removed from the platform by the Campus Administrator.

Access Terminated:
You will no longer be able to log in to the EduVerse platform with these credentials. Your profile, authentication, and session tokens have been permanently removed from the system.

If you believe this action was made in error, please contact the campus administrator.

Best regards,
EduVerse Campus Administration Team
`.trim();

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .card { max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: #991b1b; padding: 24px 32px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.025em; }
    .header p { margin: 6px 0 0 0; font-size: 12px; color: #fecaca; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; }
    .content { padding: 32px; }
    .greeting { font-size: 15px; font-weight: 600; margin-bottom: 12px; }
    .body-text { font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 24px; }
    .notice { background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 16px 20px; font-size: 13px; color: #991b1b; margin-bottom: 24px; line-height: 1.5; }
    .footer { padding: 20px 32px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11px; color: #94a3b8; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>EduVerse Campus Portal</h1>
      <p>Account Status Notification</p>
    </div>
    <div class="content">
      <div class="greeting">Dear ${name},</div>
      <p class="body-text">
        This notification is to inform you that your EduVerse account (<strong>${email}</strong>) as <strong>${role.toUpperCase()}</strong> has been deleted and removed from the platform by the Campus Administrator.
      </p>

      <div class="notice">
        <strong>Access Terminated:</strong> You will no longer be able to log in to the EduVerse platform with these credentials. Your profile, authentication records, and department leadership associations have been permanently removed from the system.
      </div>

      <p style="font-size: 13px; color: #64748b; line-height: 1.5;">
        If you have questions regarding this account closure or believe this was done in error, please contact your institution's administrator.
      </p>
    </div>
    <div class="footer">
      EduVerse Platform Inc. • Automated security notification.
    </div>
  </div>
</body>
</html>
`.trim();

  return sendRawMail({ to: email, subject, text, html });
}

/**
 * Sends a test email to verify live delivery to original email addresses.
 */
export async function sendTestEmail(toEmail: string): Promise<SendEmailResult> {
  const subject = `EduVerse Email Verification Test`;
  const text = `This is a test email from EduVerse to verify that messages are successfully delivered to your original email address (${toEmail}).`;
  const html = `
    <div style="font-family: sans-serif; padding: 20px; background: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0;">
      <h2 style="color: #0f172a; margin-top: 0;">EduVerse Email Test Successful!</h2>
      <p style="color: #475569; font-size: 14px;">
        This email confirms that your EduVerse email configuration is active and successfully delivering messages directly to your real email address:
      </p>
      <div style="padding: 10px 16px; background: #e0f2fe; border: 1px solid #bae6fd; border-radius: 8px; font-weight: bold; color: #0369a1; display: inline-block;">
        ${toEmail}
      </div>
    </div>
  `;

  return sendRawMail({ to: toEmail, subject, text, html });
}


export interface SendFacultyCredentialsEmailParams {
  name: string;
  email: string;
  temporaryPassword: string;
  departmentName?: string;
  loginUrl: string;
}

export async function sendFacultyCredentialsEmail(
  params: SendFacultyCredentialsEmailParams
): Promise<SendEmailResult> {
  const { name, email, temporaryPassword, departmentName, loginUrl } = params;

  const subject = `Welcome to EduVerse - Your Faculty Account Credentials`;
  const text = `
Dear ${name},

Your Faculty account on EduVerse has been created by your Head of Department${departmentName ? ` for the Department of ${departmentName}` : ''}.

Here are your temporary login details:
- Portal URL: ${loginUrl}
- Role: Faculty
- Email: ${email}
- Temporary Password: ${temporaryPassword}

IMPORTANT SECURITY NOTICE:
For your protection, you will be prompted to change your temporary password immediately upon your first sign-in.

Best regards,
EduVerse Campus Administration Team
`.trim();

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .card { max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: #0f172a; padding: 28px 32px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.025em; }
    .header p { margin: 6px 0 0 0; font-size: 12px; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; }
    .content { padding: 32px; }
    .greeting { font-size: 15px; font-weight: 600; margin-bottom: 12px; }
    .body-text { font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 24px; }
    .creds-box { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 12px; padding: 20px; margin-bottom: 24px; }
    .cred-row { margin-bottom: 10px; font-size: 13px; }
    .cred-row:last-child { margin-bottom: 0; }
    .cred-label { font-weight: 600; color: #475569; width: 130px; display: inline-block; }
    .cred-value { font-family: monospace; font-size: 14px; color: #0f172a; font-weight: 700; }
    .notice { background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 16px; font-size: 12px; color: #92400e; margin-bottom: 24px; line-height: 1.5; }
    .btn { display: inline-block; background: #4f46e5; color: #ffffff !important; padding: 12px 24px; border-radius: 10px; font-weight: 600; font-size: 14px; text-decoration: none; text-align: center; }
    .footer { padding: 20px 32px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11px; color: #94a3b8; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>EduVerse Campus Portal</h1>
      <p>Higher Education Platform</p>
    </div>
    <div class="content">
      <div class="greeting">Dear ${name},</div>
      <p class="body-text">
        An official Faculty account has been created for you${departmentName ? ` for <strong>${departmentName}</strong>` : ''} on the EduVerse platform.
      </p>

      <div class="creds-box">
        <div class="cred-row">
          <span class="cred-label">Login Portal:</span>
          <span><a href="${loginUrl}" style="color: #4f46e5; text-decoration: none;">${loginUrl}</a></span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Portal Role:</span>
          <span>Faculty</span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Username / Email:</span>
          <span class="cred-value">${email}</span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Temp Password:</span>
          <span class="cred-value" style="background: #e2e8f0; padding: 2px 8px; border-radius: 4px;">${temporaryPassword}</span>
        </div>
      </div>

      <div class="notice">
        <strong>Security Policy:</strong> You will be required to create your permanent password immediately upon your first login.
      </div>

      <div style="text-align: center; margin-bottom: 8px;">
        <a href="${loginUrl}" class="btn">Sign In to Faculty Portal</a>
      </div>
    </div>
    <div class="footer">
      EduVerse Platform Inc. - Strictly confidential credentials notification.
    </div>
  </div>
</body>
</html>
`.trim();

  return sendRawMail({ to: email, subject, text, html });
}

export interface SendStudentCredentialsEmailParams {
  name: string;
  email: string;
  temporaryPassword: string;
  departmentName?: string;
  loginUrl: string;
}

export async function sendStudentCredentialsEmail(
  params: SendStudentCredentialsEmailParams
): Promise<SendEmailResult> {
  const { name, email, temporaryPassword, departmentName, loginUrl } = params;

  const subject = `Welcome to EduVerse - Your Student Portal Credentials`;
  const text = `
Dear ${name},

Your Student account on EduVerse has been created${departmentName ? ` for the Department of ${departmentName}` : ''}.

Here are your temporary login details:
- Portal URL: ${loginUrl}
- Role: Student
- Email: ${email}
- Temporary Password: ${temporaryPassword}

IMPORTANT SECURITY NOTICE:
For your protection, you will be prompted to change your temporary password immediately upon your first sign-in.

Best regards,
EduVerse Campus Administration Team
`.trim();

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .card { max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: #0f172a; padding: 28px 32px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.025em; }
    .header p { margin: 6px 0 0 0; font-size: 12px; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; }
    .content { padding: 32px; }
    .greeting { font-size: 15px; font-weight: 600; margin-bottom: 12px; }
    .body-text { font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 24px; }
    .creds-box { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 12px; padding: 20px; margin-bottom: 24px; }
    .cred-row { margin-bottom: 10px; font-size: 13px; }
    .cred-row:last-child { margin-bottom: 0; }
    .cred-label { font-weight: 600; color: #475569; width: 130px; display: inline-block; }
    .cred-value { font-family: monospace; font-size: 14px; color: #0f172a; font-weight: 700; }
    .notice { background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 16px; font-size: 12px; color: #92400e; margin-bottom: 24px; line-height: 1.5; }
    .btn { display: inline-block; background: #4f46e5; color: #ffffff !important; padding: 12px 24px; border-radius: 10px; font-weight: 600; font-size: 14px; text-decoration: none; text-align: center; }
    .footer { padding: 20px 32px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11px; color: #94a3b8; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>EduVerse Campus Portal</h1>
      <p>Higher Education Platform</p>
    </div>
    <div class="content">
      <div class="greeting">Dear ${name},</div>
      <p class="body-text">
        An official Student account has been created for you${departmentName ? ` for <strong>${departmentName}</strong>` : ''} on the EduVerse platform.
      </p>

      <div class="creds-box">
        <div class="cred-row">
          <span class="cred-label">Login Portal:</span>
          <span><a href="${loginUrl}" style="color: #4f46e5; text-decoration: none;">${loginUrl}</a></span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Portal Role:</span>
          <span>Student</span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Username / Email:</span>
          <span class="cred-value">${email}</span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Temp Password:</span>
          <span class="cred-value" style="background: #e2e8f0; padding: 2px 8px; border-radius: 4px;">${temporaryPassword}</span>
        </div>
      </div>

      <div class="notice">
        <strong>Security Policy:</strong> You will be required to create your permanent password immediately upon your first login.
      </div>

      <div style="text-align: center; margin-bottom: 8px;">
        <a href="${loginUrl}" class="btn">Sign In to Student Portal</a>
      </div>
    </div>
    <div class="footer">
      EduVerse Platform Inc. - Strictly confidential credentials notification.
    </div>
  </div>
</body>
</html>
`.trim();

  return sendRawMail({ to: email, subject, text, html });
}
