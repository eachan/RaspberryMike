import type { ChatCompletionTool } from "openai/resources/chat/completions";
import { z } from "zod";
import { v4 as uuid } from "uuid";
import { eq } from "drizzle-orm";
import { db, runMigrations } from "./db";
import { dispatchJobs, intakeSessions } from "./db/schema";
import { getProperty } from "./properties";
import { searchOpenWOs } from "./mock-open-work-orders";

export const toolDefinitions: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "lookup_open_work_orders",
      description:
        "Search mock open work orders for this property to avoid duplicates and surface status.",
      parameters: {
        type: "object",
        properties: {
          search_query: {
            type: "string",
            description:
              "Short natural language: issue keywords (e.g. 'drain kitchen', 'GFCI').",
          },
        },
        required: ["search_query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "persist_intake_snapshot",
      description:
        "Save structured triage fields for reporting and UI (does not dispatch).",
      parameters: {
        type: "object",
        properties: {
          issues: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                trade: { type: "string" },
                priority: {
                  type: "string",
                  enum: ["emergency", "high", "medium", "low"],
                },
                responsibility: {
                  type: "string",
                  enum: ["hvh", "resident", "unclear"],
                },
                summary: { type: "string" },
              },
              required: [
                "title",
                "trade",
                "priority",
                "responsibility",
                "summary",
              ],
            },
          },
          recommended_dispatch: {
            type: "string",
            enum: ["none_yet", "in_house", "vendor", "not_applicable"],
          },
          notes_for_vendor: { type: "string" },
        },
        required: ["issues", "recommended_dispatch"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "publish_self_help_resolution",
      description:
        "Close intake: issue resolved without dispatch (after resident confirms).",
      parameters: {
        type: "object",
        properties: {
          resolution_summary: { type: "string" },
        },
        required: ["resolution_summary"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "publish_tenant_responsibility_guidance",
      description:
        "Close intake: resident-responsibility item handled with guidance only (no HVH work order).",
      parameters: {
        type: "object",
        properties: {
          topic: { type: "string" },
          guidance_summary: { type: "string" },
        },
        required: ["topic", "guidance_summary"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "schedule_dispatch_job",
      description:
        "Schedule a demo vendor/in-house window and create tracking. Only for HVH responsibility issues that need a visit.",
      parameters: {
        type: "object",
        properties: {
          trade: { type: "string" },
          priority: {
            type: "string",
            enum: ["emergency", "high", "medium", "low"],
          },
          issue_title: { type: "string" },
          issue_detail: { type: "string" },
          parts_guess: {
            type: "array",
            items: { type: "string" },
            description: "Preliminary parts or materials to prepare",
          },
        },
        required: ["trade", "priority", "issue_title", "issue_detail"],
      },
    },
  },
];

const PersistSchema = z.object({
  issues: z.array(
    z.object({
      title: z.string(),
      trade: z.string(),
      priority: z.enum(["emergency", "high", "medium", "low"]),
      responsibility: z.enum(["hvh", "resident", "unclear"]),
      summary: z.string(),
    })
  ),
  recommended_dispatch: z.enum([
    "none_yet",
    "in_house",
    "vendor",
    "not_applicable",
  ]),
  notes_for_vendor: z.string().optional(),
});

type ToolContext = {
  sessionId: string;
  propertyId: string;
};

export function handleToolCall(
  name: string,
  argsJson: string,
  ctx: ToolContext
): string {
  runMigrations();
  let args: unknown;
  try {
    args = JSON.parse(argsJson || "{}");
  } catch {
    return JSON.stringify({ error: "Invalid JSON arguments" });
  }

  const property = getProperty(ctx.propertyId);
  if (!property) {
    return JSON.stringify({ error: "Unknown property" });
  }

  switch (name) {
    case "lookup_open_work_orders": {
      const q = z.object({ search_query: z.string() }).parse(args);
      const matches = searchOpenWOs(property, q.search_query);
      return JSON.stringify({
        matches,
        hint:
          matches.length > 0
            ? "If this is the same issue, do not open a duplicate; offer to link to the existing request."
            : "No strong match in mock open WOs for this query.",
      });
    }
    case "persist_intake_snapshot": {
      const data = PersistSchema.parse(args);
      const record = {
        ...data,
        property: {
          id: property.id,
          address: `${property.addressLine}, ${property.city}, ${property.state} ${property.zip}`,
          salesforcePropertyId: property.salesforcePropertyId,
        },
        savedAt: new Date().toISOString(),
      };
      db.update(intakeSessions)
        .set({
          intakeRecord: JSON.stringify(record),
          updatedAt: new Date(),
        })
        .where(eq(intakeSessions.id, ctx.sessionId))
        .run();
      return JSON.stringify({ ok: true, record });
    }
    case "publish_self_help_resolution": {
      const p = z
        .object({ resolution_summary: z.string() })
        .parse(args);
      db.update(intakeSessions)
        .set({
          status: "resolved_self_help",
          intakeRecord: JSON.stringify({
            outcome: "self_help",
            resolution_summary: p.resolution_summary,
            closedAt: new Date().toISOString(),
          }),
          updatedAt: new Date(),
        })
        .where(eq(intakeSessions.id, ctx.sessionId))
        .run();
      return JSON.stringify({ ok: true, outcome: "self_help" });
    }
    case "publish_tenant_responsibility_guidance": {
      const p = z
        .object({
          topic: z.string(),
          guidance_summary: z.string(),
        })
        .parse(args);
      db.update(intakeSessions)
        .set({
          status: "resolved_tenant_responsibility",
          intakeRecord: JSON.stringify({
            outcome: "tenant_responsibility",
            topic: p.topic,
            guidance_summary: p.guidance_summary,
            closedAt: new Date().toISOString(),
          }),
          updatedAt: new Date(),
        })
        .where(eq(intakeSessions.id, ctx.sessionId))
        .run();
      return JSON.stringify({ ok: true, outcome: "tenant_responsibility" });
    }
    case "schedule_dispatch_job": {
      const p = z
        .object({
          trade: z.string(),
          priority: z.enum(["emergency", "high", "medium", "low"]),
          issue_title: z.string(),
          issue_detail: z.string(),
          parts_guess: z.array(z.string()).optional(),
        })
        .parse(args);

      const jobId = `JOB-${uuid().slice(0, 8).toUpperCase()}`;
      const contractors = [
        {
          name: "Blue Ridge Plumbing Co.",
          phone: "(512) 555-0142",
          trades: ["Plumbing", "Water heater"],
        },
        {
          name: "Capitol HVAC Services",
          phone: "(512) 555-0198",
          trades: ["HVAC"],
        },
        {
          name: "Lone Star Electric",
          phone: "(512) 555-0167",
          trades: ["Electrical"],
        },
        {
          name: "HVH In-House Maintenance",
          phone: "(512) 555-0100",
          trades: ["General", "Drywall", "Carpentry"],
        },
      ];
      const tradeLower = p.trade.toLowerCase();
      const pick =
        contractors.find((c) =>
          c.trades.some(
            (t) =>
              tradeLower.includes(t.toLowerCase()) ||
              t.toLowerCase().includes(tradeLower.split(/\s+/)[0] ?? "")
          )
        ) ?? contractors[3];

      const now = Date.now();
      const hour = 3600000;
      let startOffset = 24 * hour;
      if (p.priority === "emergency") startOffset = 2 * hour;
      else if (p.priority === "high") startOffset = 12 * hour;
      else if (p.priority === "medium") startOffset = 36 * hour;
      else startOffset = 96 * hour;

      const scheduledStart = new Date(now + startOffset);
      const scheduledEnd = new Date(now + startOffset + 3 * hour);

      const timeline = [
        {
          at: new Date(now).toISOString(),
          label: "Request received",
          detail: "Triage complete; dispatch package prepared.",
        },
        {
          at: new Date(now + 15 * 60000).toISOString(),
          label: "Vendor matched",
          detail: `${pick.name} assigned for ${p.trade}.`,
        },
        {
          at: new Date(now + 45 * 60000).toISOString(),
          label: "Visit window proposed",
          detail: `Proposed ${scheduledStart.toLocaleString()} – ${scheduledEnd.toLocaleString()}.`,
        },
        {
          at: new Date(now + 50 * 60000).toISOString(),
          label: "Awaiting confirmation",
          detail:
            "Demo data: vendor will confirm by text/call. You will see live updates here once integrated.",
        },
      ];

      db.insert(dispatchJobs)
        .values({
        id: jobId,
        sessionId: ctx.sessionId,
        contractorName: pick.name,
        contractorPhone: pick.phone,
        trade: p.trade,
        priority: p.priority,
        scheduledStart,
        scheduledEnd,
        status: "scheduled",
        partsList: JSON.stringify(p.parts_guess ?? []),
        timeline: JSON.stringify(timeline),
        createdAt: new Date(),
      })
        .run();

      db.update(intakeSessions)
        .set({
          status: "dispatched",
          dispatchJobId: jobId,
          intakeRecord: JSON.stringify({
            outcome: "dispatched",
            issue_title: p.issue_title,
            issue_detail: p.issue_detail,
            priority: p.priority,
            trade: p.trade,
            jobId,
            closedAt: new Date().toISOString(),
          }),
          updatedAt: new Date(),
        })
        .where(eq(intakeSessions.id, ctx.sessionId))
        .run();

      return JSON.stringify({
        ok: true,
        job_id: jobId,
        contractor: pick.name,
        contractor_phone: pick.phone,
        scheduled_start: scheduledStart.toISOString(),
        scheduled_end: scheduledEnd.toISOString(),
        parts: p.parts_guess ?? [],
      });
    }
    default:
      return JSON.stringify({ error: "Unknown tool" });
  }
}
