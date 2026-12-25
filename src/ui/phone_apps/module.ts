import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { AnamCarService } from './anamcar.ts';
import { CampusHub } from './campus_hub.ts';
import { EverytimeFeed } from './everytime.ts';
import { PhotoModeController } from './photo_mode.ts';
import { RadioWidget } from './radio_widget.ts';
import { PhoneAppsView } from './view.ts';

export interface PhoneAppsRuntime {
  readonly feed: EverytimeFeed;
  readonly photo: PhotoModeController;
  readonly anamcar: AnamCarService;
  readonly radio: RadioWidget;
  readonly campus: CampusHub;
  readonly view: PhoneAppsView | null;
}

declare global {
  interface Window {
    __phoneApps?: PhoneAppsRuntime;
  }
}

/**
 * Independent GameModule `phone_apps` — mounts right after `ui` and layers
 * Everytime live feed, Photo Mode, AnamCar dispatch/repair, Anam FM Radio widget, and the campus hub
 * without modifying shared UI or gameplay files.
 */
export const createModule: ModuleFactory = (s): GameModule => {
  let feed: EverytimeFeed | null = null;
  let photo: PhotoModeController | null = null;
  let anamcar: AnamCarService | null = null;
  let radio: RadioWidget | null = null;
  let campus: CampusHub | null = null;
  let view: PhoneAppsView | null = null;

  return {
    name: 'phone_apps',
    async init() {
      const hasDom = typeof document !== 'undefined';
      const host = hasDom ? (document.getElementById('ui') ?? document.body) : null;
      const canvas = hasDom ? (document.getElementById('view') as HTMLCanvasElement | null) : null;

      feed = new EverytimeFeed(s);
      photo = new PhotoModeController(s, canvas);
      anamcar = new AnamCarService(s);
      radio = new RadioWidget();
      campus = new CampusHub(s);

      feed.start();
      anamcar.start();
      radio.start();

      if (host) {
        view = new PhoneAppsView({ s, host, canvas, feed, photo, anamcar, radio, campus });
      }

      if (typeof window !== 'undefined' && typeof location !== 'undefined' && new URLSearchParams(location.search).get('test') === '1') {
        window.__phoneApps = { feed, photo, anamcar, radio, campus, view };
      }
    },
    tick: {
      resolve({ dt }) {
        feed?.tick(dt);
        anamcar?.tick(dt);
        radio?.tick(dt);
        campus?.tick();
      },
    },
    frame: {
      stream({ frameDt }) {
        photo?.stepStream(frameDt);
      },
      ui({ frameDt }) {
        view?.frame(frameDt);
      },
    },
    reset() {
      // Photo mode gives back the speed of time it found, so it goes first.
      photo?.exit();
      campus?.reset();
      feed?.reset();
      anamcar?.reset();
      radio?.reset();
    },
    dispose() {
      photo?.dispose();
      campus?.dispose();
      view?.dispose();
      feed?.dispose();
      anamcar?.dispose();
      radio?.dispose();
      photo = null;
      view = null;
      feed = null;
      anamcar = null;
      radio = null;
      campus = null;
      if (typeof window !== 'undefined') delete window.__phoneApps;
    },
  };
};
