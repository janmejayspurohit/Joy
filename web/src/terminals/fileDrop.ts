export type OutgoingFile = { path: string } | { name: string; bytes: Uint8Array<ArrayBuffer> };

// A screenshot that was only copied has no path yet, so its bytes go instead.
export function outgoingFiles(files: readonly File[], pathOf: (file: File) => string): Promise<OutgoingFile[]> {
  return Promise.all(files.map(async (file) => {
    const path = pathOf(file);
    return path ? { path } : { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  }));
}

export function droppedFilePastes(paths: readonly string[]): string[] {
  return paths
    .filter((path) => path.startsWith('/') && !/[\x00-\x1f\x7f-\x9f]/.test(path))
    .map((path, index) => {
      const escaped = /^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
      // A separate paste lets the CLI recognize each image while preserving argument spacing in a shell.
      return index === 0 ? escaped : ` ${escaped}`;
    });
}
