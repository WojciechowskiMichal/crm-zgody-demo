import nodemailer from 'nodemailer';
import { env } from '../config/env';

export interface EmailNotificationResult {
  sent: boolean;
  reason?: 'SMTP_NOT_CONFIGURED' | 'SMTP_SEND_FAILED';
}

export async function sendApprovalEmail(params: {
  to: string;
  name: string;
  role: string;
}): Promise<EmailNotificationResult> {
  const subject = 'CRM - Zgody — Twoje konto zostało zatwierdzone';
  const textBody = [
    `Cześć ${params.name},`,
    '',
    `Twój wniosek o rejestrację w systemie CRM - Zgody został zatwierdzony przez dział IT (przypisana rola: ${params.role}).`,
    '',
    `Adres aplikacji: ${env.appUrl}`,
    '',
    'Ważne: przy pierwszym logowaniu wymagana będzie konfiguracja dwuetapowej weryfikacji (2FA) w aplikacji Microsoft Authenticator lub Google Authenticator.',
    '',
    'Pozdrawiamy,',
    'Zespół IT — CRM - Zgody',
  ].join('\n');

  if (!env.smtpHost) {
    console.log('[MAILER PREVIEW - SMTP_NOT_CONFIGURED]', {
      to: params.to,
      subject,
      appUrl: env.appUrl,
      role: params.role,
    });
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: env.smtpUser
        ? {
            user: env.smtpUser,
            pass: env.smtpPass,
          }
        : undefined,
    });

    await transporter.sendMail({
      from: env.smtpFrom,
      to: params.to,
      subject,
      text: textBody,
    });

    return { sent: true };
  } catch (err) {
    console.error('[MAILER ERROR]', err);
    return { sent: false, reason: 'SMTP_SEND_FAILED' };
  }
}
