import nodemailer from "nodemailer";

let transport;
let transportKey = "";

function getTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !process.env.MAIL_FROM) return null;
  const key = [SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS].join("|");
  if (!transport || key !== transportKey) {
    transport = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure: SMTP_SECURE === "true",
      ...(SMTP_USER && SMTP_PASS ? { auth: { user: SMTP_USER, pass: SMTP_PASS } } : {}),
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000
    });
    transportKey = key;
  }
  return transport;
}

export async function sendAccountEmail({ to, subject, text }) {
  const mailer = getTransport();
  if (!mailer) return false;
  await mailer.sendMail({ from: process.env.MAIL_FROM, to, subject, text });
  return true;
}
