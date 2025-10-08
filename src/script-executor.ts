import { transformSync } from "esbuild";
import vm from "vm";
import { MCPClientPool } from "./mcp-client-pool.js";
import { SpecGenerator } from "./spec-generator.js";
import { BedrockClient } from "./bedrock-client.js";

export class ScriptExecutor {
  private bedrockClient: BedrockClient;

  constructor(
    private clientPool: MCPClientPool,
    private specGenerator: SpecGenerator
  ) {
    this.bedrockClient = new BedrockClient();
  }

  async execute(script: string): Promise<any> {
    try {
      // Compile TypeScript to JavaScript (CommonJS for easier module handling)
      const compiled = transformSync(script, {
        loader: "ts",
        format: "cjs",
        target: "es2020",
      });

      // Create tool proxies
      const tools = this.clientPool.getTools();
      const toolProxies: Record<string, any> = {};

      for (const [fullName, { serverName, tool }] of tools.entries()) {
        const proxyName = fullName.replace("::", "_");
        toolProxies[proxyName] = async (args: any) => {
          const result = await this.clientPool.callTool(serverName, tool.name, args);
          return this.unwrapMCPResult(result);
        };
      }

      // Execute the script
      const result = await this.evaluateModule(compiled.code, toolProxies);
      return result;
    } catch (error: any) {
      try {
        const summary = await this.bedrockClient.summarizeError(error);
        throw new Error(`${error.message}\n\nSuggestion: ${summary}`);
      } catch {
        throw error;
      }
    }
  }

  private unwrapMCPResult(result: any): any {
    if (!result || !result.content || !Array.isArray(result.content)) {
      return result;
    }
    
    // If single text content, return just the text
    if (result.content.length === 1 && result.content[0].type === "text") {
      return result.content[0].text;
    }
    
    // Otherwise return the full content array
    return result.content;
  }

  private async evaluateModule(code: string, toolProxies: Record<string, any>): Promise<any> {
    const moduleExports: any = {};
    const sandbox = { 
      Promise, 
      console,
      exports: moduleExports,
      module: { exports: moduleExports },
      ...toolProxies 
    };
    const context = vm.createContext(sandbox);
    
    // Execute the compiled code
    const script = new vm.Script(code);
    script.runInContext(context);
    
    // Get the exported function
    const exported = context.module.exports.default || context.exports.default;
    if (typeof exported !== 'function') {
      throw new Error("Script must default export a function");
    }
    
    // Execute the default export
    const result = await exported();
    return result;
  }
}
