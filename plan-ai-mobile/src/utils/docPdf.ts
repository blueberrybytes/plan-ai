import MarkdownIt from "markdown-it";
import * as Print from "expo-print";
import * as FileSystem from "expo-file-system/legacy";
import { fileSafeName } from "./meetingShare";

// html: false escapes any HTML inside the document. The text comes from the
// AI and from meeting content, and the PDF is drawn by a WebView.
const markdown = new MarkdownIt({ html: false, linkify: true, breaks: false });

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHtml(title: string, content: string): string {
  // Diagrams stay as their source: the PDF is made without the network or
  // the mermaid library.
  const body = markdown.render(content);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<style>
body { font-family: -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif; color: #1a1a1a; font-size: 12pt; line-height: 1.5; margin: 32px; }
h1 { font-size: 20pt; margin: 0 0 16px; }
h2 { font-size: 15pt; margin: 24px 0 8px; }
h3 { font-size: 13pt; margin: 20px 0 6px; }
pre, code { font-family: Menlo, monospace; font-size: 10pt; background: #f2f2f2; }
pre { padding: 10px; border-radius: 6px; white-space: pre-wrap; }
table { border-collapse: collapse; margin: 12px 0; }
th, td { border: 1px solid #ccc; padding: 4px 8px; text-align: left; }
blockquote { border-left: 3px solid #ccc; margin: 12px 0; padding-left: 12px; color: #555; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${body}
</body>
</html>`;
}

/** Writes the document to a PDF in the cache and returns its file URI. */
export async function documentToPdf(title: string, content: string): Promise<string> {
  const { uri } = await Print.printToFileAsync({ html: buildHtml(title, content) });
  // The print file has a random name. The share sheet shows the file name,
  // so give it the document's title.
  const named = `${FileSystem.cacheDirectory}${fileSafeName(title, "document")}.pdf`;
  await FileSystem.deleteAsync(named, { idempotent: true });
  await FileSystem.moveAsync({ from: uri, to: named });
  return named;
}
