// Written by assets-src/campus/build.py. Do not edit.
import type { LandmarkSite } from '../landmark.ts';

export const site: LandmarkSite = {
 "id": "main_gate",
 "origin": [
  4.5,
  0.65,
  -0.77
 ],
 "yaw": 0.87249,
 "footprint": [
  -11.373,
  11.373,
  -3.4,
  0
 ],
 "floors": [],
 "anchors": [
  {
   "id": "main_gate.outside",
   "kind": "respawn",
   "position": [
    0,
    0,
    3.0
   ],
   "yaw": 3.142
  },
  {
   "id": "main_gate.inside",
   "kind": "respawn",
   "position": [
    0,
    0,
    -6.4
   ],
   "yaw": 0.0
  },
  {
   "id": "main_gate.mission",
   "kind": "mission",
   "position": [
    2.265,
    0,
    -6.4
   ],
   "yaw": 0.0
  },
  {
   "id": "main_gate.view_axis",
   "kind": "view",
   "position": [
    0,
    0,
    24
   ],
   "yaw": 3.142
  }
 ]
};
