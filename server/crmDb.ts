/**
 * The server's own access to the CRM records, for the lead sync and the
 * dialer's webhooks. It signs in as the `crm_server` database login
 * (CRM_DATABASE_URL, through Supabase's transaction pooler): that login reads
 * and writes the crm_* tables and reads profiles, nothing else.
 *
 * A record the server saves shows up in every open CRM straight away
 * (Supabase Realtime), with writer "server" and no updated_by.
 */

import postgres from "postgres";
import { HttpError } from "./http.js";

export const CRM_TABLES = [
  "crm_leads",
  "crm_contacts",
  "crm_opportunities",
  "crm_tasks",
  "crm_activities",
  "crm_conversations",
  "crm_chat_messages",
  "crm_notifications",
] as const;
export type CrmTable = (typeof CRM_TABLES)[number];

let client: postgres.Sql | null = null;

/** The database client (one per function instance). */
export function crmDb(): postgres.Sql {
  if (client) return client;
  const url = process.env.CRM_DATABASE_URL;
  if (!url) {
    console.error("[crmDb] CRM_DATABASE_URL is not set on this server");
    throw new HttpError(503, "crm_db_not_connected", "The CRM database isn't connected on this server yet. Ask an admin.");
  }
  // The transaction pooler can't keep prepared statements.
  client = postgres(url, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 10 });
  return client;
}

/** Save records (each with an `id`): new ones are added, existing ones replaced. */
export async function upsertRecords(table: CrmTable, records: { id: string }[]): Promise<void> {
  if (!records.length) return;
  const db = crmDb();
  // Sent as one jsonb parameter (the client encodes it as JSON).
  const rows = records.map((r) => ({ id: r.id, data: r }));
  await db`
    insert into ${db(table)} (id, data, writer)
    select x.id, x.data, 'server'
    from jsonb_to_recordset(${rows as never}::jsonb) as x(id text, data jsonb)
    on conflict (id) do update set data = excluded.data, writer = excluded.writer
  `;
}

/** The records with these ids (missing ones are left out). */
export async function readRecords<T extends { id: string }>(table: CrmTable, ids: string[]): Promise<T[]> {
  if (!ids.length) return [];
  const db = crmDb();
  const rows = await db<{ id: string; data: T }[]>`select id, data from ${db(table)} where id = any(${ids}::text[])`;
  return rows.map((r) => ({ ...r.data, id: r.id }));
}

/** Contacts whose phone ends in these 10 digits: how a call or text finds its lead. */
export async function contactsByPhone<T extends { id: string; leadId: string }>(phone: string): Promise<T[]> {
  const phone10 = phone.replace(/\D/g, "").slice(-10);
  if (phone10.length !== 10) return [];
  const db = crmDb();
  const rows = await db<{ id: string; data: T }[]>`select id, data from crm_contacts where phone10 = ${phone10}`;
  return rows.map((r) => ({ ...r.data, id: r.id }));
}
