import { execFile } from 'node:child_process';
import { extname } from 'node:path';

export type PreviewDocumentKind = 'markdown' | 'document';

export const MAX_MARKDOWN_BYTES = 2 * 1024 ** 2;
export const MAX_DOCX_BYTES = 8 * 1024 ** 2;
const MAX_DOCUMENT_HTML_BYTES = 8 * 1024 ** 2;
const CONVERSION_TIMEOUT_MS = 5000;
const DOCUMENT_SANDBOX = [
  '(version 1)',
  '(allow default)',
  '(deny network*)',
  '(deny file-write*)',
  '(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))',
].join(' ');

export function identifyPreviewDocument(path: string, head: Buffer): { kind: PreviewDocumentKind; mime: string } | undefined {
  const extension = extname(path).toLowerCase();
  if ((extension === '.md' || extension === '.markdown') && !head.includes(0)) {
    return { kind: 'markdown', mime: 'text/markdown; charset=utf-8' };
  }
  if (extension === '.docx' && head.length >= 4 && head.readUInt32BE(0) === 0x504b0304) {
    return { kind: 'document', mime: 'text/html; charset=utf-8' };
  }
  return undefined;
}

export function renderWordPreview(contents: Buffer, signal?: AbortSignal): Promise<Buffer> {
  return new Promise<Buffer>(function convert(resolve, reject) {
    if (contents.length > MAX_DOCX_BYTES) {
      reject(new Error('This Word document could not be previewed.'));
      return;
    }
    const child = execFile('/usr/bin/sandbox-exec', [
      '-p', DOCUMENT_SANDBOX,
      '/usr/bin/textutil', '-convert', 'html', '-format', 'docx',
      '-stdin', '-stdout', '-strip', '-noload', '-nostore',
    ], {
      encoding: 'buffer', maxBuffer: MAX_DOCUMENT_HTML_BYTES, timeout: CONVERSION_TIMEOUT_MS, signal, killSignal: 'SIGKILL',
    }, function converted(error, output): void {
      if (error || !output.length) reject(new Error('This Word document could not be previewed.'));
      else resolve(output);
    });
    child.stdin?.once('error', function failed(): void { child.kill('SIGKILL'); });
    child.stdin?.end(contents);
  });
}
