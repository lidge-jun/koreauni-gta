/** Written by assets-src/landmarks/anam_front_district/build.ts. Do not edit. */
import type { RoomSite } from '../site.ts';

export const site: RoomSite = {
 "id": "chamsari_karaoke",
 "label": "닥터브이 코인노래연습장",
 "buildingIds": ["91977db1-d0d5-4297-a739-a05989ac1c1a"],
 "buildingId": "91977db1-d0d5-4297-a739-a05989ac1c1a",
 "origin": [-400.2, 0, 488],
 "yaw": 1.5708,
 "centre": [9, 5.3112, 4.8],
 "footprint": [0, 18, 0, 9.6],
 "floors": [{
   "id": "step",
   "y": 5.2761,
   "surface": "indoor",
   "ring": [[0.95, -0.02],
    [2.85, -0.02],
    [2.85, 0.46],
    [0.95, 0.46]],
   "ceilingY": 7.9312
  },
  {
   "id": "lounge",
   "y": 5.3112,
   "surface": "indoor",
   "ring": [[0.22, 0.46],
    [2.85, 0.46],
    [2.85, 2.95],
    [6.95, 2.95],
    [6.95, 9.38],
    [0.22, 9.38]],
   "ceilingY": 7.9312
  }],
 "anchors": [{
   "id": "chamsari_karaoke.door",
   "kind": "door",
   "position": [1.54, 5.2396, -0.9],
   "yaw": 3.141592653589793
  },
  {
   "id": "chamsari_karaoke.counter",
   "kind": "mission",
   "position": [1.5, 5.3112, 2.5],
   "yaw": -1.5707963267948966
  },
  {
   "id": "chamsari_karaoke.booth",
   "kind": "view",
   "position": [2.3, 5.3112, 6.6],
   "yaw": 3.141592653589793
  }],
 "lamps": [{
   "at": [1.7, 7.6112, 2.4],
   "colour": 16754888,
   "power": 7,
   "reach": 5
  },
  {
   "at": [3.6, 7.6112, 5.2],
   "colour": 12626175,
   "power": 10,
   "reach": 7
  }],
 "walk": {
  "door": [1.54, 0.7],
  "stops": [[1.7, 2.2],
   [1.7, 5.4],
   [2.35, 6.7],
   [2.5, 7.9]],
  "far": [6.2, 6]
 }
};
