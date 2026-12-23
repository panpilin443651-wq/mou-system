"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { dismissLinePromptAction, lineLinkStatusAction } from "@/actions/line";
import { LineLinkCard } from "./account/line-link-card";

// ต้องตรงกับ LINE_PROMPT_COOKIE ใน lib/line-prompt.ts (ไฟล์นั้นใช้ฝั่งเซิร์ฟเวอร์ import ตรงไม่ได้)
const LINE_PROMPT_COOKIE = "mou_line_prompt_closed";

// ============================================================================
// Pop up ชวนเชื่อมต่อ LINE ทุกครั้งที่เข้าสู่ระบบ จนกว่าจะเชื่อมต่อ - ดูเงื่อนไขการแสดงที่ lib/line-prompt.ts
// ============================================================================
// เชื่อมต่อได้ใน pop up เลย (ขั้นตอนเดียวกับหน้าบัญชีของฉัน)
// ระหว่างมีรหัสเชื่อมต่อ ตรวจสถานะทุก 4 วินาที ผู้ใช้ส่งรหัสในแชทแล้ว pop up เปลี่ยนเป็นสำเร็จเอง
// ปิดด้วยวิธีใดก็ได้ (ไว้ทีหลัง / Esc / เสร็จสิ้น) = ไม่แสดงอีกจนกว่าจะเข้าสู่ระบบครั้งถัดไป
// ============================================================================

type Props = {
  /** ระบบยังไม่ได้ตั้งค่า LINE (แสดงเฉพาะส่วนกลาง) - บอกวิธีตั้งค่าแทนขั้นตอนเชื่อมต่อ */
  setupNeeded: boolean;
  /** รหัสของการเข้าสู่ระบบรอบนี้ - ตั้งเป็น cookie ทันทีตอนปิด (ดู LINE_PROMPT_COOKIE) */
  loginKey: string;
  webhookUrl: string | null;
  examples: string[];
  linked: boolean;
  linkedAtLabel: string | null;
  code: string | null;
  codeExpiresLabel: string | null;
  basicId: string | null;
  addFriendUrl: string | null;
  qrUrl: string | null;
};

const POLL_MS = 4000;

export function LinePromptDialog(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open && !closed) dialog.showModal();
  }, [closed]);

  // รอผู้ใช้ส่งรหัสในแชท LINE - เชื่อมต่อแล้วโหลดหน้าใหม่ให้ pop up แสดงสถานะสำเร็จ
  useEffect(() => {
    if (props.setupNeeded || props.linked || !props.code || closed) return;
    const timer = setInterval(async () => {
      try {
        const { linked } = await lineLinkStatusAction();
        if (linked) router.refresh();
      } catch {
        // เครือข่ายสะดุด - รอบถัดไปลองใหม่
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [props.setupNeeded, props.linked, props.code, closed, router]);

  function close() {
    if (closed) return;
    setClosed(true);
    ref.current?.close();
    // ตั้ง cookie ก่อน (ทันที) แล้วค่อยบันทึกฝั่งเซิร์ฟเวอร์ - รีเฟรชทันทีหลังปิดก็ไม่เด้งซ้ำ
    document.cookie = `${LINE_PROMPT_COOKIE}=${props.loginKey}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
    void dismissLinePromptAction();
  }

  if (closed) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby="line-prompt-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-slate-200 bg-surface p-0 text-current shadow-xl backdrop:bg-slate-900/50 print:hidden"
    >
      <div className="space-y-4 px-5 pb-5 pt-6 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#06C755] text-white" aria-hidden>
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-7 w-7">
              <path d="M12 3C6.48 3 2 6.58 2 11c0 3.96 3.55 7.27 8.35 7.9.33.07.77.22.88.5.1.25.07.65.03.9l-.14.85c-.04.25-.2.98.86.53 1.06-.45 5.73-3.37 7.82-5.78C21.24 14.3 22 12.74 22 11c0-4.42-4.48-8-10-8Z" />
            </svg>
          </span>
          <div className="min-w-0">
            <h2 id="line-prompt-title" className="text-lg font-semibold">
              {props.setupNeeded ? "ระบบยังไม่ได้ตั้งค่าแจ้งเตือนผ่าน LINE" : props.linked ? "เชื่อมต่อ LINE สำเร็จ" : "รับแจ้งเตือนผ่าน LINE"}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-700">
              {props.setupNeeded
                ? "ผู้ใช้ทุกคนจึงยังไม่เห็นหน้าต่างชวนเชื่อมต่อ LINE และได้รับแจ้งเตือนเฉพาะกระดิ่งในระบบ ส่วนกลางตั้งค่าตามขั้นตอนด้านล่างครั้งเดียว ระบบจะเริ่มชวนทุกคนเชื่อมต่อ LINE เอง"
                : props.linked
                ? "ต่อจากนี้ทุกแจ้งเตือนที่เข้ากระดิ่งในระบบ จะส่งเข้า LINE ของคุณด้วย"
                : "เชื่อมต่อบัญชี LINE เพื่อรับแจ้งเตือนเดียวกับกระดิ่งในระบบทาง LINE ไม่พลาดเรื่องที่ต้องดำเนินการ"}
            </p>
          </div>
        </div>

        {props.setupNeeded ? (
          <>
            <ol className="list-decimal space-y-2 rounded-lg bg-slate-50 py-3 pl-9 pr-4 text-sm text-slate-700">
              <li>
                LINE Developers Console สร้าง Messaging API channel (LINE Official Account ของระบบ) · หน้า Messaging API
                ตั้ง Webhook URL เป็น{" "}
                <span className="break-all font-mono text-xs font-semibold text-slate-900">{props.webhookUrl ?? "<ที่อยู่เว็บ>/api/line/webhook"}</span>{" "}
                เปิด Use webhook และปิด Auto-reply messages
              </li>
              <li>
                Vercel โปรเจกต์ของระบบ &gt; Settings &gt; Environment Variables เพิ่ม{" "}
                <span className="font-mono text-xs">LINE_CHANNEL_ACCESS_TOKEN</span>,{" "}
                <span className="font-mono text-xs">LINE_CHANNEL_SECRET</span>,{" "}
                <span className="font-mono text-xs">LINE_OA_BASIC_ID</span> (เช่น @123abcde) และ{" "}
                <span className="font-mono text-xs">APP_BASE_URL</span>
              </li>
              <li>Deployments &gt; Redeploy เพื่อให้ค่าที่ตั้งมีผล</li>
            </ol>
            <div className="flex justify-end border-t border-slate-200 pt-4">
              <button type="button" onClick={close} className="min-h-11 rounded-lg bg-brand-700 px-5 text-sm font-medium text-white transition hover:bg-brand-800">
                รับทราบ
              </button>
            </div>
          </>
        ) : (
        <>
        {!props.linked && (
          <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm">
            <p className="font-medium text-slate-800">ตัวอย่างแจ้งเตือนที่จะได้รับ</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-700">
              {props.examples.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        )}

        <LineLinkCard
          enabled
          linked={props.linked}
          linkedAtLabel={props.linkedAtLabel}
          code={props.code}
          codeExpiresLabel={props.codeExpiresLabel}
          basicId={props.basicId}
          addFriendUrl={props.addFriendUrl}
          qrUrl={props.qrUrl}
        />

        {!props.linked && props.code && (
          <p className="text-xs text-slate-600" role="status">
            ส่งรหัสในแชท LINE แล้ว ระบบจะตรวจและแจ้งผลในหน้านี้ให้เอง
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
          {props.linked ? (
            <span />
          ) : (
            <p className="text-xs text-slate-600">
              เชื่อมต่อภายหลังได้ที่เมนู{" "}
              <Link href="/account" onClick={close} className="font-medium text-brand-700 underline">
                บัญชีของฉัน
              </Link>
            </p>
          )}
          <button
            type="button"
            onClick={close}
            className={`min-h-11 rounded-lg px-5 text-sm font-medium transition ${
              props.linked
                ? "bg-brand-700 text-white hover:bg-brand-800"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {props.linked ? "เสร็จสิ้น" : "ไว้ทีหลัง"}
          </button>
        </div>
        </>
        )}
      </div>
    </dialog>
  );
}
