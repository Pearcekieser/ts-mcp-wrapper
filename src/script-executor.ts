import { transformSync } from "esbuild";
import vm from "vm";
import ts from "typescript";
import { MCPClientPool } from "./mcp-client-pool.js";
import { SpecGenerator } from "./spec-generator.js";
import { BedrockClient } from "./bedrock-client.js";
import { tryCatch } from "./try-catch.js";

export class ScriptExecutor {
  private bedrockClient: BedrockClient;

  constructor(
    private clientPool: MCPClientPool,
    private specGenerator: SpecGenerator
  ) {
    this.bedrockClient = new BedrockClient();
  }

  async execute(script: string): Promise<any> {
    // Validate TypeScript syntax
    const validation = ts.transpileModule(script, {
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
      reportDiagnostics: true,
    });
    
    if (validation.diagnostics && validation.diagnostics.length > 0) {
      const errors = validation.diagnostics.map(d => 
        `Line ${d.file?.getLineAndCharacterOfPosition(d.start!).line}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`
      ).join('\n');
      throw new Error(`TypeScript validation failed:\n${errors}`);
    }

    // Compile TypeScript to JavaScript (CommonJS for easier module handling)
    let compiled;
    try {
      compiled = transformSync(script, {
        loader: "ts",
        format: "cjs",
        target: "es2020",
      });
    } catch (error: any) {
      throw new Error(`TypeScript compilation failed: ${error.message}`);
    }

    // Create tool proxies
    const tools = this.clientPool.getTools();
    const toolProxies: Record<string, any> = {};

    for (const [fullName, { serverName, tool }] of tools.entries()) {
      const proxyName = fullName.replace("::", "_");
      toolProxies[proxyName] = async (args: any) => {
        const result = await tryCatch(
          this.clientPool.callTool(serverName, tool.name, args)
        );
        if (result.error) {
          throw new Error(`Tool '${proxyName}' failed: ${result.error.message}`);
        }
        return this.unwrapMCPResult(result.data);
      };
    }

    // Execute the script
    const result = await tryCatch(this.evaluateModule(compiled.code, toolProxies));
    if (result.error) {
      const summaryResult = await tryCatch(this.bedrockClient.summarizeError(result.error));
      const suggestion = summaryResult.error ? result.error.message : summaryResult.data;
      throw new Error(`${result.error.message}\n\nSuggestion: ${suggestion}`);
    }
    
    return result.data;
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
