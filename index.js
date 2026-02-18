#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const API_KEY = process.env.CHILIPIPER_API_KEY;
const DOMAIN = process.env.CHILIPIPER_DOMAIN;

const BASE_URL = "https://api.chilipiper.com";
const FIRE_URL = "https://fire.chilipiper.com";

async function cpFetch(url, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(API_KEY ? { "x-api-token": API_KEY } : {}),
    ...options.headers,
  };
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`ChiliPiper API ${res.status}: ${text}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const server = new McpServer({
  name: "chilipiper",
  version: "1.0.0",
});

// --- Tool: Route a lead via the marketing API ---
server.tool(
  "route_lead",
  "Route a lead through a ChiliPiper Concierge router. Submits lead/form data and returns a booking calendar URL.",
  {
    email: z.string().describe("Lead's email address (required)"),
    router: z.string().describe("Router name/slug to route through"),
    first_name: z.string().optional().describe("Lead's first name"),
    last_name: z.string().optional().describe("Lead's last name"),
    company: z.string().optional().describe("Lead's company name"),
    phone: z.string().optional().describe("Lead's phone number"),
    title: z.string().optional().describe("Lead's job title"),
    redirect_url: z
      .string()
      .optional()
      .describe("URL to redirect after booking"),
    locale: z.string().optional().describe("Language locale (e.g. en-US)"),
    account_id: z
      .string()
      .optional()
      .describe("Salesforce Account ID to associate"),
    meeting_type_id: z
      .string()
      .optional()
      .describe("Force a specific meeting type by UUID"),
    extra_fields: z
      .record(z.string())
      .optional()
      .describe("Additional form fields as key-value pairs"),
  },
  async ({
    email,
    router,
    first_name,
    last_name,
    company,
    phone,
    title,
    redirect_url,
    locale,
    account_id,
    meeting_type_id,
    extra_fields,
  }) => {
    if (!DOMAIN) {
      return {
        content: [
          {
            type: "text",
            text: "Error: CHILIPIPER_DOMAIN environment variable is not set.",
          },
        ],
      };
    }

    const form = {
      PersonEmail: email,
      ...(first_name && { FirstName: first_name }),
      ...(last_name && { LastName: last_name }),
      ...(company && { Company: company }),
      ...(phone && { Phone: phone }),
      ...(title && { Title: title }),
      ...(extra_fields || {}),
    };

    const options = {
      router,
      ...(redirect_url && { dynamicRedirectLink: redirect_url }),
      ...(locale && { locale }),
      ...(account_id && { accountId: account_id }),
      ...(meeting_type_id && { meetingTypeId: meeting_type_id }),
      trigger: "ThirdPartyForm",
    };

    try {
      const result = await cpFetch(`${BASE_URL}/marketing/${DOMAIN}`, {
        method: "POST",
        body: JSON.stringify({ form, options }),
      });
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    } catch (err) {
      return {
        content: [{ type: "text", text: `Error: ${err.message}` }],
      };
    }
  }
);

// --- Tool: Route via Concierge fire endpoint ---
server.tool(
  "route_concierge",
  "Route a lead via the ChiliPiper Concierge fire endpoint. Returns the booking calendar URL for an inbound router.",
  {
    router_slug: z
      .string()
      .describe("The inbound Concierge router URL slug"),
    email: z.string().describe("Lead's email address"),
    first_name: z.string().optional().describe("Lead's first name"),
    last_name: z.string().optional().describe("Lead's last name"),
    company: z.string().optional().describe("Lead's company"),
    phone: z.string().optional().describe("Lead's phone"),
    extra_fields: z
      .record(z.string())
      .optional()
      .describe("Additional fields as key-value pairs"),
  },
  async ({
    router_slug,
    email,
    first_name,
    last_name,
    company,
    phone,
    extra_fields,
  }) => {
    const body = {
      PersonEmail: email,
      ...(first_name && { FirstName: first_name }),
      ...(last_name && { LastName: last_name }),
      ...(company && { Company: company }),
      ...(phone && { Phone: phone }),
      ...(extra_fields || {}),
    };

    try {
      const result = await cpFetch(
        `${FIRE_URL}/concierge-router/${router_slug}/rest`,
        {
          method: "POST",
          body: JSON.stringify(body),
        }
      );
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    } catch (err) {
      return {
        content: [{ type: "text", text: `Error: ${err.message}` }],
      };
    }
  }
);

// --- Tool: Generate a booking link ---
server.tool(
  "get_booking_link",
  "Generate a direct booking link for a ChiliPiper queue or meeting type.",
  {
    queue_slug: z.string().describe("Queue or booking page slug"),
    email: z.string().optional().describe("Pre-fill lead email"),
    first_name: z.string().optional().describe("Pre-fill lead first name"),
    last_name: z.string().optional().describe("Pre-fill lead last name"),
  },
  async ({ queue_slug, email, first_name, last_name }) => {
    const domain = DOMAIN || "your-domain";
    const params = new URLSearchParams();
    if (email) params.set("email", email);
    if (first_name) params.set("firstName", first_name);
    if (last_name) params.set("lastName", last_name);

    const qs = params.toString();
    const link = `https://calendar.chilipiper.com/${domain}/${queue_slug}${qs ? "?" + qs : ""}`;

    return {
      content: [{ type: "text", text: `Booking link: ${link}` }],
    };
  }
);

// --- Tool: Check config ---
server.tool(
  "check_config",
  "Validate ChiliPiper MCP configuration. Shows current settings and tests API connectivity.",
  {},
  async () => {
    const config = {
      domain: DOMAIN || "(not set)",
      api_key: API_KEY ? `${API_KEY.substring(0, 8)}...` : "(not set)",
      base_url: BASE_URL,
      fire_url: FIRE_URL,
    };

    let connectivity = "untested";
    try {
      const res = await fetch(
        `${BASE_URL}/marketing/${DOMAIN || "test"}`,
        { method: "OPTIONS" }
      );
      connectivity = `reachable (HTTP ${res.status})`;
    } catch (err) {
      connectivity = `unreachable: ${err.message}`;
    }

    return {
      content: [
        {
          type: "text",
          text: `ChiliPiper MCP Config:\n${JSON.stringify(config, null, 2)}\n\nConnectivity: ${connectivity}`,
        },
      ],
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
