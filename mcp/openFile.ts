// Open a file in its default app. The path is passed as one argument, never through a shell.
import { execFile } from 'node:child_process';

export function openCommand(platform: NodeJS.Platform, path: string): [string, string[]] {
  if (platform === 'darwin') return ['open', [path]];
  if (platform === 'win32') return ['explorer.exe', [path]];
  return ['xdg-open', [path]];
}

export function openFile(path: string): Promise<void> {
  const [cmd, args] = openCommand(process.platform, path);
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 10000 }, (err) => {
      // explorer.exe returns 1 even when it opened the file.
      if (err && process.platform !== 'win32') reject(err); else resolve();
    });
  });
}
