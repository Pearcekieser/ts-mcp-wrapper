#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { MCPClientPool } from "./mcp-client-pool.js";
import { SpecGenerator } from "./spec-generator.js";
import { ScriptExecutor } from "./script-executor.js";
import { loadConfig } from "./config.js";
import { tryCatch } from "./try-catch.js";

const server = new Server(
  {
    name: "ts-mcp-meta",
    version: "0.1.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

let clientPool: MCPClientPool;
let specGenerator: SpecGenerator;
let scriptExecutor: ScriptExecutor;

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "get-spec",
        description: "Get TypeScript definitions for all available tools from configured MCP servers",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "run-script",
        description: "Execute a TypeScript script with access to all configured MCP tools",
        inputSchema: {
          type: "object",
          properties: {
            script: {
              type: "string",
              description: "TypeScript code that default exports a function with signature: () => Promise<any>",
            },
          },
          required: ["script"],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  switch (request.params.name) {
    case "get-spec": {
      const result = await tryCatch(specGenerator.generateSpec());
      if (result.error) {
        return {
          content: [{ 
            type: "text", 
            text: `Failed to generate spec: ${result.error.message}\n\nThis error occurred while introspecting MCP servers and generating TypeScript definitions. Check that all configured MCP servers are running and accessible.`
          }],
          isError: true,
        };
      }
      return {
        content: [{ type: "text", text: result.data }],
      };
    }

    case "run-script": {
      const script = String(request.params.arguments?.script);
      if (!script) {
        return {
          content: [{ type: "text", text: "Script parameter is required" }],
          isError: true,
        };
      }

      const result = await tryCatch(scriptExecutor.execute(script));
      if (result.error) {
        return {
          content: [{ 
            type: "text", 
            text: `Script execution failed: ${result.error.message}\n\nThis could be due to:\n- TypeScript compilation errors in your script\n- Runtime errors when calling MCP tools\n- Invalid tool arguments\n\nReview your script syntax and ensure tool calls match the generated spec from get-spec.`
          }],
          isError: true,
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(result.data, null, 2) }],
      };
    }

    default:
      return {
        content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }],
        isError: true,
      };
  }
});

async function main() {
  const config = loadConfig();
  
  clientPool = new MCPClientPool(config);
  await clientPool.initialize();

  specGenerator = new SpecGenerator(clientPool);
  scriptExecutor = new ScriptExecutor(clientPool, specGenerator);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Cleanup on shutdown
  const cleanup = async () => {
    await clientPool.close();
    process.exit(0);
  };
  
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
}

main().catch((error) => {
  console.error("Server error:", error);
  process.exit(1);
});
