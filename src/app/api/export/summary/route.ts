import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/session";
import { canViewDashboard } from "@/lib/permissions";
import {
  getDashboardData,
  parseQuarterFilter,
  quarterFilterLabel,
} from "@/lib/dashboard";
import { formatThaiDate, formatThaiDateTime } from "@/lib/datetime";
import { getViewFiscalYear } from "@/lib/view-year";
import { isInternalLoginEmail } from "@/lib/validation";
import {
  FOLLOW_UP_LABEL,
  REPORT_STATE_META,
  defaultTrackingQuarter,
  getTrackingOverview,
  trackingYear,
} from "@/lib/tracking";

// ============================================================================
// ดาวน์โหลดสรุปผลเป็นไฟล์ Excel (ข้อ 7)
// ============================================================================
// ใช้ตัวเลขชุดเดียวกับหน้าภาพรวมทุกตัว โดยเรียกจาก getDashboardData ที่เดียวกัน
// ถ้าแยกคำนวณเอง ตัวเลขในไฟล์กับบนหน้าจอจะไม่ตรงกันเมื่อมีการแก้สูตรทีหลัง
//
// ทำเป็นไฟล์ .xlsx จริง ไม่ใช่ CSV เพราะรหัสตัวชี้วัดอย่าง "2.1" หรือ "4.1"
// จะถูก Excel แปลงเป็นวันที่เองถ้าเปิดจาก CSV
// ============================================================================

export const dynamic = "force-dynamic";

// สีหัวข้อของระบบ ใช้ให้ตรงกับหน้าเว็บ ไฟล์ Word และไฟล์ Excel ของแผนดำเนินงาน
const HEADER_FILL = "FF156532";

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
  row.alignment = { vertical: "middle" };
  row.height = 22;
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("กรุณาเข้าสู่ระบบ", { status: 401 });
  // ไฟล์นี้คือข้อมูลหน้าภาพรวม - ผู้ใช้ของส่วนงานได้เฉพาะข้อมูลส่วนงานตัวเอง (กรองที่คำถามฐานข้อมูล)
  if (!canViewDashboard(user)) return new Response("ไม่มีสิทธิ์", { status: 403 });

  const url = new URL(request.url);
  const quarter = parseQuarterFilter(url.searchParams.get("q") ?? undefined);

  // getDashboardData กรองตามสิทธิ์ให้อยู่แล้ว
  // ผู้รับผิดชอบส่วนงานจึงได้ไฟล์ที่มีแต่ข้อมูลของตัวเอง
  const data = await getDashboardData(user, quarter);

  // ตัวเลขชุดเดียวกับหน้าภาพรวมใหม่ (สถานะรายส่วนงาน + คะแนน MOU) - lib/tracking.ts
  const view = await getViewFiscalYear();
  const tYear = view ? await trackingYear(view.id) : null;
  const tQuarter = quarter === "latest" ? (tYear ? defaultTrackingQuarter(tYear.year) : 1) : quarter;
  const tracking = await getTrackingOverview(user, tYear, tQuarter);

  const book = new ExcelJS.Workbook();
  book.creator = "ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน - การยางแห่งประเทศไทย";
  book.created = new Date();

  // ---- แผ่นที่ 1: สรุปภาพรวม ----
  const overview = book.addWorksheet("สรุปภาพรวม");
  overview.columns = [
    { header: "หัวข้อ", key: "label", width: 34 },
    { header: "ค่า", key: "value", width: 46 },
  ];
  styleHeader(overview.getRow(1));

  const rows: [string, string | number][] = [
    ["ปีบัญชี", data.fiscalYear ? data.fiscalYear.year : "ยังไม่ได้ตั้งปีบัญชี"],
    ["ช่วงข้อมูล", quarterFilterLabel(quarter)],
    ["ตัวชี้วัดทั้งหมด", data.indicatorCount],
    ["ส่งผลแล้ว (ตัวชี้วัด)", data.submittedCount],
    ["ส่งผลแล้ว (%)", data.submittedPct],
    [
      "คะแนนเฉลี่ยจากผลที่ส่วนงานกรอกเอง (ไม่ใช่คะแนน MOU ทางการ)",
      data.averageWeightedScore === null ? "ยังไม่มีผล" : data.averageWeightedScore,
    ],
    ["ส่วนงานที่ยังไม่ส่งผลเลย", data.notStartedDepartments.join(", ") || "ไม่มี"],
    [`ส่วนงานที่รายงานผลครบ (ไตรมาส ${tQuarter})`, `${tracking.totals.reported}/${tracking.totals.departments}`],
    ["ส่วนงานที่อยู่ระหว่างดำเนินการ", tracking.totals.inProgress],
    ["ส่วนงานที่ยังไม่รายงาน / เกินกำหนด", `${tracking.totals.notReported + tracking.totals.notDue} / ${tracking.totals.overdue}`],
    ["ร้อยละความสำเร็จการรายงาน (ส่วนงาน)", tracking.totals.successPct],
    [`คะแนนเฉลี่ยรวม MOU ณ ไตรมาส ${tracking.scoreQuarter ?? "-"}`, tracking.totals.averageScore ?? "ยังไม่มีคะแนน"],
    [`ผ่าน / ไม่ผ่านเกณฑ์ (≥ ${tYear?.passScore ?? "-"})`, `${tracking.totals.passed} / ${tracking.totals.failed}`],
    ["คะแนนเพิ่มขึ้น / ลดลงจากปีก่อน", `${tracking.totals.improved} / ${tracking.totals.declined}`],
    ["วันเวลาที่ออกรายงาน", formatThaiDateTime(new Date())],
    ["ผู้ออกรายงาน", isInternalLoginEmail(user.email) ? user.name : `${user.name} (${user.email})`],
  ];
  for (const [label, value] of rows) overview.addRow({ label, value });

  overview.addRow({});
  const note = overview.addRow({
    label: "หมายเหตุ",
    value:
      "ส่วนงานที่ยังส่งผลไม่ครบจะได้คะแนนรวมน้อยกว่าโดยธรรมชาติ " +
      "ให้ดูคอลัมน์ส่งผลแล้วประกอบทุกครั้งก่อนเปรียบเทียบกัน",
  });
  note.getCell("value").alignment = { wrapText: true, vertical: "top" };
  note.height = 32;

  // ---- แผ่นสถานะและคะแนน MOU (ชุดเดียวกับหน้าภาพรวม) ----
  const track = book.addWorksheet(`สถานะและคะแนน MOU ไตรมาส${tQuarter}`);
  track.columns = [
    { header: "ลำดับคะแนน", key: "rank", width: 10 },
    { header: "รหัสส่วนงาน", key: "code", width: 14 },
    { header: "ชื่อส่วนงาน", key: "name", width: 44 },
    { header: "สายบังคับบัญชา", key: "line", width: 16 },
    { header: `สถานะการรายงานไตรมาส ${tQuarter}`, key: "state", width: 20 },
    { header: "ส่งผลแล้ว", key: "submitted", width: 10 },
    { header: "ตัวชี้วัด", key: "total", width: 10 },
    { header: "ถูกตีกลับรอแก้", key: "returned", width: 12 },
    { header: "ปิดรับผล", key: "close", width: 16 },
    { header: `คะแนนก่อนหัก ณ ไตรมาส ${tracking.scoreQuarter ?? "-"}`, key: "gross", width: 16 },
    { header: "หักคะแนน", key: "ded", width: 10 },
    { header: `คะแนนผลการดำเนินงาน (หลังหัก)`, key: "score", width: 20 },
    { header: "ผลการประเมิน", key: "pass", width: 14 },
    { header: tracking.prevYear ? `คะแนนปี ${tracking.prevYear.year}` : "คะแนนปีก่อน", key: "prev", width: 14 },
    { header: "ผลต่าง", key: "delta", width: 10 },
    { header: "การติดตาม", key: "follow", width: 26 },
  ];
  styleHeader(track.getRow(1));
  for (const d of [...tracking.departments].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999))) {
    track.addRow({
      rank: d.rank ?? "-",
      code: d.code,
      name: d.name,
      line: d.commandLine ?? "",
      state: REPORT_STATE_META[d.state].label,
      submitted: d.submittedCount,
      total: d.indicatorCount,
      returned: d.returnedCount,
      close: formatThaiDate(d.closeAt),
      gross: d.grossScore ?? "-",
      ded: d.deduction || "",
      score: d.score ?? "ยังไม่ประเมิน",
      pass: d.pass === null ? "ยังไม่ประเมิน" : d.pass ? "ผ่าน" : "ไม่ผ่าน",
      prev: d.prevScore ?? "-",
      delta: d.delta ?? "-",
      follow: d.followUp ? FOLLOW_UP_LABEL[d.followUp.status] : "",
    });
  }
  track.views = [{ state: "frozen", ySplit: 1 }];

  // ---- แผ่นที่ 2: เปรียบเทียบส่วนงาน ----
  const depts = book.addWorksheet("ผลที่ส่วนงานกรอกเอง");
  depts.columns = [
    { header: "ลำดับ", key: "rank", width: 8 },
    { header: "รหัสส่วนงาน", key: "code", width: 14 },
    { header: "ชื่อส่วนงาน", key: "name", width: 46 },
    { header: "ตัวชี้วัด", key: "total", width: 10 },
    { header: "ส่งผลแล้ว", key: "submitted", width: 12 },
    { header: "ส่งผลแล้ว (%)", key: "pct", width: 14 },
    { header: "น้ำหนักที่มีคะแนนแล้ว (%)", key: "scoredWeight", width: 24 },
    { header: "คะแนนจากผลที่กรอกเอง (เต็ม 5)", key: "score", width: 28 },
  ];
  styleHeader(depts.getRow(1));

  data.departments.forEach((d, i) => {
    depts.addRow({
      rank: d.submittedCount === 0 ? "-" : i + 1,
      code: d.code,
      name: d.name,
      total: d.indicatorCount,
      submitted: d.submittedCount,
      pct: d.submittedPct,
      scoredWeight: d.scoredWeight,
      score: d.submittedCount === 0 ? "-" : d.weightedScore,
    });
  });
  depts.views = [{ state: "frozen", ySplit: 1 }];

  // ---- แผ่นที่ 3: สรุปตามมิติ ----
  const dims = book.addWorksheet("สรุปตามมิติ");
  dims.columns = [
    { header: "มิติ", key: "dimension", width: 42 },
    { header: "ตัวชี้วัด", key: "total", width: 10 },
    { header: "ส่งผลแล้ว", key: "submitted", width: 12 },
    { header: "สัดส่วนน้ำหนัก (%)", key: "weight", width: 18 },
    { header: "คะแนนเฉลี่ย (เต็ม 5)", key: "score", width: 20 },
  ];
  styleHeader(dims.getRow(1));

  for (const d of data.dimensions) {
    dims.addRow({
      dimension: d.dimension,
      total: d.indicatorCount,
      submitted: d.submittedCount,
      weight: d.weightShare,
      score: d.averageScore === null ? "-" : d.averageScore,
    });
  }
  dims.views = [{ state: "frozen", ySplit: 1 }];

  const buffer = await book.xlsx.writeBuffer();

  const yearPart = data.fiscalYear ? data.fiscalYear.year : "ไม่ระบุปี";
  const quarterPart = quarter === "latest" ? "ล่าสุด" : `ไตรมาส${quarter}`;
  const filename = `สรุปผล MOU ${yearPart} ${quarterPart}.xlsx`;

  return new Response(buffer, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      // ชื่อไฟล์ภาษาไทยต้องเข้ารหัสก่อน ใส่ตรงๆ ใน header ไม่ได้
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
