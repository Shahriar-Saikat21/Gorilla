import type { GorillaApi } from "../shared/ipc";

declare global {
  interface Window {
    gorilla: GorillaApi;
  }
}

export {};
