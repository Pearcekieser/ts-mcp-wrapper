import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Tool } from "@modelcontextprotocol/sdk/types.js";
import { Config, MCPServerConfig } from "./config.js";

export class MCPClientPool {
  private clients: Map<string, Client> = new Map();
  private tools: Map<string, { serverName: string; tool: Tool }> = new Map();

  constructor(private config: Config) {}

  async initialize() {
    const errors: string[] = [];
    
    for (const [serverName, serverConfig] of Object.entries(this.config.mcpServers)) {
      try {
        const typedConfig = serverConfig as MCPServerConfig;
        
        const client = new Client(
          { name: `meta-client-${serverName}`, version: "1.0.0" },
          { capabilities: {} }
        );

        const transport = new StdioClientTransport({
          command: typedConfig.command,
          args: typedConfig.args,
          env: typedConfig.env,
        });

        await client.connect(transport);
        this.clients.set(serverName, client);

        const { tools } = await client.listTools();
        for (const tool of tools) {
          const fullName = `${serverName}::${tool.name}`;
          if (this.tools.has(fullName)) {
            const existing = this.tools.get(fullName)!;
            throw new Error(
              `Tool name collision: '${tool.name}' exists in both '${existing.serverName}' and '${serverName}'. ` +
              `Tools are namespaced as '${fullName}' - ensure server names are unique.`
            );
          }
          this.tools.set(fullName, { serverName, tool });
        }
      } catch (error: any) {
        errors.push(`Failed to initialize ${serverName}: ${error.message}`);
        console.error(`Warning: ${errors[errors.length - 1]}`);
      }
    }
    
    if (this.clients.size === 0) {
      throw new Error(`No MCP servers initialized. Errors: ${errors.join(", ")}`);
    }
  }

  getTools(): Map<string, { serverName: string; tool: Tool }> {
    return this.tools;
  }

  async callTool(serverName: string, toolName: string, args: any): Promise<any> {
    const client = this.clients.get(serverName);
    if (!client) {
      throw new Error(`MCP server '${serverName}' not found`);
    }

    const result = await client.callTool({ name: toolName, arguments: args });
    return result;
  }

  async close() {
    for (const client of this.clients.values()) {
      await client.close();
    }
  }
}
