#!/usr/bin/env python3
"""Check a plan folder: local links resolve, required sections exist, and named coordinates lie inside the map."""
import json, os, re, sys

unit = sys.argv[1]
world = json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'data', 'world.json')))
x0, z0, x1, z1 = world['bounds']
errors, links, coords = [], 0, 0
# Research documents that are still being written; the plan names the work phase each one gates.
pending = {'004_render_lab.md', '006_ku_insider.md', '007_completed_campus.md'}
for name in sorted(os.listdir(unit)):
    if not name.endswith('.md'):
        continue
    text = open(os.path.join(unit, name)).read()
    for target in re.findall(r'\]\(([^)#:]+\.md)\)', text):
        links += 1
        if target not in pending and not os.path.exists(os.path.join(unit, target)):
            errors.append(f'{name}: broken link {target}')
    for a, b in re.findall(r'\((-?\d{1,4}(?:\.\d+)?), ?(-?\d{1,4}(?:\.\d+)?)\)', text):
        coords += 1
        if not (x0 <= float(a) <= x1 and z0 <= float(b) <= z1):
            errors.append(f'{name}: ({a}, {b}) is outside the map')
main = open(os.path.join(unit, '000_plan.md')).read()
for heading in ('자원 규칙', '구조 결정', '독립 검토 뒤 바꾼 것', '완료 기준', '작업 단계', '검증 명령'):
    if main.count(f'## {heading}\n') != 1:
        errors.append(f'000_plan.md: section "{heading}" appears {main.count(f"## {heading}")} times')
print(f'{links} links and {coords} coordinates checked, {len(errors)} errors')
print('\n'.join(errors))
sys.exit(bool(errors))
