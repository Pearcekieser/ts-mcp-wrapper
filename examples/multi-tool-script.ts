// Example script that uses multiple MCP tools
export default async function() {
  // Store something in memory
  await memory_store({ key: "test", value: "Hello from meta-MCP!" });
  
  // Retrieve it
  const stored = await memory_retrieve({ key: "test" });
  
  // List files
  const files = await filesystem_list_directory({ path: "/tmp" });
  
  return {
    storedValue: stored,
    files: files,
    timestamp: new Date().toISOString(),
  };
}
