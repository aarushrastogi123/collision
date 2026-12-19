import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { snapshot } from "./web.js";
export async function connect(root: string, version: string) {
  const server = new McpServer({ name: "collision-local", version });
  const descriptions = {
    today:
      "Inspect Git status, project resources, environment gaps and task names",
    tasks: "List suggested project commands without running them",
    changes: "List changed filenames without reading file contents",
    env: "Check required template keys without returning their values",
    audit:
      "Review project checks and potential conflicts without making app requests",
  };
  for (const [command, description] of Object.entries(descriptions)) {
    server.registerTool(
      "collision_" + command,
      {
        description,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: false,
        },
      },
      async () => {
        try {
          const result = await snapshot(command, root);
          delete result.listeners;
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result) }],
          };
        } catch {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Local inspection failed. Check the CLI working directory.",
              },
            ],
          };
        }
      },
    );
  }
  await server.connect(new StdioServerTransport());
}
