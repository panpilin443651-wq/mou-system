import Link from "next/link";
import { requireUser } from "@/lib/session";
import { canManageFollowUp } from "@/lib/permissions";
import { getViewFiscalYear } from "@/lib/view-year";
import { formatThaiDate, formatThaiDateTime, utcToBangkokDateInput } from "@/lib/datetime";
import {
  ALERT_KIND_LABEL,
  FOLLOW_UP_LABEL,
  FOLLOW_UP_STATUSES,
  defaultTrackingQuarter,
  getTrackingOverview,
  parseQuarter,
  trackingYear,
  type AlertKind,
} from "@/lib/tracking";
import { CARD, CARD_HEAD, EmptyState, KpiCard, QuarterTabs, StatusBadge } from "@/components/tracking-ui";
import { FollowUpForm } from "./follow-up-form";
import { ExecutiveLineNote } from "@/components/executive-line-note";

export const dynamic = "force-dynamic";
export const metadata = { title: "แจ้งเตือนและติดตามงาน | ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน" };

// ============================================================================
// แจ้งเตือนและติดตามงาน
// ============================================================================
// ส่วนบน: รายการแจ้งเตือนที่ระบบคำนวณสดจากข้อมูลจริง (ยังไม่รายงาน ใกล้/เกินกำหนด ถูกตีกลับ
//         ตัวชี้วัดไม่มีข้อมูล ผลที่ยังไม่ได้ประเมินคะแนน เลยวันนัดส่ง) - ไม่ได้เก็บไว้ จึงไม่ค้างเก่า
// ส่วนล่าง: ตารางติดตามรายส่วนงาน ส่วนกลางบันทึกสถานะ วันนัดส่ง หมายเหตุ และส่งแจ้งเตือนเข้ากระดิ่งได้
// ผู้ใช้ของส่วนงานเห็นเฉพาะของส่วนงานตัวเอง (กรองใน getTrackingOverview) และแก้ไม่ได้
// ============================================================================

const KIND_ORDER: AlertKind[] = ["OVERDUE", "FOLLOW_UP_DUE", "RETURNED", "DUE_SOON", "NOT_REPORTED", "MISSING_DATA", "NOT_EVALUATED"];
const SEVERITY_DOT = { high: "bg-red-600", medium: "bg-amber-500", low: "bg-sky-500" } as const;

export default async function FollowUpPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const canEdit = canManageFollowUp(user);

  const view = await getViewFiscalYear();
  const year = view ? await trackingYear(view.id) : null;
  if (!year) return <EmptyState title="ยังไม่ได้ตั้งปีบัญชี" />;

  const quarter = parseQuarter(sp.q, defaultTrackingQuarter(year.year));
  const data = await getTrackingOverview(user, year, quarter);
  const kind = KIND_ORDER.find((k) => k === sp.kind) ?? null;
  const alerts = kind ? data.alerts.filter((a) => a.kind === kind) : data.alerts;
  const countOf = (k: AlertKind) => data.alerts.filter((a) => a.kind === k).length;

  // ส่วนงานที่ต้องติดตาม ขึ้นก่อน: เกินกำหนด / มีเรื่องเร่งด่วน แล้วค่อยที่เหลือ
  const alertDepts = new Map<string, number>();
  for (const a of data.alerts) {
    const w = a.severity === "high" ? 0 : a.severity === "medium" ? 1 : 2;
    alertDepts.set(a.departmentId, Math.min(alertDepts.get(a.departmentId) ?? 9, w));
  }
  const rows = [...data.departments].sort(
    (a, b) => (alertDepts.get(a.id) ?? 9) - (alertDepts.get(b.id) ?? 9) || a.code.localeCompare(b.code, "th")
  );

  const kindHref = (k: AlertKind | null) => `/follow-up?q=${quarter}${k ? `&kind=${k}` : ""}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">แจ้งเตือนและติดตามงาน</h1>
          <p className="mt-1 text-sm text-slate-600">
            ปีบัญชี {year.year} · ไตรมาส {quarter} · เตือนใกล้ครบกำหนดเมื่อเหลือ ≤ {year.dueSoonDays} วัน
            {canEdit && (
              <>
                {" "}(<Link href="/admin/fiscal-years" className="text-brand-ink underline">ตั้งค่า</Link>)
              </>
            )}
          </p>
          <div className="mt-2"><ExecutiveLineNote user={user} /></div>
        </div>
        <QuarterTabs current={quarter} hrefFor={(q) => `/follow-up?q=${q}`} />
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="เกินกำหนดรายงาน" value={String(countOf("OVERDUE"))} hint="ส่วนงาน" tone={countOf("OVERDUE") ? "bad" : "default"} href={kindHref("OVERDUE")} />
        <KpiCard label="ใกล้ถึงกำหนด" value={String(countOf("DUE_SOON"))} hint={`เหลือ ≤ ${year.dueSoonDays} วัน`} tone={countOf("DUE_SOON") ? "warn" : "default"} href={kindHref("DUE_SOON")} />
        <KpiCard label="ต้องแก้ไข/ส่งเพิ่ม" value={String(countOf("RETURNED"))} hint="ส่วนงานที่มีรายการถูกตีกลับ" tone={countOf("RETURNED") ? "warn" : "default"} href={kindHref("RETURNED")} />
        <KpiCard label="ผลที่ยังไม่ได้ประเมินคะแนน" value={String(countOf("NOT_EVALUATED"))} hint="ส่วนงาน" href={kindHref("NOT_EVALUATED")} />
      </dl>

      <section className={CARD}>
        <div className={`${CARD_HEAD} space-y-3`}>
          <div>
            <h2 className="font-semibold">รายการแจ้งเตือน ({alerts.length})</h2>
            <p className="mt-0.5 text-sm text-slate-600">คำนวณจากข้อมูลจริง ณ {formatThaiDateTime(new Date())} · เรียงจากเร่งด่วนที่สุด</p>
          </div>
          <nav aria-label="กรองประเภทแจ้งเตือน" className="flex flex-wrap gap-1.5 text-sm">
            <Link href={kindHref(null)} aria-current={kind === null ? "page" : undefined} className={`rounded-full px-3 py-1 ring-1 ${kind === null ? "bg-brand-700 text-white ring-brand-700" : "ring-slate-300 hover:bg-brand-50"}`}>
              ทั้งหมด ({data.alerts.length})
            </Link>
            {KIND_ORDER.filter((k) => countOf(k) > 0).map((k) => (
              <Link key={k} href={kindHref(k)} aria-current={kind === k ? "page" : undefined} className={`rounded-full px-3 py-1 ring-1 ${kind === k ? "bg-brand-700 text-white ring-brand-700" : "ring-slate-300 hover:bg-brand-50"}`}>
                {ALERT_KIND_LABEL[k]} ({countOf(k)})
              </Link>
            ))}
          </nav>
        </div>
        {alerts.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-600 sm:px-6">ไม่มีเรื่องที่ต้องติดตาม</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {alerts.map((a, i) => (
              <li key={i}>
                <Link href={a.href} className="flex items-start gap-3 px-5 py-3 transition hover:bg-slate-50 sm:px-6">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${SEVERITY_DOT[a.severity]}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{a.title}</span>
                    <span className="block text-xs text-slate-500">
                      {ALERT_KIND_LABEL[a.kind]} · {a.detail}
                      {a.dueAt && ` · กำหนด ${formatThaiDate(a.dueAt)}`}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={CARD}>
        <div className={CARD_HEAD}>
          <h2 className="font-semibold">ติดตามรายส่วนงาน ไตรมาส {quarter}</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {canEdit
              ? "บันทึกสถานะการติดตาม วันนัดส่ง และหมายเหตุ · ติ๊ก \"ส่งแจ้งเตือน\" เพื่อส่งเข้ากระดิ่งของผู้รายงานและหัวหน้าส่วนงาน"
              : "สถานะการติดตามที่ส่วนกลางบันทึกไว้ (ดูได้อย่างเดียว)"}
          </p>
        </div>
        <ul className="divide-y divide-slate-200">
          {rows.map((d) => (
            <li key={d.id} className="grid gap-4 px-5 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/departments/${d.id}?q=${quarter}`} className="font-semibold text-brand-ink hover:underline">{d.code}</Link>
                  <StatusBadge state={d.state} />
                </div>
                <p className="text-xs text-slate-500">{d.name}</p>
                <p className="text-sm">
                  ส่งผลแล้ว <span className="font-semibold tabular-nums">{d.submittedCount}/{d.indicatorCount}</span> ·
                  ร่าง {d.draftCount} · ยังไม่มีข้อมูล {d.missingCount}
                  {d.returnedCount > 0 && <span className="text-red-700"> · ถูกตีกลับ {d.returnedCount}</span>}
                </p>
                <p className="text-xs text-slate-500">
                  ปิดรับผล {formatThaiDate(d.closeAt)}
                  {d.daysLeft !== null && ` · เหลือ ${d.daysLeft} วัน`}
                  {d.extended && " · ขยายเวลาให้เฉพาะส่วนงาน"}
                </p>
                {d.followUp && (
                  <p className="text-xs text-slate-500">
                    ติดตามล่าสุด {formatThaiDateTime(d.followUp.updatedAt)}{d.followUp.updatedBy && ` โดย ${d.followUp.updatedBy}`}
                  </p>
                )}
              </div>
              <div>
                {canEdit ? (
                  // พับฟอร์มไว้ ไม่งั้น 30 ฟอร์มทำให้หน้ายาวเกินไล่อ่าน · กดเปิดเฉพาะส่วนงานที่จะบันทึก
                  <details className="group rounded-lg border border-slate-200 bg-slate-50/60">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 text-sm">
                      <span>
                        <span className="text-slate-500">การติดตาม: </span>
                        <span className="font-medium">{d.followUp ? FOLLOW_UP_LABEL[d.followUp.status] : "ยังไม่บันทึก"}</span>
                        {d.followUp?.dueAt && <span className="text-slate-500"> · นัดส่ง {formatThaiDate(d.followUp.dueAt)}</span>}
                        {d.followUp?.note && <span className="block truncate text-xs text-slate-500">{d.followUp.note}</span>}
                      </span>
                      <span className="shrink-0 font-medium text-brand-ink group-open:hidden">บันทึกการติดตาม ▾</span>
                      <span className="hidden shrink-0 text-slate-500 group-open:inline">ปิด ▴</span>
                    </summary>
                    <div className="border-t border-slate-200 bg-surface px-4 py-3">
                      <FollowUpForm
                        fiscalYearId={year.id}
                        departmentId={d.id}
                        departmentCode={d.code}
                        quarter={quarter}
                        status={d.followUp?.status ?? "PENDING"}
                        dueDate={d.followUp?.dueAt ? utcToBangkokDateInput(d.followUp.dueAt) : ""}
                        note={d.followUp?.note ?? ""}
                        statuses={FOLLOW_UP_STATUSES.map((s) => ({ value: s, label: FOLLOW_UP_LABEL[s] }))}
                      />
                    </div>
                  </details>
                ) : d.followUp ? (
                  <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm">
                    <p className="font-medium">{FOLLOW_UP_LABEL[d.followUp.status]}</p>
                    {d.followUp.dueAt && <p className="text-slate-600">นัดส่งภายใน {formatThaiDate(d.followUp.dueAt)}</p>}
                    {d.followUp.note && <p className="text-slate-600">{d.followUp.note}</p>}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">ยังไม่มีการบันทึกการติดตาม</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
