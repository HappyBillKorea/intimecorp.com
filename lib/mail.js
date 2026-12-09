// 문의 알림 메일 보내기 (Resend 메일 발송 서비스, HTTP API)
// Railway는 일반 메일 서버(SMTP) 연결을 막는 요금제가 있어서, 인터넷 주소(HTTPS)로 보내는 Resend를 씁니다.
// RESEND_API_KEY가 없으면 보내지 않습니다.
// CONTACT_MAIL_TO(받는 주소, 기본 support@intimecorp.com), MAIL_FROM(보내는 주소)은 바꿀 수 있습니다.

const DEFAULT_TO = "support@intimecorp.com";
const DEFAULT_FROM = "인타임 홈페이지 <noreply@intimecorp.com>";
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || ""));

function mailConfigured() {
  return Boolean(process.env.RESEND_API_KEY);
}

function buildMail(text, data = {}) {
  const lines = String(text).split("\n");
  const mail = {
    from: process.env.MAIL_FROM || DEFAULT_FROM,
    to: [process.env.CONTACT_MAIL_TO || DEFAULT_TO],
    subject: lines[0].replace(/^📈 /, ""),
    text,
  };
  // 메일에서 '답장'을 누르면 문의한 사람에게 바로 가도록
  if (isEmail(data.contact)) mail.reply_to = data.contact;
  return mail;
}

async function sendMail(text, data) {
  if (!mailConfigured()) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      body: JSON.stringify(buildMail(text, data)),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error("Mail error:", res.status, err.message || "");
      return false;
    }
    return true;
  } catch (e) {
    console.error("Mail error:", e.message);
    return false;
  }
}

module.exports = { sendMail, mailConfigured, buildMail };
