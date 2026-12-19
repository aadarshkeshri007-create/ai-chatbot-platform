import assert from "node:assert/strict";
import test from "node:test";
import { buildLeadsCsv, escapeCsvCell } from "../../lib/csv.ts";

test("escapeCsvCell neutralizes spreadsheet formula prefixes", () => {
  assert.equal(escapeCsvCell("=SUM(A1:A2)"), `"'=SUM(A1:A2)"`);
  assert.equal(escapeCsvCell("+12345"), `"'+12345"`);
  assert.equal(escapeCsvCell("-cmd"), `"'-cmd"`);
  assert.equal(escapeCsvCell("@evil"), `"'@evil"`);
  assert.equal(escapeCsvCell("\tfoo"), `"'\tfoo"`);
});

test("escapeCsvCell escapes double quotes and nullish values", () => {
  assert.equal(escapeCsvCell(`He said "hello"`), `"He said ""hello"""`);
  assert.equal(escapeCsvCell(null), `""`);
  assert.equal(escapeCsvCell(undefined), `""`);
});

test("buildLeadsCsv outputs header row and CRLF-delimited lead records with safe phone", () => {
  const csv = buildLeadsCsv([
    {
      id: "lead-1",
      name: "Ada Lovelace",
      email: "ada@example.com",
      phone: "+91 98765 43210",
      question: "Need pricing, please",
      created_at: "2026-12-20T00:00:00.000Z",
      webhook_delivery_status: "failed",
      webhook_attempts: 2,
      webhook_last_error: "N8N_WEBHOOK_AUTH_REJECTED",
      webhook_acknowledged_at: null,
    },
  ]);
  const lines = csv.split("\r\n");
  assert.equal(lines.length, 2);
  assert.equal(
    lines[0],
    `"Lead ID","Created At","Name","Email","Phone","Question","Delivery Status","Attempts","Last Error Code","Acknowledged At"`,
  );
  assert.match(lines[1], /^"lead-1","2026-12-20T00:00:00\.000Z","Ada Lovelace","ada@example\.com","'\+91 98765 43210","Need pricing, please","failed","2","N8N_WEBHOOK_AUTH_REJECTED",""$/);
});
