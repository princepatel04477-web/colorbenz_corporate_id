export interface EmailDispatchPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailDispatchResult {
  sent: boolean;
  provider: string;
  skippedReason?: string;
}

export async function sendTransactionalEmail(
  payload: EmailDispatchPayload
): Promise<EmailDispatchResult> {
  const provider = (process.env.EMAIL_PROVIDER || "none").toLowerCase();
  const from = process.env.EMAIL_FROM || "noreply@colorbenz.local";

  if (provider === "none" || !payload.to) {
    return {
      sent: false,
      provider: "none",
      skippedReason: !payload.to
        ? "Recipient has no email address."
        : "EMAIL_PROVIDER is not configured.",
    };
  }

  if (provider === "resend") {
    const apiKey = process.env.EMAIL_API_KEY;
    if (!apiKey) {
      return {
        sent: false,
        provider: "resend",
        skippedReason: "EMAIL_API_KEY is missing.",
      };
    }

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      }),
    });

    if (!res.ok) {
      return {
        sent: false,
        provider: "resend",
        skippedReason: `Resend HTTP ${res.status}`,
      };
    }
    return { sent: true, provider: "resend" };
  }

  if (provider === "webhook") {
    const webhookUrl = process.env.EMAIL_WEBHOOK_URL;
    if (!webhookUrl) {
      return {
        sent: false,
        provider: "webhook",
        skippedReason: "EMAIL_WEBHOOK_URL is missing.",
      };
    }
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from, ...payload }),
    });
    return {
      sent: res.ok,
      provider: "webhook",
      skippedReason: res.ok ? undefined : `Webhook HTTP ${res.status}`,
    };
  }

  return {
    sent: false,
    provider,
    skippedReason: `Unsupported EMAIL_PROVIDER: ${provider}`,
  };
}
