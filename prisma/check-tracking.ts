import { PrismaClient } from "@prisma/client";
import { getTrackingOverview, trackingYear } from "../src/lib/tracking";
import { getDepartmentDetail } from "../src/lib/department-detail";
import { CUMULATIVE_PERIODS, departmentMouScores, latestTotalsByDepartment, roundScore } from "../src/lib/mou-scores";
import type { Actor } from "../src/lib/permissions";
import ranking from "./department-scores.json";

// ============================================================================
// ตรวจความถูกต้องของหน้าติดตามผล (ภาพรวม / รายส่วนงาน / คะแนน MOU / แจ้งเตือน)
// ============================================================================
// อ่านข้อมูลจริงอย่างเดียว ไม่เขียนอะไรลงฐานข้อมูล
//
//   1. สูตรคะแนน: คะแนนรวมของทุกส่วนงานทุกปีทุกไตรมาส ต้องเท่ากับที่คำนวณอิสระจากตาราง MouScore
//   2. ความสอดคล้อง: ตัวเลขบนแดชบอร์ด = หน้ารายละเอียดส่วนงาน = ตารางคะแนนรายตัวชี้วัดเดิม
//   3. ผ่าน/ไม่ผ่าน ลำดับ และผลต่างจากปีก่อน ต้องตรงกับนิยาม
//   4. สิทธิ์: ผู้ใช้ส่วนงานเห็นได้เฉพาะส่วนงานตัวเอง เปิดของส่วนงานอื่นต้องได้ null
//   5. สถานะ: จำลองเวลาหลังปิดรับผล ส่วนงานที่ส่งไม่ครบต้องเป็น "เกินกำหนด"
//   6. คะแนนหลังหักคะแนนปี 2569 ไตรมาส 4 = คะแนนในไฟล์จัดลำดับของส่วนกลาง ครบทุกส่วนงาน
//
// รันด้วย: npx tsx prisma/check-tracking.ts   (ผ่านทั้งหมด = exit 0)
// ============================================================================

const db = new PrismaClient();
let failures = 0;
let checks = 0;

function check(ok: boolean, message: string) {
  checks++;
  if (!ok) {
    failures++;
    console.error(`  ✗ ${message}`);
  }
}

const close = (a: number | null, b: number | null, eps = 1e-4) =>
  a === null || b === null ? a === b : Math.abs(a - b) <= eps;

async function main() {
  const admin: Actor = { role: "ADMIN", departmentId: null };
  const exec: Actor = { role: "EXECUTIVE", departmentId: null };
  const years = await db.fiscalYear.findMany({ orderBy: { year: "asc" } });

  // ---- 1-3 สูตร ความสอดคล้อง และนิยาม ----
  for (const fy of years) {
    const ty = await trackingYear(fy.id);
    if (!ty) continue;

    // คำนวณอิสระจากข้อมูลดิบ ไม่ผ่านฟังก์ชันของระบบ
    const raw = await db.indicator.findMany({
      where: { fiscalYearId: fy.id, status: { not: "ARCHIVED" } },
      select: { departmentId: true, weight: true, mouScores: { select: { quarter: true, score: true } } },
    });
    const expected = new Map<string, number>();
    const quartersWithScore = new Set<number>();
    for (const ind of raw)
      for (const s of ind.mouScores)
        if (s.score !== null) {
          quartersWithScore.add(s.quarter);
          const k = `${ind.departmentId}|${s.quarter}`;
          expected.set(k, (expected.get(k) ?? 0) + (s.score * ind.weight) / 100);
        }
    const latest = quartersWithScore.size ? Math.max(...quartersWithScore) : null;
    // หักคะแนน (จากตารางดิบ) - คะแนนที่ใช้ทุกหน้า = ก่อนหัก - ยอดหัก
    const grossExpected = new Map(expected);
    for (const ded of await db.mouDeduction.findMany({ where: { fiscalYearId: fy.id } })) {
      const k = `${ded.departmentId}|${ded.quarter}`;
      if (expected.has(k)) expected.set(k, expected.get(k)! - ded.points);
    }

    const overview = await getTrackingOverview(admin, ty, 4);
    console.log(`ปีบัญชี ${fy.year}: ${overview.departments.length} ส่วนงาน · คะแนนล่าสุด ณ ไตรมาส ${overview.scoreQuarter ?? "-"}`);
    check(overview.scoreQuarter === latest, `${fy.year} ไตรมาสคะแนนล่าสุด ${overview.scoreQuarter} ≠ ${latest}`);
    check(overview.departments.length === (await db.department.count({ where: { isActive: true } })), `${fy.year} จำนวนส่วนงานไม่ครบ`);

    for (const d of overview.departments) {
      for (const q of [1, 2, 3, 4]) {
        const e = expected.get(`${d.id}|${q}`);
        check(close(d.quarterScores[q - 1], e === undefined ? null : e), `${fy.year} ${d.code} ไตรมาส ${q}: ระบบ ${d.quarterScores[q - 1]} ≠ คำนวณอิสระ ${e}`);
      }
      check(d.pass === (d.score === null ? null : d.score >= ty.passScore), `${fy.year} ${d.code} ผ่าน/ไม่ผ่านผิด`);
      check(
        d.delta === (d.score !== null && d.prevScore !== null ? roundScore(d.score - d.prevScore) : null),
        `${fy.year} ${d.code} ผลต่างปีก่อนผิด`
      );
      if (d.score !== null) {
        const higher = overview.departments.filter((x) => x.score !== null && x.score > d.score!).length;
        check(d.rank === higher + 1, `${fy.year} ${d.code} ลำดับ ${d.rank} ≠ ${higher + 1}`);
      }
    }

    const sum = (f: (s: string) => boolean) => overview.departments.filter((d) => f(d.state)).length;
    check(
      overview.totals.reported + overview.totals.inProgress + overview.totals.notReported + overview.totals.overdue + overview.totals.notDue +
        sum((s) => s === "NO_INDICATORS") === overview.totals.departments,
      `${fy.year} ผลรวมสถานะไม่เท่าจำนวนส่วนงาน`
    );
    check(overview.totals.passed + overview.totals.failed + overview.totals.notEvaluated === overview.totals.departments, `${fy.year} ผ่าน+ไม่ผ่าน+ยังไม่ประเมิน ไม่เท่าจำนวนส่วนงาน`);

    // รายชื่อส่วนงานในหน้าส่วนงานและหน่วยงาน (คะแนนล่าสุด) ต้องเป็นคะแนนหลังหักชุดเดียวกัน
    const latestList = await latestTotalsByDepartment(fy.id);
    for (const d of overview.departments) {
      const l = latestList.get(d.id);
      const lastQ = [4, 3, 2].find((q) => d.quarterScores[q - 1] !== null) ?? null;
      check(close(l?.value ?? null, lastQ === null ? null : d.quarterScores[lastQ - 1]), `${fy.year} ${d.code} คะแนนล่าสุดในรายชื่อส่วนงานไม่ตรง`);
    }

    // หน้ารายละเอียด และตารางคะแนนรายตัวชี้วัดเดิม ต้องได้ตัวเลขเดียวกับแดชบอร์ด
    for (const d of overview.departments.slice(0, 30)) {
      const detail = await getDepartmentDetail(admin, d.id, ty, 4);
      check(!!detail && close(detail.row.score, d.score) && detail.row.state === d.state, `${fy.year} ${d.code} หน้ารายละเอียดไม่ตรงกับแดชบอร์ด`);
      if (detail && overview.scoreQuarter) {
        const fromRows = detail.indicators.reduce((s, i) => s + (i.weightedScore ?? 0), 0);
        check(close(fromRows, d.grossScore ?? 0, 5e-4), `${fy.year} ${d.code} ผลรวมรายตัวชี้วัด ${fromRows} ≠ คะแนนก่อนหัก ${d.grossScore}`);
        const g = grossExpected.get(`${d.id}|${overview.scoreQuarter}`);
        check(close(d.grossScore, g === undefined ? null : g), `${fy.year} ${d.code} คะแนนก่อนหักไม่ตรง`);
        check(d.score === null || close(d.score, roundScore((d.grossScore ?? 0) - d.deduction)), `${fy.year} ${d.code} หลังหัก ≠ ก่อนหัก - ยอดหัก`);
      }
      const legacy = await departmentMouScores(fy.id, d.id);
      // ป้ายคะแนนสะสม 6/9/12 เดือน (หน้าส่วนงานและหน่วยงาน) = คะแนนหลังหักของไตรมาสปลายงวด
      CUMULATIVE_PERIODS.forEach((per, i) =>
        check(close(legacy.totals.cumulative[i].value, d.quarterScores[per.quarter - 1]), `${fy.year} ${d.code} งวด ${per.label} ไม่ตรงกับแดชบอร์ด`)
      );
      for (const q of [1, 2, 3, 4]) {
        check(close(legacy.totals.net[q - 1].value, d.quarterScores[q - 1]), `${fy.year} ${d.code} ไตรมาส ${q} ไม่ตรงกับตารางคะแนนรายตัวชี้วัดเดิม (${legacy.totals.net[q - 1].value} vs ${d.quarterScores[q - 1]})`);
      }
    }
  }

  // ---- 6 ตรงกับไฟล์จัดลำดับของส่วนกลาง (คะแนนหลังหัก) ----
  for (const official of (ranking as { years: { fiscalYear: number; latestQuarter: number; departments: { code: string; yearScore: number | null }[] }[] }).years) {
    const fy = years.find((y) => y.year === official.fiscalYear);
    if (!fy) continue;
    const ov = await getTrackingOverview(admin, (await trackingYear(fy.id))!, 4, { scoreQuarter: official.latestQuarter });
    let matched = 0;
    for (const o of official.departments) {
      const d = ov.departments.find((x) => x.code === o.code);
      const ok = !!d && close(d.score, o.yearScore, 1.5e-4);
      if (ok) matched++;
      check(ok, `ไฟล์จัดลำดับ ${official.fiscalYear} ${o.code}: ไฟล์ ${o.yearScore} ≠ ระบบ ${d?.score}`);
    }
    console.log(`ไฟล์จัดลำดับปี ${official.fiscalYear}: คะแนนหลังหักตรงกับระบบ ${matched}/${official.departments.length} ส่วนงาน`);
  }

  // ---- 4 สิทธิ์การมองเห็น ----
  const active = years.find((y) => y.isActive) ?? years[years.length - 1];
  const ty = (await trackingYear(active.id))!;
  const depts = await db.department.findMany({ where: { isActive: true }, select: { id: true, code: true }, take: 2 });
  for (const role of ["DEPT_USER", "DEPT_HEAD"] as const) {
    const me: Actor = { role, departmentId: depts[0].id };
    const own = await getTrackingOverview(me, ty, 1);
    check(own.departments.length === 1 && own.departments[0].id === depts[0].id, `${role} เห็นส่วนงานเกินสิทธิ์ (${own.departments.length})`);
    check(own.alerts.every((a) => a.departmentId === depts[0].id), `${role} เห็นแจ้งเตือนของส่วนงานอื่น`);
    check((await getDepartmentDetail(me, depts[1].id, ty, 1)) === null, `${role} เปิดรายละเอียดของส่วนงานอื่นได้`);
    const other = await getTrackingOverview(me, ty, 1, { onlyDepartmentId: depts[1].id });
    check(other.departments.length === 0, `${role} ขอข้อมูลส่วนงานอื่นผ่าน onlyDepartmentId ได้`);
    check((await getDepartmentDetail(me, depts[0].id, ty, 1)) !== null, `${role} เปิดส่วนงานตัวเองไม่ได้`);
  }
  const noDept = await getTrackingOverview({ role: "DEPT_USER", departmentId: null }, ty, 1);
  check(noDept.departments.length === 0, "ผู้ใช้ส่วนงานที่ไม่มีสังกัดเห็นข้อมูล");
  const execCount = (await getTrackingOverview(exec, ty, 1)).departments.length;
  check(execCount === (await db.department.count({ where: { isActive: true } })), "ผู้บริหารเห็นส่วนงานไม่ครบ");
  console.log(`สิทธิ์: ผู้บริหารเห็น ${execCount} ส่วนงาน · ผู้ใช้ส่วนงานเห็นเฉพาะของตัวเอง`);

  // ---- 5 สถานะเมื่อจำลองเวลา ----
  const afterClose = new Date("2030-01-01T00:00:00Z");
  const late = await getTrackingOverview(admin, ty, 1, { now: afterClose });
  for (const d of late.departments) {
    if (d.indicatorCount === 0) continue;
    const expectedState = d.submittedCount === d.indicatorCount ? "REPORTED" : "OVERDUE";
    check(d.state === expectedState, `จำลองหลังปิดรับผล ${d.code}: ${d.state} ≠ ${expectedState}`);
  }
  check(late.alerts.filter((a) => a.kind === "OVERDUE").length === late.totals.overdue, "จำนวนแจ้งเตือนเกินกำหนดไม่เท่าจำนวนส่วนงานที่เกินกำหนด");
  const beforeOpen = await getTrackingOverview(admin, ty, 4, { now: new Date("2000-01-01T00:00:00Z") });
  check(
    beforeOpen.departments.every((d) => d.state === "NOT_DUE" || d.state === "NO_INDICATORS" || d.submittedCount + d.draftCount > 0),
    "ก่อนเปิดรับผล ส่วนงานที่ยังไม่มีอะไรต้องเป็น ยังไม่ถึงกำหนด"
  );
  console.log(`สถานะจำลองหลังปิดรับผลไตรมาส 1/${ty.year}: เกินกำหนด ${late.totals.overdue} · รายงานแล้ว ${late.totals.reported}`);

  console.log(`\nตรวจ ${checks} รายการ · ${failures === 0 ? "ผ่านทั้งหมด ✓" : `ไม่ผ่าน ${failures}`}`);
  if (failures > 0) process.exitCode = 1;
}

main().finally(() => db.$disconnect());
