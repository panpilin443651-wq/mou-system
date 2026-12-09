"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createLineLinkCodeAction,
  sendLineTestAction,
  unlinkLineAction,
  type LineActionState,
} from "@/actions/line";

// การ์ด "การแจ้งเตือนผ่าน LINE" ในหน้าบัญชีของฉัน
// ขั้นตอน: เพิ่มเพื่อน OA -> สร้างรหัส 6 หลัก -> พิมพ์รหัสในแชท -> ระบบผูกบัญชีให้ (ผ่าน webhook)

type Props = {
  enabled: boolean;
  linked: boolean;
  linkedAtLabel: string | null;
  code: string | null;
  codeExpiresLabel: string | null;
  basicId: string | null;
  addFriendUrl: string | null;
  qrUrl: string | null;
};

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60";

export function LineLinkCard(props: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<LineActionState | null>(null);

  function run(action: () => Promise<LineActionState>) {
    start(async () => {
      const r = await action();
      setResult(r);
      router.refresh();
    });
  }

  if (!props.enabled) {
    return (
      <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
        ระบบยังไม่ได้เปิดใช้การแจ้งเตือนผ่าน LINE
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {props.linked ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#06C755] text-sm font-bold text-white" aria-hidden>
            ✓
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-medium text-emerald-800">เชื่อมต่อ LINE แล้ว</p>
            {props.linkedAtLabel && <p className="text-xs text-emerald-700">ตั้งแต่ {props.linkedAtLabel}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => run(sendLineTestAction)} className={`${btn} border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100`}>
              ส่งข้อความทดสอบ
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (confirm("ยกเลิกการเชื่อมต่อ LINE? จะไม่ได้รับแจ้งเตือนทาง LINE อีก")) run(unlinkLineAction);
              }}
              className={`${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
            >
              ยกเลิกการเชื่อมต่อ
            </button>
          </div>
        </div>
      ) : (
        <ol className="space-y-4 text-sm">
          <li className="flex gap-3">
            <Step n={1} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">เพิ่มเพื่อน LINE Official Account ของระบบ</p>
              <div className="mt-2 flex flex-wrap items-center gap-4">
                {props.qrUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={props.qrUrl} alt={`QR Code เพิ่มเพื่อน ${props.basicId ?? ""}`} width={112} height={112} className="rounded-lg border border-slate-200 bg-white p-1" />
                )}
                <div className="space-y-2">
                  {props.basicId && <p className="text-slate-600">LINE ID: <span className="font-semibold text-slate-900">{props.basicId}</span></p>}
                  {props.addFriendUrl && (
                    <a href={props.addFriendUrl} target="_blank" rel="noreferrer" className={`${btn} bg-[#06C755] text-white hover:bg-[#05b14c]`}>
                      เพิ่มเพื่อนใน LINE
                    </a>
                  )}
                </div>
              </div>
            </div>
          </li>
          <li className="flex gap-3">
            <Step n={2} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">สร้างรหัสเชื่อมต่อ แล้วพิมพ์รหัสส่งในแชท LINE</p>
              {props.code ? (
                <div className="mt-2 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3">
                  <p className="text-xs text-slate-600">รหัสเชื่อมต่อของคุณ</p>
                  <p className="font-mono text-3xl font-bold tracking-[0.3em] text-brand-ink">{props.code}</p>
                  {props.codeExpiresLabel && <p className="mt-1 text-xs text-slate-600">ใช้ได้ถึง {props.codeExpiresLabel} · ใช้ได้ครั้งเดียว</p>}
                </div>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={pending} onClick={() => run(createLineLinkCodeAction)} className={`${btn} bg-brand-700 text-white hover:bg-brand-800`}>
                  {props.code ? "สร้างรหัสใหม่" : "สร้างรหัสเชื่อมต่อ LINE"}
                </button>
                {props.code && (
                  <button type="button" disabled={pending} onClick={() => router.refresh()} className={`${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
                    ส่งรหัสแล้ว ตรวจสถานะ
                  </button>
                )}
              </div>
            </div>
          </li>
        </ol>
      )}

      {result?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{result.error}</p>}
      {result?.message && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result.message}</p>}
    </div>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-bold text-white" aria-hidden>
      {n}
    </span>
  );
}
