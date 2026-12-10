// Local demo data for the element stage records feature. Re-runnable: deletes and recreates the sample projects.
// Run: pnpm --filter @icp/server exec tsx src/scripts/seedSample.ts  (after seed:admin)
import "../config/env.js";
import type { ElementStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { hashPassword } from "../lib/password.js";
import { toBase62 } from "../utils/base62.js";

const SAMPLE_PASSWORD = "password123"; // local demo accounts only
const PROJECTS = ["Marikina Drainage Improvement", "Pasig Riverside Catch Basins", "Quezon City Drainage Program"];
const d = (s: string) => new Date(`${s}T00:00:00Z`);

async function upsertUser(email: string, fullName: string, role: "admin" | "editor" | "client") {
  const passwordHash = await hashPassword(SAMPLE_PASSWORD);
  return prisma.user.upsert({
    where: { email },
    update: { fullName, role, status: "Active", isActive: true, passwordHash },
    create: { email, fullName, role, status: "Active", isActive: true, passwordHash },
  });
}

type StageSeed =
  | { stage: "PRE_DELIVERY_INSPECTION"; date: string; person: string; rows: Omit<Prisma.InspectionRowCreateManyStageRecordInput, "sortOrder">[] }
  | { stage: "DELIVERY_RECEIVING"; date: string; person: string; rows: Omit<Prisma.ReceivingRowCreateManyStageRecordInput, "sortOrder">[] }
  | { stage: "INSTALLATION"; date: string; rows: Omit<Prisma.InstallationRowCreateManyStageRecordInput, "sortOrder">[] };

type ElementSeed = {
  batch: number;
  serial: string;
  name: string;
  location: string;
  cast: string;
  stages: StageSeed[];
  legacyDelivered?: boolean;
};

// Rows are [batch, passed, failed|damaged]; failed inspection pieces are repaired on the inspection date unless `unrepaired`.
type QtyRow = [batch: string, passed: number, bad?: number];
const inspected = (date: string, rows: QtyRow[], unrepaired = false): StageSeed => ({
  stage: "PRE_DELIVERY_INSPECTION",
  date,
  person: "Engr. R. Santos",
  rows: rows.map(([batch, passedQty, failedQty = 0]) => ({
    batch,
    passedQty,
    failedQty,
    ...(failedQty ? { observedDamage: "Chipped edge on lifting point", repairDate: unrepaired ? null : d(date) } : {}),
  })),
});
const received = (date: string, rows: QtyRow[]): StageSeed => ({
  stage: "DELIVERY_RECEIVING",
  date,
  person: "J. Dela Cruz",
  rows: rows.map(([batch, passedQty, damagedQty = 0]) => ({
    batch,
    passedQty,
    damagedQty,
    remarks: damagedQty ? "Hairline crack on one corner, noted on DR" : null,
  })),
});
const installed = (date: string, batch: string, cb: number): StageSeed => ({
  stage: "INSTALLATION",
  date,
  rows: [
    { batch, catchBasinNumber: `CB-${cb}`, direction: "North", isEndPart: false, remarks: "Aligned with road centerline" },
    { batch, catchBasinNumber: `CB-${cb + 1}`, direction: "East", isEndPart: true, remarks: "End of run" },
  ],
});

const STATUS_FOR: Record<StageSeed["stage"], ElementStatus> = {
  PRE_DELIVERY_INSPECTION: "Inspected",
  DELIVERY_RECEIVING: "Received",
  INSTALLATION: "Installed",
};

const SAMPLE: { name: string; location: string; client: string; started: string; status: "Ongoing" | "Completed"; completed?: string; elements: ElementSeed[] }[] = [
  {
    name: PROJECTS[0],
    location: "Marikina City, Metro Manila",
    client: "City Engineering Office of Marikina",
    started: "2026-08-03",
    status: "Ongoing",
    elements: [
      { batch: 1, serial: "MDI-CB-001", name: "Catch Basin Cover", location: "J.P. Rizal St.", cast: "2026-09-02", stages: [inspected("2026-09-20", [["B1", 12]]), received("2026-09-24", [["B1", 12]]), installed("2026-10-01", "B1", 12)] },
      { batch: 1, serial: "MDI-CB-002", name: "Catch Basin Cover", location: "J.P. Rizal St.", cast: "2026-09-02", stages: [inspected("2026-09-20", [["B1", 10, 2], ["B2", 8]]), received("2026-09-25", [["B1", 11, 1], ["B2", 8]])] },
      { batch: 1, serial: "MDI-BC-001", name: "Precast Box Culvert 1.2 x 1.2 m", location: "Sumulong Hwy.", cast: "2026-09-05", stages: [inspected("2026-09-22", [["B1", 4]])] },
      { batch: 2, serial: "MDI-CB-003", name: "Catch Basin Cover", location: "Gil Fernando Ave.", cast: "2026-10-14", stages: [] },
      { batch: 2, serial: "MDI-CB-004", name: "Catch Basin Cover", location: "Gil Fernando Ave.", cast: "2026-10-14", stages: [] },
      { batch: 2, serial: "MDI-PP-001", name: "Precast Pipe 910 mm", location: "Gil Fernando Ave.", cast: "2026-10-16", stages: [inspected("2026-11-03", [["B2", 8, 1]], true)] },
    ],
  },
  {
    name: PROJECTS[1],
    location: "Pasig City, Metro Manila",
    client: "DPWH Metro Manila 1st DEO",
    started: "2026-03-10",
    status: "Completed",
    completed: "2026-07-30",
    elements: [
      { batch: 1, serial: "PRC-CB-001", name: "Catch Basin Body", location: "C. Raymundo Ave.", cast: "2026-04-01", stages: [inspected("2026-04-15", [["B1", 6]]), received("2026-04-18", [["B1", 6]]), installed("2026-04-25", "B1", 40)] },
      { batch: 1, serial: "PRC-CB-002", name: "Catch Basin Body", location: "C. Raymundo Ave.", cast: "2026-04-01", stages: [inspected("2026-04-15", [["B1", 6]]), received("2026-04-18", [["B1", 6]]), installed("2026-04-26", "B1", 42)] },
      // Delivered before the stage records feature existed: no records, stored with the legacy status.
      { batch: 1, serial: "PRC-CB-003", name: "Catch Basin Body", location: "C. Raymundo Ave.", cast: "2026-04-03", stages: [], legacyDelivered: true },
    ],
  },
  {
    // Large project for exercising batch pagination and search: 200 batches, 1–3 elements each, mixed stages.
    name: PROJECTS[2],
    location: "Quezon City, Metro Manila",
    client: "Quezon City Engineering Department",
    started: "2026-01-05",
    status: "Ongoing",
    elements: Array.from({ length: 200 }, (_, i) => i + 1).flatMap((b) => {
      const day = (offset: number) => new Date(Date.UTC(2026, 0, 10 + b + offset)).toISOString().slice(0, 10);
      const tag = `B${b}`;
      const progress = b % 4; // 0 casted, 1 inspected, 2 received, 3 installed
      const stages: StageSeed[] = [
        ...(progress >= 1 ? [inspected(day(10), [[tag, 6]])] : []),
        ...(progress >= 2 ? [received(day(14), [[tag, 6]])] : []),
        ...(progress >= 3 ? [installed(day(20), tag, b * 2)] : []),
      ];
      return Array.from({ length: 1 + (b % 3) }, (_, j): ElementSeed => ({
        batch: b,
        serial: `QCD-${String(b).padStart(3, "0")}-${j + 1}`,
        name: ["Catch Basin Cover", "Catch Basin Body", "Precast Pipe 910 mm"][j],
        location: ["Commonwealth Ave.", "Katipunan Ave.", "E. Rodriguez Sr. Ave.", "Quezon Ave."][b % 4],
        cast: day(0),
        stages,
      }));
    }),
  },
];

async function main() {
  const adminEmail = process.env.ADMIN_EMAIL?.toLowerCase();
  const admin = adminEmail ? await prisma.user.findUnique({ where: { email: adminEmail } }) : null;
  if (!admin) throw new Error("Run seed:admin first (ADMIN_EMAIL user not found).");
  const sampleAdmin = await upsertUser("sample@test.com", "Sample Admin", "admin");
  const editor = await upsertUser("editor.sample@icp.test", "Maria Reyes (Sample Editor)", "editor");
  const client = await upsertUser("client.sample@icp.test", "City Engineer (Sample Client)", "client");

  await prisma.project.deleteMany({ where: { name: { in: PROJECTS } } });

  for (const p of SAMPLE) {
    const project = await prisma.project.create({
      data: {
        name: p.name,
        location: p.location,
        clientName: p.client,
        dateStarted: d(p.started),
        status: p.status,
        completionDate: p.completed ? d(p.completed) : null,
        thumbnail: "http://localhost:5173/logo-icp.webp",
        createdById: admin.id,
        projectCode: `TMP_${Date.now()}_${Math.random()}`,
      },
    });
    await prisma.project.update({ where: { id: project.id }, data: { projectCode: `PRJ${project.seq.toString().padStart(4, "0")}` } });

    for (const e of p.elements) {
      const last = e.stages.at(-1);
      const status: ElementStatus = e.legacyDelivered ? "Delivered" : last ? STATUS_FOR[last.stage] : "Casted";
      const el = await prisma.element.create({
        data: {
          projectId: project.id,
          batch: e.batch,
          serialNumber: e.serial,
          name: e.name,
          location: e.location,
          status,
          castingDate: d(e.cast),
          createdById: admin.id,
        },
      });
      await prisma.element.update({ where: { id: el.id }, data: { shortToken: toBase62(el.seq) } });

      for (const s of e.stages) {
        const base = { elementId: el.id, projectId: project.id, stage: s.stage, date: d(s.date), createdById: editor.id, updatedById: editor.id };
        const withOrder = <T,>(rows: T[]) => rows.map((r, i) => ({ ...r, sortOrder: i }));
        if (s.stage === "PRE_DELIVERY_INSPECTION") {
          await prisma.stageRecord.create({ data: { ...base, personName: s.person, inspection: { createMany: { data: withOrder(s.rows) } } } });
        } else if (s.stage === "DELIVERY_RECEIVING") {
          await prisma.stageRecord.create({ data: { ...base, personName: s.person, receiving: { createMany: { data: withOrder(s.rows) } } } });
        } else {
          await prisma.stageRecord.create({ data: { ...base, install: { createMany: { data: withOrder(s.rows) } } } });
        }
        await prisma.activity.create({
          data: { projectId: project.id, elementId: el.id, action: `${s.stage === "PRE_DELIVERY_INSPECTION" ? "Pre-Delivery Inspection" : s.stage === "DELIVERY_RECEIVING" ? "Delivery Receiving" : "Installation"} saved`, description: `Status set to ${STATUS_FOR[s.stage]}`, type: "status", actorId: editor.id, occurredAt: d(s.date) },
        });
      }
    }
    console.log(`Seeded ${p.name} (${p.elements.length} elements)`);
  }
  console.log(`Sample accounts: ${sampleAdmin.email}, ${editor.email}, ${client.email} (password ${SAMPLE_PASSWORD})`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
