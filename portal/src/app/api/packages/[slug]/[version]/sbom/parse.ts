// Pure SBOM document parser, shared by the SBOM upload route and the live
// repo reader (`src/lib/sbom/repo-sbom.ts`). Detects CycloneDX vs SPDX JSON,
// extracts the spec version + author, and hands the document back untouched
// (the caller reads version/timestamp from it). Returns null when the body
// is not a recognizable SBOM document. No I/O, no Next.js imports — safe to
// use from route handlers, server components and the node test runner.

export type ParsedSbom = {
  format: "cyclonedx" | "spdx";
  specVersion: string | null;
  author: string | null;
  document: unknown;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

// CycloneDX `metadata.tools`: legacy array of { vendor?, name? } or the
// newer { components: [...] } shape. Author is "Vendor Name" of the first
// tool that names one.
function authorFromTools(tools: unknown): string | null {
  const list: unknown[] = Array.isArray(tools)
    ? tools
    : ((asRecord(tools)?.components as unknown[] | undefined) ?? []);
  if (!Array.isArray(list)) return null;
  for (const entry of list) {
    const tool = asRecord(entry);
    if (!tool) continue;
    const vendor = typeof tool.vendor === "string" ? tool.vendor.trim() : "";
    const name = typeof tool.name === "string" ? tool.name.trim() : "";
    const author = [vendor, name].filter(Boolean).join(" ");
    if (author) return author;
  }
  return null;
}

// SPDX `creationInfo.creators`: entries like "Person: Jane Doe",
// "Organization: ACME" or "Tool: ...". First person/organization wins,
// with the prefix stripped.
function authorFromCreators(creators: unknown): string | null {
  if (!Array.isArray(creators)) return null;
  for (const entry of creators) {
    if (typeof entry !== "string") continue;
    const m = /^(?:Person|Organization):\s*(.+)$/.exec(entry.trim());
    if (m) return m[1].trim();
  }
  return null;
}

export function parseSbom(_filename: string | null, body: unknown): ParsedSbom | null {
  const doc = asRecord(body);
  if (doc === null) return null;

  // CycloneDX: { bomFormat: "CycloneDX", specVersion: "1.5", metadata: {...} }
  if (doc.bomFormat === "CycloneDX") {
    const metadata = asRecord(doc.metadata);
    return {
      format: "cyclonedx",
      specVersion: typeof doc.specVersion === "string" ? doc.specVersion : null,
      author: authorFromTools(metadata?.tools),
      document: body,
    };
  }

  // SPDX: { spdxVersion: "SPDX-2.3", ... }
  if (typeof doc.spdxVersion === "string" && doc.spdxVersion.startsWith("SPDX-")) {
    const creationInfo = asRecord(doc.creationInfo);
    return {
      format: "spdx",
      specVersion: doc.spdxVersion,
      author: authorFromCreators(creationInfo?.creators),
      document: body,
    };
  }

  return null;
}
