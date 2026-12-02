import ExcelJS from "exceljs";
import { PrismaClient } from "@prisma/client";
import ranking from "./department-scores.json";

// ============================================================================
// นำเข้า "การหักคะแนน" ของแต่ละส่วนงาน จากไฟล์คะแนนรายตัวชี้วัดของส่วนกลาง
// ============================================================================
// ใต้ตารางคะแนนของแต่ละชีตมีบรรทัด เช่น
//   หัก ACP        0.2083
//   หักส่งช้า       1
//   หักกันเหลื่อม    0.25
//   คะแนนรวม       = คะแนน - (ผลรวมที่หัก)
// ค่าอยู่ในคอลัมน์ "12 เดือน" จึงบันทึกเป็นการหักของไตรมาส 4
//
// ตรวจก่อนเขียน (ข้อไหนไม่ผ่าน จะไม่บันทึกอะไรเลย):
//   1. คะแนนก่อนหัก (รวมจากตาราง MouScore ในระบบ) - ยอดหัก = คะแนนในไฟล์จัดลำดับของส่วนกลาง
//      ครบทุกส่วนงาน ข้อนี้ยืนยันว่าอ่านยอดหักถูกบรรทัด ถูกคอลัมน์ และไม่ขาดรายการ
//   2. บรรทัด "คะแนนรวม" ในชีต (ถ้ามี) ต้องเท่ากับ คะแนน - ยอดหัก ที่อ่านได้
//
// วิธีรัน:
//   npx tsx prisma/import-deductions.ts --year=2569            ตรวจอย่างเดียว
//   npx tsx prisma/import-deductions.ts --year=2569 --apply    บันทึกลงฐานข้อมูล
// ============================================================================

const FILE_FACTORY = "คะแนน MOU/คะแนน MOU กจร กจส 69.xlsx";
const FILE_REGION = "คะแนน MOU/คะแนน MOU เขต 69.xlsx";
const FILE_CENTRAL = "คะแนน MOU/คะแนน MOU ส่วนกลาง 2569.xlsx";

// ชีต -> รหัสส่วนงาน (ชุดเดียวกับ prisma/import-indicator-scores.ts)
const SHEETS: { file: string; sheet: string; code: string }[] = [
  ...["กจร.1", "กจร.2", "กจร.4", "กจร.5", "กจร.6", "กจส.1", "กจส.2", "กจส.3"].map((s) => ({ file: FILE_FACTORY, sheet: s, code: s })),
  ...(
    [["น", "กยท.ข.น."], ["อนบ", "กยท.ข.อนบ."], ["อนล", "กยท.ข.อนล."], ["ตบ", "กยท.ข.ตบ."], ["ตก", "กยท.ข.ตก."], ["ตล", "กยท.ข.ตล."], ["กอ", "กยท.ข.กอ."]] as const
  ).map(([sheet, code]) => ({ file: FILE_REGION, sheet, code })),
  ...(
    [
      ["สผว", "สผว."], ["สตส", "สตส."], ["ฝกม", "ฝกม."], ["ฝยศ", "ฝยศ."], ["ฝกค", "ฝกค."], ["ฝทม", "ฝทม."], ["ฝทส", "ฝทส."],
      ["ฝบท", "ฝบท."], ["ฝพก", "ฝพก."], ["ฝสผ", "ฝสผ."], ["ฝศย.", "ฝศย."], ["ฝอย.", "ฝอย."], ["สวย", "สวย."], ["BU", "นธก."], ["หกป", "หกป."],
    ] as const
  ).map(([sheet, code]) => ({ file: FILE_CENTRAL, sheet, code })),
];

const QUARTER = 4; // คอลัมน์ "12 เดือน"
const apply = process.argv.includes("--apply");
const yearArg = Number(process.argv.find((a) => a.startsWith("--year="))?.split("=")[1]);

type Cell = ExcelJS.Cell | undefined;
function text(cell: Cell): string {
  const v = cell?.value;
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("result" in v) return v.result === null || v.result === undefined ? "" : String(v.result);
    if ("text" in v) return String(v.text);
    return "";
  }
  return String(v);
}
function num(cell: Cell): number | null {
  const v = cell?.value;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v && typeof v === "object" && "result" in v) return typeof v.result === "number" ? v.result : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}
const squash = (s: string) => s.replace(/\s+/g, "");

function categoryOf(label: string): string {
  if (/ACP/i.test(label)) return "ACP";
  if (/ส่งช้า/.test(label)) return "LATE";
  if (/เหลื่อม|เหลือม/.test(label)) return "OVERLAP";
  return "OTHER";
}

type Found = { code: string; items: { category: string; label: string; points: number }[]; sheetNet: number | null };

function readSheet(ws: ExcelJS.Worksheet): Omit<Found, "code"> {
  // คอลัมน์ "12 เดือน" จากหัวตาราง
  let col12 = 0;
  for (let r = 1; r <= 10 && !col12; r++) {
    ws.getRow(r).eachCell((c, col) => {
      if (!col12 && squash(text(c)) === "12เดือน") col12 = col;
    });
  }
  if (!col12) throw new Error(`ชีต ${ws.name}: หาคอลัมน์ "12 เดือน" ไม่พบ`);

  const items: Found["items"] = [];
  let sheetNet: number | null = null;
  ws.eachRow((row) => {
    row.eachCell((c) => {
      const label = squash(text(c));
      if (/^หัก/.test(label)) {
        // ช่องว่าง = ไม่ได้หัก (เช่น สผว. มีป้าย "หัก ACP" แต่ไม่มีตัวเลข และคะแนนในไฟล์จัดลำดับเท่ากับคะแนนก่อนหัก)
        // การตรวจกับไฟล์จัดลำดับด้านล่างยืนยันอีกชั้นว่าการถือเป็นศูนย์นั้นถูก
        const points = text(row.getCell(col12)).trim() === "" ? 0 : num(row.getCell(col12));
        if (points === null) throw new Error(`ชีต ${ws.name}: บรรทัด "${label}" ช่อง 12 เดือนไม่ใช่ตัวเลข`);
        if (points !== 0) items.push({ category: categoryOf(label), label, points });
      }
      if (label === "คะแนนรวม") sheetNet = num(row.getCell(col12));
    });
  });
  return { items, sheetNet };
}

async function main() {
  if (!Number.isInteger(yearArg)) throw new Error("ต้องระบุปีบัญชี เช่น --year=2569");
  const db = new PrismaClient();
  try {
    const fy = await db.fiscalYear.findUnique({ where: { year: yearArg }, select: { id: true } });
    if (!fy) throw new Error(`ไม่พบปีบัญชี ${yearArg}`);
    const official = (ranking as { years: { fiscalYear: number; departments: { code: string; yearScore: number | null }[] }[] }).years.find(
      (y) => y.fiscalYear === yearArg
    );
    if (!official) throw new Error(`ไฟล์จัดลำดับไม่มีปี ${yearArg}`);

    const books = new Map<string, ExcelJS.Workbook>();
    const found: Found[] = [];
    for (const s of SHEETS) {
      if (!books.has(s.file)) {
        const b = new ExcelJS.Workbook();
        await b.xlsx.readFile(s.file);
        books.set(s.file, b);
      }
      const ws = books.get(s.file)!.getWorksheet(s.sheet);
      if (!ws) throw new Error(`ไม่พบชีต ${s.sheet} ใน ${s.file}`);
      found.push({ code: s.code, ...readSheet(ws) });
    }

    // คะแนนก่อนหักจากระบบ (สูตรเดียวกับระบบ: ผลรวม คะแนน × น้ำหนัก ÷ 100 ของไตรมาส 4)
    const departments = await db.department.findMany({ select: { id: true, code: true } });
    const idByCode = new Map(departments.map((d) => [d.code, d.id]));
    const indicators = await db.indicator.findMany({
      where: { fiscalYearId: fy.id, status: { not: "ARCHIVED" } },
      select: { departmentId: true, weight: true, mouScores: { where: { quarter: QUARTER }, select: { score: true } } },
    });
    const gross = new Map<string, number>();
    for (const i of indicators) {
      const s = i.mouScores[0]?.score;
      if (s !== null && s !== undefined) gross.set(i.departmentId, (gross.get(i.departmentId) ?? 0) + (s * i.weight) / 100);
    }

    let problems = 0;
    console.log("ส่วนงาน      ก่อนหัก    หัก      หลังหัก   ไฟล์จัดลำดับ  รายการ");
    for (const f of found) {
      const id = idByCode.get(f.code);
      if (!id) { console.error(`  ✗ ไม่พบรหัส ${f.code} ในระบบ`); problems++; continue; }
      const g = gross.get(id) ?? null;
      const ded = f.items.reduce((s, x) => s + x.points, 0);
      const net = g === null ? null : g - ded;
      const off = official.departments.find((d) => d.code === f.code)?.yearScore ?? null;
      const ok = net !== null && off !== null && Math.abs(net - off) < 0.0005;
      const sheetOk = f.sheetNet === null || (net !== null && Math.abs(f.sheetNet - net) < 0.0005);
      if (!ok || !sheetOk) problems++;
      console.log(
        `${ok && sheetOk ? "✓" : "✗"} ${f.code.padEnd(11)} ${g?.toFixed(4) ?? "  -   "}  ${ded.toFixed(4)}  ${net?.toFixed(4) ?? "-"}   ${off?.toFixed(4) ?? "-"}   ${f.items.map((x) => `${x.label} ${x.points}`).join(", ")}${sheetOk ? "" : `  (คะแนนรวมในชีต ${f.sheetNet})`}`
      );
    }
    const total = found.reduce((s, f) => s + f.items.length, 0);
    console.log(`\nพบรายการหัก ${total} รายการ ใน ${found.filter((f) => f.items.length).length} ส่วนงาน · ไม่ผ่าน ${problems}`);
    if (problems > 0) throw new Error("มีส่วนงานที่ไม่ผ่านการตรวจ ไม่บันทึกอะไร");
    if (!apply) { console.log("(ยังไม่บันทึก - ใส่ --apply เพื่อบันทึก)"); return; }

    await db.$transaction(async (tx) => {
      for (const f of found) {
        const departmentId = idByCode.get(f.code)!;
        // ลบของเดิมที่นำเข้าจากไฟล์ (ไม่มีผู้แก้) ของงวดนี้ก่อน แล้วใส่ชุดใหม่ - รันซ้ำได้ผลเท่าเดิม
        await tx.mouDeduction.deleteMany({ where: { fiscalYearId: fy.id, departmentId, quarter: QUARTER, updatedById: null } });
        for (const x of f.items) {
          await tx.mouDeduction.upsert({
            where: { fiscalYearId_departmentId_quarter_category: { fiscalYearId: fy.id, departmentId, quarter: QUARTER, category: x.category } },
            create: { fiscalYearId: fy.id, departmentId, quarter: QUARTER, category: x.category, points: x.points, note: `นำเข้าจากไฟล์ส่วนกลาง: ${x.label}` },
            update: { points: x.points, note: `นำเข้าจากไฟล์ส่วนกลาง: ${x.label}` },
          });
        }
      }
    });
    console.log(`บันทึกแล้ว ${total} รายการ (ปีบัญชี ${yearArg} ไตรมาส ${QUARTER})`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
