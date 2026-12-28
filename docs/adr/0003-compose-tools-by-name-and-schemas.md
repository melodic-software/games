# Compose tools by name and schema files instead of direct imports

Tools never import another tool directly; they pass versioned JSON files (`--save-to`) or invoke each other by name through `call(name, given)`, while `shellOnly` tools and arguments stay off MCP. This adds schema files and indirection instead of plain function calls, but keeps the shell, MCP, and code entry points identical and lets a broken tool be skipped without stopping the rest.
