import type { AppIcon, City } from '../../core/settings.ts';
import type { AwakeDuration, AwakeState } from './awake.ts';
import type { Microphones, Permission, Permissions } from './permissions.ts';
import type { OutgoingFile } from './terminals/fileDrop.ts';
import type { TerminalMetrics } from './terminals/terminalMetrics.ts';
import type { EarLine } from './voice/dictation.ts';
import type { SpaceShortcut, SpaceShortcutState } from './voice/spaceKeys.ts';
import type { UpdateState } from './updates.ts';
import type { Conditions } from './weather/conditions.ts';

declare global {
  interface Window {
    joy?: {
      port: number;
      token: string;
      pathForDroppedFile?: (file: File) => string;
      isOnStudio?: (terminal: string) => Promise<boolean | undefined>;
      sendToStudio?: (files: OutgoingFile[]) => Promise<string[] | undefined>;
      conditions?: () => Promise<Conditions | undefined>;
      onConditions?: (fn: (conditions: Conditions) => void) => () => void;
      setCity?: (city: City | null) => void;
      searchCities?: (name: string) => Promise<City[] | undefined>;
      comeToFront?: () => void;
      takePicture?: (area: { x: number; y: number; width: number; height: number }) => Promise<Uint8Array<ArrayBuffer> | undefined>;
      terminalMetrics?: () => Promise<TerminalMetrics | undefined>;
      onFullScreen?: (fn: (full: boolean) => void) => () => void;
      onTerminalClose?: (fn: (scope: 'one' | 'all') => void) => () => void;
      permissions?: () => Promise<Permissions | undefined>;
      fixPermission?: (name: Permission) => Promise<Permissions | undefined>;
      setIcon?: (name: AppIcon) => void;
      quit?: () => void;
      findFiles?: (cwd: string, paths: string[]) => Promise<(string | undefined)[]>;
      openFile?: (path: string, line?: number, column?: number) => void;
    };
    joyUpdates?: {
      state: () => Promise<UpdateState | undefined>;
      onState: (fn: (state: UpdateState) => void) => () => void;
      onOpen: (fn: () => void) => () => void;
      update: () => void;
      install: () => void;
    };
    joyAwake?: {
      state: () => Promise<AwakeState>;
      set: (duration: AwakeDuration | null, onlyWhileActive?: boolean) => void;
      onState: (fn: (state: AwakeState) => void) => () => void;
    };
    joyEar?: {
      start: (id: string) => void;
      stop: (id: string) => void;
      record?: () => void;
      on: (fn: (line: EarLine) => void) => () => void;
      microphones?: () => Promise<Microphones | undefined>;
      setMicrophone?: (id: string | null) => void;
      setRecordingsFolder?: (path: string | null) => void;
      chooseRecordingsFolder?: () => Promise<string | undefined>;
      showRecordings?: () => void;
      spaceState?: () => Promise<SpaceShortcutState>;
      onSpaceState?: (fn: (state: SpaceShortcutState) => void) => () => void;
      onSpaceShortcut?: (fn: (gesture: SpaceShortcut) => void) => () => void;
    };
  }
}
