import { z } from "zod";
import { readFileSync } from "fs";

const MCPServerConfigSchema = z.object({
  command: z.string(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
});

const ConfigSchema = z.object({
  mcpServers: z.record(z.string(), MCPServerConfigSchema),
});

export type MCPServerConfig = z.infer<typeof MCPServerConfigSchema>;
export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(): Config {
  const configPath = process.env.MCP_CONFIG_PATH || "./mcp-config.json";
  
  try {
    const configData = readFileSync(configPath, "utf-8");
    const config = JSON.parse(configData);
    return ConfigSchema.parse(config);
  } catch (error: any) {
    if (error.code === "ENOENT") {
      throw new Error(`Config file not found: ${configPath}`);
    }
    if (error instanceof SyntaxError) {
      throw new Error(`Invalid JSON in config file ${configPath}: ${error.message}`);
    }
    throw new Error(`Failed to load config from ${configPath}: ${error.message || error}`);
  }
}
