const { env } = require("../config/env");

const RESEND_ENDPOINT = "https://api.resend.com/emails";

const buildClientLink = (baseClientUrl, pathName, token) => {
  const cleanBase = String(baseClientUrl || "http://localhost:5173").replace(/\/+$/, "");
  const cleanPath = pathName.startsWith("/") ? pathName : `/${pathName}`;
  return `${cleanBase}${cleanPath}?token=${encodeURIComponent(token)}`;
};

const createEmailService = ({
  fetchImpl = global.fetch,
  config = env,
  logger = console.info,
} = {}) => {
  const sendTransactionalEmail = async ({ to, subject, text, html, actionUrl }) => {
    const apiKey = String(config.RESEND_API_KEY || "").trim();
    const activeEnv = config.NODE_ENV ?? process.env.NODE_ENV;

    if (!apiKey || apiKey === "your_resend_api_key_here") {
      if (activeEnv === "development") {
        logger(`[Email] email skipped (no key) | link: ${actionUrl}`);
      } else {
        logger("[Email] email skipped (no key)");
      }
      return { sent: false, skipped: true };
    }

    if (!fetchImpl) {
      throw new Error("Node.js fetch API is unavailable for email delivery.");
    }

    const response = await fetchImpl(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.EMAIL_FROM || "NEXA AI <onboarding@resend.dev>",
        to: [to],
        subject,
        html,
        text,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      logger(`[Email] Resend delivery failed (HTTP ${response.status}).`);
      return { sent: false, status: response.status };
    }

    return { sent: true };
  };

  const sendPasswordResetEmail = async ({ to, name, token }) => {
    const resetUrl = buildClientLink(config.CLIENT_URL, "/reset-password", token);
    const displayName = name || "there";
    return sendTransactionalEmail({
      to,
      actionUrl: resetUrl,
      subject: "Reset your NEXA AI password",
      text: `Hi ${displayName},\n\nUse this link to reset your password (expires in 30 minutes):\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
      html: `<p>Hi ${displayName},</p><p>Use the link below to reset your NEXA AI password. This link expires in 30 minutes and can only be used once:</p><p><a href="${resetUrl}">Reset Password</a></p><p>If you did not request this, you can safely ignore this message.</p>`,
    });
  };

  const sendVerificationEmail = async ({ to, name, token }) => {
    const verifyUrl = buildClientLink(config.CLIENT_URL, "/verify-email", token);
    const displayName = name || "there";
    return sendTransactionalEmail({
      to,
      actionUrl: verifyUrl,
      subject: "Verify your NEXA AI email address",
      text: `Hi ${displayName},\n\nConfirm your email address by opening this link:\n${verifyUrl}\n`,
      html: `<p>Hi ${displayName},</p><p>Confirm your email address for your NEXA AI account:</p><p><a href="${verifyUrl}">Verify Email Address</a></p>`,
    });
  };

  return {
    sendPasswordResetEmail,
    sendVerificationEmail,
  };
};

const defaultEmailService = createEmailService();

module.exports = {
  RESEND_ENDPOINT,
  buildClientLink,
  createEmailService,
  sendPasswordResetEmail: defaultEmailService.sendPasswordResetEmail,
  sendVerificationEmail: defaultEmailService.sendVerificationEmail,
};
