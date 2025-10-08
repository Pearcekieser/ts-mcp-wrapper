// Example script that uses filesystem MCP to list files
export default async function() {
  const result = await filesystem_list_directory({ path: "/tmp" });
  return {
    message: "Listed files successfully",
    result: result,
  };
}
