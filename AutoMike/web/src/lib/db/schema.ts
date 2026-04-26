import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const intakeSessions = sqliteTable("intake_sessions", {
  id: text("id").primaryKey(),
  propertyId: text("property_id").notNull(),
  residentName: text("resident_name").notNull(),
  residentPhone: text("resident_phone").notNull(),
  residentEmail: text("resident_email"),
  status: text("status").notNull().default("active"),
  /** Latest structured intake snapshot (JSON) */
  intakeRecord: text("intake_record"),
  /** Linked dispatch job id when scheduled */
  dispatchJobId: text("dispatch_job_id"),
  /** One-line AI summary for dashboard list (regenerated as conversation grows). */
  conversationSummary: text("conversation_summary"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

export const intakeMessages = sqliteTable("intake_messages", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => intakeSessions.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  /** Plain text or JSON string for tool metadata */
  content: text("content").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const dispatchJobs = sqliteTable("dispatch_jobs", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => intakeSessions.id, { onDelete: "cascade" }),
  contractorName: text("contractor_name").notNull(),
  contractorPhone: text("contractor_phone").notNull(),
  trade: text("trade").notNull(),
  priority: text("priority").notNull(),
  scheduledStart: integer("scheduled_start", { mode: "timestamp" }).notNull(),
  scheduledEnd: integer("scheduled_end", { mode: "timestamp" }).notNull(),
  status: text("status").notNull(),
  partsList: text("parts_list"),
  timeline: text("timeline").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export type IntakeSessionRow = typeof intakeSessions.$inferSelect;
export type DispatchJobRow = typeof dispatchJobs.$inferSelect;
