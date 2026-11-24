// SPDX-License-Identifier: Apache-2.0
import { createSmtpSender, smtpConfig } from "./smtp.js";

let sender: ReturnType<typeof createSmtpSender> | undefined;
try {
  const config = smtpConfig();
  if (!config.enabled) throw Error("SMTP_DISABLED");
  sender = createSmtpSender(config);
  await sender.verify();
  console.log(
    JSON.stringify(
      {
        passed: true,
        host: config.host,
        port: config.port,
        tls: config.secure
          ? "implicit"
          : config.allowInsecureLocal
            ? "disabled-local-test-only"
            : "starttls-required",
        from: config.from,
        publicOrigin: config.origin,
        authenticationConfigured: Boolean(config.user),
        messageSent: false,
      },
      null,
      2,
    ),
  );
} catch {
  console.error(
    "SMTP preflight failed. Check enabled flag, host, port, TLS, credentials and network policy; no message was sent.",
  );
  process.exitCode = 1;
} finally {
  sender?.close();
}
