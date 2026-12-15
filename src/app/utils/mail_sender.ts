import nodemailer from 'nodemailer';
import { configs } from '../configs/index.js';

type TMailContent = {
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
};

const transporter = nodemailer.createTransport({
  host: configs.email.smtp_host,
  port: configs.email.smtp_port,
  secure: configs.email.smtp_port === 465, // true for 465, false for other ports
  auth: {
    user: configs.email.app_email,
    pass: configs.email.app_password,
  },
});

// Email Sender Function
const sendMail = async (payload: TMailContent) => {
  if (!configs.email.from) {
    throw new Error('APP_USER_EMAIL (or APP_MAIL_FROM) is required to send email');
  }

  return transporter.sendMail({
    from: configs.email.from,
    to: payload.to,
    subject: payload.subject,
    text: payload.textBody,
    html: payload.htmlBody,
  });
};

export default sendMail;
