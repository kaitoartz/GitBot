declare module "uisfx" {
  export type CueName = string;
  export type PackName = string;
  export interface UISFXOptions {
    pack?: PackName;
    volume?: number;
    preferences?: { key?: string };
  }
  export interface UISFXPlayHandle {
    stop?: () => void;
  }
  export interface UISFXPlayer {
    unlock: () => Promise<void> | void;
    play: (cue: CueName) => UISFXPlayHandle | void;
    setPack: (pack: PackName) => void;
  }
  export function createUISFX(options?: UISFXOptions): UISFXPlayer;
}
