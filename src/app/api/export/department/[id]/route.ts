import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/session";
import { getViewFiscalYear } from "@/lib/view-year";
import { formatThaiDateTime } from "@/lib/datetime";
import {
  REPORT_STATE_META,
  defaultTrackingQuarter,
  parseQuarter,
  trackingYear,
} from "@/lib/tracking";
import { REPORT_STATUS_LABEL, getDepartmentDetail } from "@/lib/department-detail";
import { deductionLabel } from "@/lib/mou-scores";

// ============================================================================
// ดาวน์โหลดรายละเอียดของส่วนงานเดียวเป็น Excel - ตัวเลขชุดเดียวกับหน้า /departments/[id]
// สิทธิ์: getDepartmentDetail ตรวจ canViewDepartment ให้ (ส่วนงานอื่น = 404)
// ============================================================================

export const dynamic = "force-dynamic";

const HEADER_FILL = "FF156532";

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
  row.alignment = { vertical: "middle", wrapText: true };
  row.height = 24;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("กรุณาเข้าสู่ระบบ", { status: 401 });
  const { id } = await params;

  const view = await getViewFiscalYear();
  const year = view ? await trackingYear(view.id) : null;
  if (!year) return new Response("ยังไม่ได้ตั้งปีบัญชี", { status: 404 });

  const quarter = parseQuarter(new URL(request.url).searchParams.get("q") ?? undefined, defaultTrackingQuarter(year.year));
  const detail = await getDepartmentDetail(user, id, year, quarter);
  if (!detail) return new Response("ไม่พบส่วนงาน", { status: 404 });

  const { department: dept, row, overview, indicators } = detail;
  const book = new ExcelJS.Workbook();
  book.creator = "ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลง - การยางแห่งประเทศไทย";
  book.created = new Date();

  const summary = book.addWorksheet("สรุป");
  summary.columns = [
    { header: "หัวข้อ", key: "k", width: 34 },
    { header: "ค่า", key: "v", width: 60 },
  ];
  styleHeader(summary.getRow(1));
  const items: [string, string | number][] = [
    ["ส่วนงาน", `${dept.code} ${dept.name}`],
    ["สายบังคับบัญชา", dept.commandLine ?? "ยังไม่ระบุ"],
    ["ปีบัญชี", year.year],
    [`สถานะการรายงานไตรมาส ${quarter}`, REPORT_STATE_META[row.state].label],
    ["ส่งผลแล้ว (ตัวชี้วัด)", `${row.submittedCount}/${row.indicatorCount}`],
    ["คะแนนรวม MOU ณ ไตรมาส", overview.scoreQuarter ?? "ยังไม่มีคะแนน"],
    ["คะแนนรวมก่อนหัก (เต็ม 5)", row.grossScore ?? "ยังไม่ประเมิน"],
    ["หักคะแนน", row.deductionItems.length ? row.deductionItems.map((d) => `${deductionLabel(d.category)} ${d.points}`).join(", ") : "ไม่มี"],
    ["คะแนนผลการดำเนินงาน (หลังหัก)", row.score ?? "ยังไม่ประเมิน"],
    ["ลำดับ", row.rank ?? "-"],
    ["เกณฑ์ผ่าน", year.passScore],
    ["ผลการประเมิน", row.pass === null ? "ยังไม่ประเมิน" : row.pass ? "ผ่าน" : "ไม่ผ่าน"],
    ["คะแนนปีก่อน", overview.prevYear?.quarter ? (row.prevScore ?? "-") : "ไม่มีข้อมูล"],
    ["ผลต่างจากปีก่อน", row.delta ?? "-"],
    ["วันเวลาที่ออกรายงาน", formatThaiDateTime(new Date())],
    ["ผู้ออกรายงาน", user.name],
  ];
  for (const [k, v] of items) summary.addRow({ k, v });

  const sheet = book.addWorksheet("รายตัวชี้วัด");
  sheet.columns = [
    { header: "ข้อ", key: "code", width: 8 },
    { header: "ตัวชี้วัด", key: "name", width: 50 },
    { header: "มิติ", key: "dimension", width: 24 },
    { header: "น้ำหนัก (%)", key: "weight", width: 11 },
    { header: "ค่าเป้าหมาย", key: "target", width: 22 },
    { header: "หน่วย", key: "unit", width: 12 },
    { header: `ผลจริง ไตรมาส ${quarter}`, key: "actual", width: 14 },
    { header: "ร้อยละความสำเร็จ", key: "pct", width: 14 },
    { header: "สถานะรายงาน", key: "status", width: 14 },
    { header: "คะแนน ไตรมาส 1", key: "s1", width: 10 },
    { header: "คะแนน ไตรมาส 2", key: "s2", width: 10 },
    { header: "คะแนน ไตรมาส 3", key: "s3", width: 10 },
    { header: "คะแนน ไตรมาส 4", key: "s4", width: 10 },
    { header: `คะแนนถ่วงน้ำหนัก ณ ไตรมาส ${overview.scoreQuarter ?? "-"}`, key: "weighted", width: 16 },
    { header: "คะแนนเต็มถ่วงน้ำหนัก", key: "full", width: 14 },
    { header: "ไฟล์หลักฐาน", key: "files", width: 10 },
  ];
  styleHeader(sheet.getRow(1));
  for (const ind of indicators) {
    sheet.addRow({
      code: ind.code,
      name: ind.name,
      dimension: ind.dimension ?? "",
      weight: ind.weight,
      target: ind.target,
      unit: ind.unit,
      actual: ind.actualValue ?? "",
      pct: ind.progressPct ?? "",
      status: REPORT_STATUS_LABEL[ind.reportStatus],
      s1: ind.mouScores[0] ?? "",
      s2: ind.mouScores[1] ?? "",
      s3: ind.mouScores[2] ?? "",
      s4: ind.mouScores[3] ?? "",
      weighted: ind.weightedScore ?? "",
      full: ind.fullWeighted,
      files: ind.evidenceCount,
    });
  }
  sheet.addRow({ code: "รวม", name: "รวม (ก่อนหักคะแนน)", weight: indicators.reduce((s, i) => s + i.weight, 0), weighted: row.grossScore ?? "" }).font = { bold: true };
  for (const d of row.deductionItems) sheet.addRow({ name: `${deductionLabel(d.category)}${d.note ? ` (${d.note})` : ""}`, weighted: -d.points });
  sheet.addRow({ name: "คะแนนผลการดำเนินงาน (หลังหักคะแนน)", weighted: row.score ?? "" }).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];

  const hist = book.addWorksheet("ประวัติ");
  hist.columns = [
    { header: "วันเวลา", key: "at", width: 24 },
    { header: "รายการ", key: "label", width: 32 },
    { header: "ข้อ", key: "code", width: 8 },
    { header: "ไตรมาส", key: "q", width: 8 },
    { header: "ผู้ดำเนินการ", key: "who", width: 26 },
    { header: "หมายเหตุ", key: "note", width: 50 },
  ];
  styleHeader(hist.getRow(1));
  for (const h of detail.history) {
    hist.addRow({ at: formatThaiDateTime(h.at), label: h.label, code: h.indicatorCode ?? "", q: h.quarter ?? "", who: h.who ?? "", note: h.note ?? "" });
  }

  const buffer = await book.xlsx.writeBuffer();
  const filename = `ผล MOU ${dept.code} ปี ${year.year} ไตรมาส${quarter}.xlsx`;
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
