import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import * as b from "./backend";

const uri = "ui://signkit/draft-v1.html";
const mimeType = "text/html;profile=mcp-app";
export function registerViews(m: McpServer, account: string | null) {
  m.registerResource(
    "SignKit",
    uri,
    { mimeType, description: "Select PDFs or review draft fields in chat." },
    async () => ({
      contents: [
        {
          uri,
          mimeType,
          text: await readFile(join(process.cwd(), "lib/widget.html"), "utf8"),
          _meta: {
            ui: {
              prefersBorder: true,
              csp: { connectDomains: [], resourceDomains: [] },
            },
          },
        },
      ],
    }),
  );
  m.registerTool(
    "show_signkit",
    {
      description:
        "Show the SignKit in-chat PDF picker (no id) or interactive draft field editor (with id). Pass a one-based page and zero-based fileIndex to open a specific page. Never sends invitations.",
      inputSchema: {
        id: b.idSchema.optional(),
        page: z.number().int().min(1).max(200).optional(),
        fileIndex: z.number().int().min(0).max(4).optional(),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
      _meta: { ui: { resourceUri: uri }, "openai/outputTemplate": uri },
    },
    async (args) => {
      if (!account)
        return {
          isError: true,
          content: [{ type: "text", text: "Authentication required." }],
        };
      const state = { mode: args.id ? "review" : "import", ...args };
      return {
        structuredContent: state,
        content: [
          {
            type: "text",
            text: args.id
              ? "Review the draft in SignKit. Refresh get_document after edits."
              : "Select PDFs inside SignKit. No invitation will be sent.",
          },
        ],
      };
    },
  );
  m.registerTool(
    "save_draft_fields",
    {
      description:
        "Save only the full set of draft field placements from the editor, retaining the current people. No mail.",
      inputSchema: {
        id: b.idSchema,
        version: z.number(),
        fields: b.fieldsSchema,
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: { visibility: ["app"] },
        "openai/widgetAccessible": true,
        "openai/visibility": "private",
      },
    },
    async ({ id, version, fields }) => {
      try {
        if (!account) throw Error();
        const doc = await b.get(account, id);
        const saved = await b.prepare(
          account,
          id,
          { ...doc, fields },
          false,
          version,
        );
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                id,
                version: saved.updated,
                fields: saved.fields,
              }),
            },
          ],
        };
      } catch (e) {
        return {
          isError: true,
          content: [{ type: "text", text: b.message(e) }],
        };
      }
    },
  );
}
