/**
 * One-time fix: put every existing member back on their real renewal day.
 *
 * Memberships created before the calendar-cycle fix used a fixed 30-day
 * window, so in a 31-day month the next cycle started a day early and the
 * anchor slid backwards. Most members are 1 day off; anyone who landed on
 * the 31st would ratchet down to the 28th after February and stay there.
 *
 * For each member's CURRENT membership this extends `end_date` so the next
 * cycle starts on the day-of-month they originally joined. It only ever
 * moves the date FORWARD — nobody loses a day they paid for; each member
 * gains back the day or two the drift took.
 *
 *   npx tsx scripts/reanchor-membership-dates.ts            # DRY RUN, writes nothing
 *   npx tsx scripts/reanchor-membership-dates.ts --apply    # actually writes
 *
 * Run this AFTER the calendar-cycle fix is deployed. Doing it first would
 * work, but the next renewal would re-drift under the old logic.
 *
 * Idempotent: a second run finds everyone aligned and reports no changes.
 */
import "./_load-env";

import { and, eq, gte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { memberships, profiles } from "../src/db/schema";
import { todayInSL } from "../src/lib/tz";
import { addDays, format, getDate, lastDayOfMonth, parseISO } from "date-fns";

const APPLY = process.argv.includes("--apply");

// This is a one-off against PRODUCTION, but .env.local deliberately points at
// the dev project and must stay that way (tests wipe whatever it names). So
// the prod URL is passed in for this run only and never written to a file:
//
//   $env:REANCHOR_DATABASE_URL="postgres://..."   (PowerShell)
//   npx tsx scripts/reanchor-membership-dates.ts
//
// Falls back to DATABASE_URL so a dry run against dev works with no setup.
const connStr =
  process.env.REANCHOR_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connStr) throw new Error("No REANCHOR_DATABASE_URL or DATABASE_URL set.");
const client = postgres(connStr, { prepare: false, max: 1 });
const db = drizzle(client, { schema });

/**
 * Names the Supabase project this run will hit, so the operator can confirm
 * dev vs prod before applying. On the pooler the ref is in the USERNAME
 * (`postgres.<ref>@aws-...pooler.supabase.com`), not the host; on a direct
 * connection it's the `db.<ref>.supabase.co` host.
 */
function describeTarget(url: string): string {
  const host = url.match(/@([^:/?]+)/)?.[1] ?? "unknown-host";
  const ref =
    url.match(/\/\/postgres\.([a-z0-9]{16,})/)?.[1] ??
    host.match(/db\.([a-z0-9]{16,})\.supabase/)?.[1];
  return ref ? `${host}  → project ${ref}` : host;
}

/**
 * The first date on or after `from` whose day-of-month is `anchorDay`.
 * A month shorter than the anchor (no 31st in September) falls back to that
 * month's last day, so the member is never pushed a whole extra month out.
 */
function nextAnchorOnOrAfter(from: Date, anchorDay: number): Date {
  let probe = from;
  for (let i = 0; i < 62; i++) {
    const lastDay = getDate(lastDayOfMonth(probe));
    const effective = Math.min(anchorDay, lastDay);
    if (getDate(probe) === effective) return probe;
    probe = addDays(probe, 1);
  }
  throw new Error(`could not find anchor day ${anchorDay} from ${format(from, "yyyy-MM-dd")}`);
}

async function main() {
  const today = todayInSL();
  console.log(`\nTarget DB : ${describeTarget(connStr!)}`);
  console.log(`Today (SL): ${today}`);
  console.log(APPLY ? "MODE: APPLY (will write)\n" : "MODE: DRY RUN (writes nothing)\n");

  // Each member's join date = their earliest membership start.
  const joinRows = await db
    .select({
      memberId: memberships.memberId,
      joinDate: sql<string>`min(${memberships.startDate})::text`,
    })
    .from(memberships)
    .groupBy(memberships.memberId);
  const joinDateBy = new Map(joinRows.map((r) => [r.memberId, r.joinDate]));

  // Current membership per member: active and not yet ended.
  const currentRows = await db
    .select({
      id: memberships.id,
      memberId: memberships.memberId,
      startDate: memberships.startDate,
      endDate: memberships.endDate,
      fullName: profiles.fullName,
    })
    .from(memberships)
    .innerJoin(profiles, eq(profiles.id, memberships.memberId))
    .where(
      and(eq(memberships.status, "active"), gte(memberships.endDate, today)),
    )
    .orderBy(profiles.fullName);

  // A member could in theory hold two stacked active rows; only the last one
  // determines when the next cycle starts, so re-anchor that one.
  const latestPerMember = new Map<string, (typeof currentRows)[number]>();
  for (const row of currentRows) {
    const seen = latestPerMember.get(row.memberId);
    if (!seen || row.endDate > seen.endDate) latestPerMember.set(row.memberId, row);
  }

  const changes: {
    id: string;
    name: string;
    anchorDay: number;
    from: string;
    to: string;
    days: number;
  }[] = [];
  let alreadyOk = 0;

  for (const row of latestPerMember.values()) {
    const joinDate = joinDateBy.get(row.memberId);
    if (!joinDate) continue;
    const anchorDay = getDate(parseISO(joinDate));

    const nextCycleStart = addDays(parseISO(row.endDate), 1);
    const wantedStart = nextAnchorOnOrAfter(nextCycleStart, anchorDay);
    const newEnd = format(addDays(wantedStart, -1), "yyyy-MM-dd");

    if (newEnd === row.endDate) {
      alreadyOk++;
      continue;
    }
    const days = Math.round(
      (parseISO(newEnd).getTime() - parseISO(row.endDate).getTime()) / 86_400_000,
    );
    changes.push({
      id: row.id,
      name: row.fullName.split("@")[0],
      anchorDay,
      from: row.endDate,
      to: newEnd,
      days,
    });
  }

  console.log(`Active memberships: ${latestPerMember.size}`);
  console.log(`Already on the right day: ${alreadyOk}`);
  console.log(`Need shifting: ${changes.length}\n`);

  if (changes.length > 0) {
    console.log(
      "MEMBER".padEnd(26) + "PAYS ON".padEnd(9) + "END".padEnd(13) + "NEW END".padEnd(13) + "GAIN",
    );
    console.log("-".repeat(68));
    for (const c of changes) {
      console.log(
        c.name.slice(0, 25).padEnd(26) +
          `${c.anchorDay}`.padEnd(9) +
          c.from.padEnd(13) +
          c.to.padEnd(13) +
          `+${c.days}d`,
      );
    }
    const total = changes.reduce((s, c) => s + c.days, 0);
    console.log(`\nTotal free days granted: ${total} across ${changes.length} member(s).`);
    // Nobody should ever lose a day — the anchor search only moves forward.
    const shrinking = changes.filter((c) => c.days < 0);
    if (shrinking.length > 0) {
      console.error(`\nABORT: ${shrinking.length} row(s) would SHORTEN. That is a bug — not writing.`);
      process.exit(1);
    }
  }

  if (!APPLY) {
    console.log("\nDry run — nothing written. Re-run with --apply to commit these changes.\n");
    return;
  }

  for (const c of changes) {
    await db
      .update(memberships)
      .set({ endDate: c.to })
      .where(eq(memberships.id, c.id));
  }
  console.log(`\nApplied ${changes.length} update(s).\n`);
}

process.on("exit", () => {
  void client.end();
});

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
