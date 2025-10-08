#!/usr/bin/env node

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { writeFileSync, unlinkSync } from "fs";

const TEST_CONFIG = {
  mcpServers: {
    memory: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-memory"],
    },
  },
};

async function runTest() {
  console.log("🧪 Starting integration test...\n");

  const configPath = "./test-config.json";
  writeFileSync(configPath, JSON.stringify(TEST_CONFIG, null, 2));

  let client: Client | null = null;
  const timeout = setTimeout(() => {
    console.error("❌ Test timeout");
    process.exit(1);
  }, 15000);

  try {
    console.log("1️⃣  Starting meta-MCP server...");
    console.log("GOT HERE")
    client = new Client(
      { name: "test-client", version: "1.0.0" },
      { capabilities: {} }
    );

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["./build/index.js"],
      env: { ...process.env, MCP_CONFIG_PATH: configPath },
    });

    await client.connect(transport);
    console.log("✅ Server started\n");

    console.log("2️⃣  Testing tool listing...");
    const { tools } = await client.listTools();
    const toolNames = tools.map((t) => t.name);
    
    if (!toolNames.includes("get-spec") || !toolNames.includes("run-script")) {
      throw new Error("Required tools not found");
    }
    console.log(`✅ Found tools: ${toolNames.join(", ")}\n`);

    console.log("3️⃣  Cleaning up any existing entities...");
    const memoryClient = new Client(
      { name: "cleanup-client", version: "1.0.0" },
      { capabilities: {} }
    );
    const memoryTransport = new StdioClientTransport({
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-memory"],
    });
    await memoryClient.connect(memoryTransport);
    
    const graphResult: any = await memoryClient.callTool({
      name: "read_graph",
      arguments: {},
    });
    const graphText = graphResult.content[0].text;
    const graph = JSON.parse(graphText);
    const entities = graph?.entities || [];
    
    if (entities.length > 0) {
      await memoryClient.callTool({
        name: "delete_entities",
        arguments: { entityNames: entities.map((e: any) => e.name) },
      });
    }
    console.log(`✅ Deleted ${entities.length} existing entities\n`);
    await memoryClient.close();

    console.log("4️⃣  Testing get-spec...");
    const specResult: any = await client.callTool({
      name: "get-spec",
      arguments: {},
    });
    const spec = specResult.content[0].text;
    
    console.log("   Spec preview:\n" + spec + "...\n");
    
    if (!spec.includes("memory")) {
      throw new Error("Spec doesn't include memory tools");
    }
    console.log("✅ Spec generated\n");

    console.log("5️⃣  Testing run-script with real MCP tool calls...");
    const toolScript = `
export default async function() {
  await memory_create_entities({
    entities: [{ name: "TestEntity1", entityType: "Test", observations: ["Test observation"] }]
  });
  
  const result = await memory_read_graph({});
  return { success: true, graphData: result };
}
`;
    const toolResult: any = await client.callTool({
      name: "run-script",
      arguments: { script: toolScript },
    });
    const toolOutput = JSON.parse(toolResult.content[0].text);
    
    if (!toolOutput.success || !toolOutput.graphData) {
      throw new Error(`Tool script failed: ${JSON.stringify(toolOutput)}`);
    }
    console.log(`✅ Script with tool calls executed successfully\n`);
    console.log(`Tool Output: ${JSON.stringify(toolOutput)}`)

    // Test 6: Use Bedrock to generate and run a script
    console.log("6️⃣  Testing Bedrock script generation...");
    
    const { BedrockRuntimeClient, InvokeModelCommand } = await import("@aws-sdk/client-bedrock-runtime");
    const bedrock = new BedrockRuntimeClient({});
    
    const prompt = `Given these TypeScript tool definitions:

${spec}

Write a TypeScript script that:
1. Creates an entity in the knowledge graph with name "TestEntity", type "Test", and observation "Created by Bedrock"
2. Reads the knowledge graph using memory_read_graph (which returns a JSON string, so parse it)
3. Filters the parsed entities array for the entity named "TestEntity"
4. Returns an object with: { success: true, entityName: "TestEntity", observation: string } where observation is the first observation from the filtered entity

The script must default export an async function with no parameters.
Return ONLY the TypeScript code, no explanation or markdown.`;

    const response = await bedrock.send(
      new InvokeModelCommand({
        modelId: "us.anthropic.claude-3-5-sonnet-20241022-v2:0",
        contentType: "application/json",
        accept: "application/json",
        body: JSON.stringify({
          anthropic_version: "bedrock-2023-05-31",
          max_tokens: 1000,
          messages: [{ role: "user", content: prompt }],
        }),
      })
    );

    const result = JSON.parse(new TextDecoder().decode(response.body));
    let generatedScript = result.content[0].text;
    
    // Clean up markdown if present
    generatedScript = generatedScript.replace(/```typescript\n?/g, "").replace(/```\n?/g, "");
    
    console.log("   Generated script:\n", generatedScript);
    
    const bedrockResult: any = await client.callTool({
      name: "run-script",
      arguments: { script: generatedScript },
    });
    
    const resultText = bedrockResult.content[0].text;
    if (bedrockResult.isError) {
      throw new Error(`Bedrock script failed: ${resultText}`);
    }
    
    const bedrockOutput = JSON.parse(resultText);
    
    if (!bedrockOutput.success || !bedrockOutput.entityName || !bedrockOutput.observation) {
      throw new Error(`Bedrock script output missing required fields: ${JSON.stringify(bedrockOutput)}`);
    }
    
    if (bedrockOutput.observation !== "Created by Bedrock") {
      throw new Error(`Expected observation "Created by Bedrock", got "${bedrockOutput.observation}"`);
    }
    
    console.log(`✅ Bedrock-generated script executed successfully`);
    console.log(`   Output: ${JSON.stringify(bedrockOutput)}\n`);

    console.log("🎉 All tests passed!\n");
    clearTimeout(timeout);
    process.exit(0);
  } catch (error: any) {
    console.error("❌ Test failed:", error.message);
    if (error.stack) {
      console.error("Stack trace:", error.stack);
    }
    clearTimeout(timeout);
    process.exit(1);
  } finally {
    if (client) {
      await client.close();
    }
    unlinkSync(configPath);
  }
}

runTest();
