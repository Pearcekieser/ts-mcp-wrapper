import { MCPClientPool } from "./mcp-client-pool.js";
import { BedrockClient } from "./bedrock-client.js";

export class SpecGenerator {
  private cachedSpec: string | null = null;
  private bedrockClient: BedrockClient;

  constructor(private clientPool: MCPClientPool) {
    this.bedrockClient = new BedrockClient();
  }

  async generateSpec(): Promise<string> {
    if (this.cachedSpec) {
      return this.cachedSpec;
    }

    const tools = this.clientPool.getTools();
    const lines: string[] = [];

    lines.push("// Auto-generated TypeScript definitions for MCP tools");
    lines.push("");

    for (const [fullName, { serverName, tool }] of tools.entries()) {
      const toolName = tool.name;
      
      lines.push(`/**`);
      lines.push(` * ${tool.description || toolName}`);
      lines.push(` * @server ${serverName}`);
      lines.push(` * @returns The tool result content (typically a string, but may be JSON that needs parsing)`);
      lines.push(` */`);

      let inputType: string;
      try {
        inputType = this.schemaToTypeScript(tool.inputSchema, `${toolName}Input`);
      } catch (error) {
        // Fallback to Bedrock for complex schemas
        try {
          inputType = await this.bedrockClient.generateTypeScriptFromSchema(
            tool.inputSchema,
            toolName
          );
        } catch {
          inputType = `type ${toolName}Input = any;`;
        }
      }
      
      lines.push(inputType);

      lines.push(
        `export function ${fullName.replace("::", "_")}(args: ${toolName}Input): Promise<any>;`
      );
      lines.push("");
    }

    this.cachedSpec = lines.join("\n");
    return this.cachedSpec;
  }

  private schemaToTypeScript(schema: any, typeName: string): string {
    if (!schema || schema.type !== "object") {
      return `type ${typeName} = any;`;
    }

    const props = schema.properties || {};
    const required = schema.required || [];

    const fields = Object.entries(props).map(([key, value]: [string, any]) => {
      const optional = !required.includes(key) ? "?" : "";
      const type = this.jsonSchemaTypeToTS(value);
      const desc = value.description ? `/** ${value.description} */\n  ` : "";
      return `${desc}${key}${optional}: ${type};`;
    });

    return `type ${typeName} = {\n  ${fields.join("\n  ")}\n};`;
  }

  private jsonSchemaTypeToTS(schema: any): string {
    if (!schema.type) return "any";

    switch (schema.type) {
      case "string":
        return "string";
      case "number":
      case "integer":
        return "number";
      case "boolean":
        return "boolean";
      case "array":
        return `Array<${this.jsonSchemaTypeToTS(schema.items || {})}>`;
      case "object":
        return "Record<string, any>";
      default:
        return "any";
    }
  }
}
