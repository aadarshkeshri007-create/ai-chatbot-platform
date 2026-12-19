const FORMULA_PREFIX_PATTERN = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const neutralized = FORMULA_PREFIX_PATTERN.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export type LeadExportRow = {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  question: string;
  created_at: string;
  webhook_delivery_status: string;
  webhook_attempts: number;
  webhook_last_error: string | null;
  webhook_acknowledged_at: string | null;
};

export function buildLeadsCsv(leads: LeadExportRow[]): string {
  const headers = [
    "Lead ID",
    "Created At",
    "Name",
    "Email",
    "Phone",
    "Question",
    "Delivery Status",
    "Attempts",
    "Last Error Code",
    "Acknowledged At",
  ];
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...leads.map((lead) =>
      [
        lead.id,
        lead.created_at,
        lead.name,
        lead.email,
        lead.phone ?? "",
        lead.question,
        lead.webhook_delivery_status,
        lead.webhook_attempts,
        lead.webhook_last_error ?? "",
        lead.webhook_acknowledged_at ?? "",
      ]
        .map(escapeCsvCell)
        .join(","),
    ),
  ];
  return lines.join("\r\n");
}
