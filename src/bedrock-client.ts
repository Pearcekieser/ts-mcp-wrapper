import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from "@aws-sdk/client-bedrock-runtime";

export class BedrockClient {
  private client: BedrockRuntimeClient;
  private modelId: string;

  constructor() {
    this.client = new BedrockRuntimeClient({});
    this.modelId = process.env.BEDROCK_MODEL_ID || "us.anthropic.claude-3-5-sonnet-20241022-v2:0";
  }

  async summarizeError(error: any): Promise<string> {
    const prompt = `Summarize this error in a clear, actionable way for a developer:

Error: ${error.message}
Stack: ${error.stack || "N/A"}

Provide a concise explanation and suggest how to fix it.`;

    try {
      const response = await this.client.send(
        new InvokeModelCommand({
          modelId: this.modelId,
          contentType: "application/json",
          accept: "application/json",
          body: JSON.stringify({
            anthropic_version: "bedrock-2023-05-31",
            max_tokens: 500,
            messages: [
              {
                role: "user",
                content: prompt,
              },
            ],
          }),
        })
      );

      const result = JSON.parse(new TextDecoder().decode(response.body));
      return result.content[0].text;
    } catch (bedrockError) {
      return error.message;
    }
  }

  async generateTypeScriptFromSchema(schema: any, toolName: string): Promise<string> {
    const prompt = `Convert this JSON Schema to a TypeScript type definition:

Tool: ${toolName}
Schema: ${JSON.stringify(schema, null, 2)}

Return only the TypeScript type definition, no explanation.`;

    try {
      const response = await this.client.send(
        new InvokeModelCommand({
          modelId: this.modelId,
          contentType: "application/json",
          accept: "application/json",
          body: JSON.stringify({
            anthropic_version: "bedrock-2023-05-31",
            max_tokens: 1000,
            messages: [
              {
                role: "user",
                content: prompt,
              },
            ],
          }),
        })
      );

      const result = JSON.parse(new TextDecoder().decode(response.body));
      return result.content[0].text;
    } catch (error) {
      throw new Error(`Failed to generate TypeScript from schema: ${error}`);
    }
  }
}
