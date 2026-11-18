// SPDX-License-Identifier: Apache-2.0
import nodemailer from "nodemailer";
import { z } from "zod";
export type SmtpConfig = {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  allowInsecureLocal: boolean;
  from: string;
  origin: string;
  user?: string;
  password?: string;
};
export function smtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig {
  for (const key of [
    "SMTP_ENABLED",
    "SMTP_SECURE",
    "SMTP_ALLOW_INSECURE_LOCAL",
  ])
    if (env[key] !== undefined && !["true", "false"].includes(env[key]!))
      throw Error("Invalid " + key);
  if (env.SMTP_ENABLED !== "true")
    return {
      enabled: false,
      host: "",
      port: 0,
      secure: false,
      allowInsecureLocal: false,
      from: "",
      origin: "",
    };
  const secure = env.SMTP_SECURE === "true",
    host = env.SMTP_HOST ?? "",
    port = Number(env.SMTP_PORT ?? (secure ? 465 : 587));
  if (
    !host ||
    /[\s\r\n/]/.test(host) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw Error("Invalid SMTP host or port");
  const allowInsecureLocal = env.SMTP_ALLOW_INSECURE_LOCAL === "true";
  if (
    allowInsecureLocal &&
    !["localhost", "127.0.0.1", "::1", "mailpit"].includes(host)
  )
    throw Error("Insecure SMTP is allowed only for the local test inbox");
  const from = z.email().max(254).parse(env.SMTP_FROM);
  const url = new URL(env.APP_PUBLIC_ORIGIN ?? "");
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw Error("Invalid APP_PUBLIC_ORIGIN");
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD))
    throw Error("SMTP username and password must be configured together");
  return {
    enabled: true,
    host,
    port,
    secure,
    allowInsecureLocal,
    from,
    origin: url.origin,
    user: env.SMTP_USER,
    password: env.SMTP_PASSWORD,
  };
}
export type Mail = { to: string; messageId: string; url: string };
export type SmtpSender = (mail: Mail) => Promise<void>;
export function createSmtpSender(config: SmtpConfig, deadlineMs = 15000) {
  if (!Number.isInteger(deadlineMs) || deadlineMs < 50 || deadlineMs > 15000)
    throw Error("SMTP deadline must be between 50 and 15000 milliseconds");
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure && !config.allowInsecureLocal,
    ignoreTLS: config.allowInsecureLocal,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
    auth: config.user
      ? { user: config.user, pass: config.password }
      : undefined,
  });
  const send: SmtpSender = async (mail) => {
    const result = await transport.sendMail({
      signal: AbortSignal.timeout(deadlineMs),
      from: config.from,
      to: mail.to,
      messageId: mail.messageId,
      subject: "SchoolOps: có công việc cần xử lý",
      text:
        "Bạn có thông báo giao việc trong SchoolOps. Đăng nhập để kiểm tra quyền và xem nội dung:\n" +
        mail.url +
        "\n",
    });
    if (result.rejected?.length)
      throw Object.assign(Error("SMTP recipient rejected"), {
        responseCode: 550,
        command: "RCPT TO",
      });
  };
  return { send, close: () => transport.close() };
}
export function smtpFailure(error: unknown) {
  const e = error as { responseCode?: number; command?: string; code?: string };
  if (e.responseCode && e.responseCode >= 500)
    return { permanent: true, code: "SMTP_REJECTED" };
  if (e.responseCode && e.responseCode >= 400)
    return { permanent: false, code: "SMTP_TEMPORARY_FAILURE" };
  if (e.command === "DATA" || (!e.command && !e.responseCode))
    return { permanent: true, code: "SMTP_DELIVERY_UNCERTAIN" };
  return { permanent: false, code: "SMTP_TEMPORARY_FAILURE" };
}
