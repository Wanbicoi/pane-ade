import { type Host, isAbsentError } from "@pane-ade/sdk";
import { dirname } from "pathe";

export interface FileInfo {
  isFile: boolean;
  size: number;
}

export interface AgentFiles {
  readonly home: string;
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  stat(path: string): Promise<FileInfo | undefined>;
  readBytes(path: string): Promise<Uint8Array>;
  /** The names in a folder; a folder that is not there is an error with its Node code. */
  list(path: string): Promise<string[]>;
}

// @unit acp.host-files Read and write the files of a host
// An agent is shown the files of the host it runs on and never another machine's, this
// machine's own host included.
export function hostFiles(host: Host): AgentFiles {
  return {
    home: host.home,
    async readText(path) {
      return new TextDecoder().decode(await host.fs.readFile(path));
    },
    async writeText(path, content) {
      await host.fs.mkdir(dirname(path), { recursive: true });
      await host.fs.writeFile(path, content);
    },
    async stat(path) {
      try {
        const info = await host.fs.stat(path);
        return { isFile: info.isFile, size: info.size };
      } catch (error) {
        if (isAbsentError(error)) return undefined;
        throw error;
      }
    },
    readBytes: (path) => host.fs.readFile(path),
    async list(path) {
      return (await host.fs.readdir(path)).map((entry) => entry.name);
    },
  };
}
