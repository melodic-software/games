export type Preview = "picture" | "text" | "video" | "none";

const textTypes = /^text\/|[/+](?:json|xml|yaml|javascript)$/;
const textEndings = /\.(?:md|txt|csv|tsv|log|json|jsonl|xml|yaml|yml|toml|ts|js|css|html)$/i;

export function previewOf({ name, type }: Pick<File, "name" | "type">): Preview {
  if (type.startsWith("image/")) {
    return "picture";
  }
  if (/^(?:video|audio)\//.test(type)) {
    return "video";
  }
  return textTypes.test(type) || textEndings.test(name) ? "text" : "none";
}
