import type { ChatMessage, Thread } from '../types';

const DEPTH_LABELS: Record<string, string> = {
  fast: 'Fast',
  balanced: 'Balanced',
  deep: 'Deep',
  exhaustive: 'Max',
};

function formatTimestamp(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateSlug(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return 'export';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildExportFilename(thread: Thread): string {
  const slug = (thread.title || 'axiodeep-conversation')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

  const safeSlug = slug || 'axiodeep-conversation';
  const datePart = formatDateSlug(thread.updatedAt || Date.now());
  return `${safeSlug}-${datePart}.md`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMessageSection(message: ChatMessage): string {
  const parts: string[] = [];
  const speaker = message.role === 'user' ? 'User' : 'AxioDeep AI';
  parts.push(`## ${speaker}`);

  const metaItems: string[] = [];
  const timeStr = formatTimestamp(message.createdAt);
  if (timeStr) metaItems.push(timeStr);

  if (message.role === 'assistant') {
    if (message.reasoningDepth) {
      metaItems.push(`${DEPTH_LABELS[message.reasoningDepth]} mode`);
    }
    if (message.usage?.durationMs) {
      metaItems.push(`${(message.usage.durationMs / 1000).toFixed(1)}s`);
    }
    if (message.usage?.outputTokens && message.usage.outputTokens > 0) {
      metaItems.push(`${message.usage.outputTokens.toLocaleString()} tokens`);
    }
  }

  if (metaItems.length > 0) {
    parts.push(`*${metaItems.join(' · ')}*`);
  }

  if (message.attachments && message.attachments.length > 0) {
    const attachmentLines = message.attachments.map(
      (att) => `- \`${att.name}\` (${att.mimeType || 'file'}, ${formatFileSize(att.size)})`
    );
    parts.push(`**Attachments:**\n${attachmentLines.join('\n')}`);
  }

  if (message.role === 'assistant' && message.tools && message.tools.length > 0) {
    const toolBlocks = message.tools.map((tool) => {
      const argsJson = JSON.stringify(tool.args ?? {}, null, 2);
      const resultJson = tool.result ? JSON.stringify(tool.result, null, 2) : null;
      return [
        `- **\`${tool.name}\`** (${tool.status})`,
        `  - Args: \`${argsJson.replace(/\s+/g, ' ')}\``,
        resultJson ? `  - Result:\n\`\`\`json\n${resultJson}\n\`\`\`` : '',
      ]
        .filter(Boolean)
        .join('\n');
    });
    parts.push(
      `<details>\n<summary>Verified Tool Executions (${message.tools.length})</summary>\n\n${toolBlocks.join('\n\n')}\n\n</details>`
    );
  }

  if (message.role === 'assistant' && message.thoughts && message.thoughts.trim()) {
    parts.push(
      `<details>\n<summary>Reasoning Trace</summary>\n\n${message.thoughts.trim()}\n\n</details>`
    );
  }

  if (message.error) {
    parts.push(`> **Error:** ${message.error}`);
  } else if (message.content.trim()) {
    parts.push(message.content.trim());
  }

  if (message.role === 'assistant' && message.images && message.images.length > 0) {
    const imgLines = message.images.map(
      (img, idx) =>
        `- Image ${idx + 1}${img.aspectRatio ? ` (${img.aspectRatio})` : ''}: ${img.prompt || 'Generated visual'}`
    );
    parts.push(`**Generated Images:**\n${imgLines.join('\n')}`);
  }

  if (message.role === 'assistant' && message.sources && message.sources.length > 0) {
    const sourceLines = message.sources.map((src, idx) => {
      const label = src.title && src.title !== src.uri ? src.title : src.uri;
      return `${idx + 1}. [${label}](${src.uri})`;
    });
    parts.push(`### Sources\n${sourceLines.join('\n')}`);
  }

  return parts.join('\n\n');
}

export function exportThreadToMarkdown(thread: Thread): string {
  const title = thread.title?.trim() || 'AxioDeep AI Conversation';
  const exportedAt = formatTimestamp(Date.now());
  const createdAt = formatTimestamp(thread.createdAt);

  const header = [
    `# ${title}`,
    `- **Created:** ${createdAt}`,
    `- **Exported:** ${exportedAt}`,
    `- **Messages:** ${thread.messages.length}`,
  ].join('\n');

  const body = thread.messages.map(formatMessageSection).join('\n\n---\n\n');

  return `${header}\n\n---\n\n${body}\n\n---\n\n*Exported from AxioDeep AI*\n`;
}

export function downloadThreadAsMarkdown(thread: Thread): void {
  const markdown = exportThreadToMarkdown(thread);
  const filename = buildExportFilename(thread);
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
