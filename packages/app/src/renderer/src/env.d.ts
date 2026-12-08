import type { Api } from '../../preload/index';

declare global {
  interface Window {
    orchestrator: Api;
  }
}
