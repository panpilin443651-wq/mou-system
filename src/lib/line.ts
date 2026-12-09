import crypto from "crypto";
import { formatThaiDateTime } from "@/lib/datetime";

// ============================================================================
// แจ้งเตือนผ่าน LINE Official Account (LINE Messaging API) แบบ Flex Message
// ============================================================================
// ตั้งค่าใน Vercel > Environment Variables (ไม่ตั้ง = ปิดการส่ง LINE ระบบทำงานปกติ แจ้งเตือนเฉพาะกระดิ่ง)
//   LINE_CHANNEL_ACCESS_TOKEN  Messaging API > Channel access token (long-lived)
//   LINE_CHANNEL_SECRET        Basic settings > Channel secret (ใช้ตรวจว่าข้อความที่ webhook ได้รับมาจาก LINE จริง)
//   LINE_OA_BASIC_ID           Basic ID ของ OA เช่น @123abcde (ใช้ทำปุ่มเพิ่มเพื่อนและ QR ในหน้าบัญชีของฉัน)
//   APP_BASE_URL               ที่อยู่เว็บ เช่น https://mou-system.vercel.app (ปุ่ม "เปิดในระบบ" ในข้อความ)
//
// Webhook URL ที่ต้องใส่ใน LINE Developers Console: <APP_BASE_URL>/api/line/webhook (เปิด Use webhook)
// ============================================================================

const API_BASE = process.env.LINE_API_BASE ?? "https://api.line.me";
const BRAND = "#1B5E35";
const ACCENT = "#E0A800";

export function isLinePushEnabled(): boolean {
  return Boolean(process.env.LINE_CHANNEL_ACCESS_TOKEN);
}

/** Basic ID ของ OA ในรูปแบบ @xxxx - null ถ้าไม่ได้ตั้ง */
export function lineBasicId(): string | null {
  const raw = process.env.LINE_OA_BASIC_ID?.trim();
  if (!raw) return null;
  return raw.startsWith("@") ? raw : `@${raw}`;
}

/** ลิงก์เพิ่มเพื่อน OA (เปิดแอป LINE บนมือถือ) */
export function lineAddFriendUrl(): string | null {
  const id = lineBasicId();
  return id ? `https://line.me/R/ti/p/${encodeURIComponent(id)}` : null;
}

/** รูป QR เพิ่มเพื่อนจาก LINE (ใช้ Basic ID ไม่มี @) */
export function lineAddFriendQr(): string | null {
  const id = lineBasicId();
  return id ? `https://qr-official.line.me/sid/L/${encodeURIComponent(id.slice(1))}.png` : null;
}

/** ที่อยู่เต็มของหน้าในระบบ สำหรับปุ่มในข้อความ LINE (ต้องเป็น https) - null ถ้าไม่รู้ที่อยู่เว็บ */
export function appUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const base =
    process.env.APP_BASE_URL?.replace(/\/+$/, "") ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  if (!base.startsWith("https://")) return null;
  return base + (path.startsWith("/") ? path : `/${path}`);
}

/**
 * ตรวจลายเซ็น x-line-signature ว่าข้อความมาจาก LINE จริง (HMAC-SHA256 ของ body ด้วย Channel secret)
 * ต้องใช้ body ดิบตามที่ได้รับ ห้าม parse แล้ว stringify ใหม่
 */
export function verifyLineSignature(rawBody: string, signature: string | null): boolean {
  const secret = process.env.LINE_CHANNEL_SECRET;
  if (!secret || !signature) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  let given: Buffer;
  try {
    given = Buffer.from(signature, "base64");
  } catch {
    return false;
  }
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

type LineMessage = Record<string, unknown>;

async function callLine(path: string, payload: unknown): Promise<boolean> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return false;
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error(`LINE ${path} ไม่สำเร็จ: ${res.status} ${await res.text().catch(() => "")}`);
      return false;
    }
    return true;
  } catch (error) {
    // LINE ล่มหรือเน็ตช้า ต้องไม่ทำให้งานหลัก (บันทึก/ตีกลับ/ส่งผล) ล้มตาม
    console.error(`LINE ${path} ไม่สำเร็จ:`, error);
    return false;
  }
}

/** ส่งข้อความถึงหลายคนพร้อมกัน (multicast รับได้ครั้งละไม่เกิน 500 คน) */
export async function lineMulticast(userIds: string[], messages: LineMessage[]): Promise<number> {
  const ids = [...new Set(userIds)].filter(Boolean);
  let sent = 0;
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    if (await callLine("/v2/bot/message/multicast", { to: chunk, messages })) sent += chunk.length;
  }
  return sent;
}

export function linePush(userId: string, messages: LineMessage[]): Promise<boolean> {
  return callLine("/v2/bot/message/push", { to: userId, messages });
}

export function lineReply(replyToken: string, messages: LineMessage[]): Promise<boolean> {
  return callLine("/v2/bot/message/reply", { replyToken, messages });
}

// ---------------------------------------------------------------------------
// Flex Message
// ---------------------------------------------------------------------------

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function header(title: string, color = BRAND) {
  return {
    type: "box",
    layout: "vertical",
    backgroundColor: color,
    paddingAll: "16px",
    spacing: "xs",
    contents: [
      { type: "text", text: "ระบบรายงานผล MOU · กยท.", size: "xxs", color: "#FFFFFFCC" },
      { type: "text", text: clip(title, 120), weight: "bold", size: "md", color: "#FFFFFF", wrap: true },
    ],
  };
}

export type NotificationMessage = {
  title: string;
  body?: string | null;
  link?: string | null;
  dueAt?: Date | null;
};

/** ข้อความแจ้งเตือนทั่วไป (ตีกลับแผน/ผล ส่งแผน/ผล การติดตามงาน) */
export function notificationFlex(message: NotificationMessage): LineMessage {
  const url = appUrl(message.link);
  const isReturn = message.title.includes("ตีกลับ");
  const body: Record<string, unknown>[] = [];
  if (message.body) {
    body.push({ type: "text", text: clip(message.body, 900), size: "sm", color: "#334155", wrap: true });
  }
  if (message.dueAt) {
    body.push({
      type: "box",
      layout: "vertical",
      backgroundColor: "#FEF2F2",
      cornerRadius: "8px",
      paddingAll: "10px",
      margin: "md",
      contents: [
        { type: "text", text: "ต้องแก้ไขให้เสร็จภายใน", size: "xxs", color: "#B91C1C" },
        { type: "text", text: formatThaiDateTime(message.dueAt), size: "sm", weight: "bold", color: "#B91C1C", wrap: true },
      ],
    });
  }
  if (body.length === 0) body.push({ type: "text", text: "มีรายการใหม่ในระบบ", size: "sm", color: "#334155" });

  return {
    type: "flex",
    altText: clip(message.title, 380),
    contents: {
      type: "bubble",
      size: "mega",
      header: header(message.title, isReturn ? "#B91C1C" : BRAND),
      body: { type: "box", layout: "vertical", spacing: "sm", paddingAll: "16px", contents: body },
      ...(url
        ? {
            footer: {
              type: "box",
              layout: "vertical",
              paddingAll: "12px",
              contents: [
                { type: "button", style: "primary", color: isReturn ? "#B91C1C" : BRAND, height: "sm", action: { type: "uri", label: "เปิดในระบบ", uri: url } },
              ],
            },
          }
        : {}),
    },
  };
}

/** ตอบกลับเมื่อผูกบัญชีสำเร็จ */
export function linkedFlex(name: string, departmentLabel: string | null): LineMessage {
  const url = appUrl("/notifications");
  return {
    type: "flex",
    altText: `เชื่อมต่อ LINE กับบัญชี ${name} เรียบร้อย`,
    contents: {
      type: "bubble",
      header: header("เชื่อมต่อการแจ้งเตือนสำเร็จ"),
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        paddingAll: "16px",
        contents: [
          { type: "text", text: clip(name, 100), weight: "bold", size: "md", wrap: true },
          ...(departmentLabel ? [{ type: "text", text: clip(departmentLabel, 150), size: "sm", color: "#64748B", wrap: true }] : []),
          { type: "separator", margin: "md", color: ACCENT },
          {
            type: "text",
            text: "ต่อจากนี้คุณจะได้รับแจ้งเตือนจากระบบผ่าน LINE เช่น เมื่อส่วนกลางตีกลับแผนหรือผลการดำเนินงาน",
            size: "sm",
            color: "#334155",
            wrap: true,
            margin: "md",
          },
        ],
      },
      ...(url
        ? {
            footer: {
              type: "box",
              layout: "vertical",
              paddingAll: "12px",
              contents: [{ type: "button", style: "primary", color: BRAND, height: "sm", action: { type: "uri", label: "ดูแจ้งเตือนในระบบ", uri: url } }],
            },
          }
        : {}),
    },
  };
}

/** ข้อความแนะนำวิธีเชื่อมต่อ (เมื่อเพิ่มเพื่อน หรือพิมพ์ข้อความอื่นที่ไม่ใช่รหัส) */
export function howToLinkText(extra?: string): LineMessage {
  return {
    type: "text",
    text:
      (extra ? `${extra}\n\n` : "") +
      "วิธีรับแจ้งเตือนจากระบบรายงานผล MOU\n1. เข้าสู่ระบบ ไปที่เมนู \"บัญชีของฉัน\"\n2. กด \"สร้างรหัสเชื่อมต่อ LINE\"\n3. พิมพ์รหัส 6 หลักที่ได้ส่งมาในแชทนี้ (ภายใน 10 นาที)",
  };
}
