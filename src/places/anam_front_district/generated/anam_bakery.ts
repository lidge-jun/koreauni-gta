/** Written by assets-src/landmarks/anam_front_district/build.ts. Do not edit. */
import type { RoomSite } from '../site.ts';

export const site: RoomSite = {
 "id": "anam_bakery",
 "label": "안암책빵 (베이커리·북카페)",
 "buildingIds": ["vw20405-20313"],
 "buildingId": "vw20405-20313",
 "origin": [34.3, 0, 31.8],
 "yaw": 0.8808,
 "centre": [4.305, 2.0274, 4.425],
 "footprint": [0, 8.61, 0, 8.85],
 "floors": [{
   "id": "step",
   "y": 1.9612,
   "surface": "indoor",
   "ring": [[3.45, -0.4],
    [5.1, -0.4],
    [5.1, -0.02],
    [3.45, -0.02]],
   "ceilingY": 4.9774
  },
  {
   "id": "shop",
   "y": 2.0274,
   "surface": "indoor",
   "ring": [[0.2, -0.02],
    [8.41, -0.02],
    [8.41, 8.62],
    [0.2, 8.62]],
   "ceilingY": 4.9774
  }],
 "anchors": [{
   "id": "anam_bakery.door",
   "kind": "door",
   "position": [4.28, 1.7601, -1],
   "yaw": 3.141592653589793
  },
  {
   "id": "anam_bakery.counter",
   "kind": "mission",
   "position": [2.9, 2.0274, 5.4],
   "yaw": 3.141592653589793
  },
  {
   "id": "anam_bakery.window",
   "kind": "view",
   "position": [6.4, 2.0274, 1.4],
   "yaw": 0
  }],
 "lamps": [{
   "at": [4.3, 4.6274, 3.4],
   "colour": 16766882,
   "power": 14,
   "reach": 8
  },
  {
   "at": [6.6, 4.4274, 6],
   "colour": 16766882,
   "power": 8,
   "reach": 6
  }],
 "walk": {
  "door": [4.28, 0.4],
  "stops": [[4.3, 1.6],
   [4.3, 4.6],
   [5.15, 5.2]],
  "far": [5.1, 6.9]
 }
};
