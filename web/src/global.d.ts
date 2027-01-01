import type { AppIcon, City } from '../../core/settings.ts';
import type { AwakeDuration } from './awake.ts';
import type { AtLogin, Microphones, PermissionStatus } from './permissions.ts';
import type { OutgoingFile } from './terminals/fileDrop.ts';
import type { Clip } from './stats/clips.ts';
import type { Numbers, Pressure, Sample } from './stats/stats.ts';
import type { EarLine } from './voice/dictation.ts';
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
      onFullScreen?: (fn: (full: boolean) => void) => () => void;
      onTerminalClose?: (fn: (scope: 'one' | 'all') => void) => () => void;
      setIcon?: (name: AppIcon) => void;
      atLogin?: () => Promise<AtLogin | undefined>;
      setAtLogin?: (on: boolean) => Promise<AtLogin | undefined>;
      showLoginItems?: () => void;
      quit?: () => void;
      findFiles?: (cwd: string, paths: string[]) => Promise<(string | undefined)[]>;
      openFile?: (path: string, line?: number, column?: number) => void;
    };
    joyStats?: {
      choose: (choice: { numbers: boolean; graphs: boolean; alert: boolean; clipboard: boolean }) => void;
      onNumbers: (fn: (numbers: Numbers) => void) => () => void;
      show: (picture: Uint8Array) => void;
      ready: (height?: number) => void;
      onSample: (fn: (next: { samples: Sample[]; pressure: Pressure }) => void) => () => void;
      alert: () => Promise<string | undefined>;
      showGraphs: () => void;
      onClips: (fn: (clips: Clip[]) => void) => () => void;
      copyClip: (id: number) => void;
      clearClips: () => void;
    };
    joyUpdates?: {
      state: () => Promise<UpdateState | undefined>;
      onState: (fn: (state: UpdateState) => void) => () => void;
      onOpen: (fn: () => void) => () => void;
      update: () => void;
      install: () => void;
    };
    joyAwake?: {
      state: () => Promise<AwakeDuration | null>;
      set: (duration: AwakeDuration | null, onlyWhileActive?: boolean) => void;
      onState: (fn: (duration: AwakeDuration | null) => void) => () => void;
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
      access?: () => Promise<PermissionStatus | undefined>;
      allow?: () => Promise<PermissionStatus | undefined>;
      talkKey?: () => Promise<boolean | undefined>;
      onTalkKey?: (fn: () => void) => () => void;
    };
  }
}
