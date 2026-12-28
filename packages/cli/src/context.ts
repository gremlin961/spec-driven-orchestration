import type { CommandRunner, ForgeAdapter } from "@gremlin961/sdo-forge";

export interface ResolvedForgeAdapter {
  adapter: ForgeAdapter;
  offlineReason?: string;
}

export type AdapterFactory = (options: {
  cwd: string;
  offline: boolean;
  runner: CommandRunner;
}) => Promise<ResolvedForgeAdapter>;

export interface CommandContext {
  cwd: string;
  now: Date;
  runner: CommandRunner;
  stdout: (chunk: string) => void;
  stderr: (chunk: string) => void;
  adapterFactory: AdapterFactory;
}
