"""Test helper for a lane copy on linux: drop modules that do not exist yet. Usage: without.py city ..."""
import re, sys
p = 'src/app/modules.ts'; s = open(p).read()
for name in sys.argv[1:]:
    s = re.sub(rf"import \{{ createModule as {name} \}}.*\n", '', s)
    s = re.sub(rf"\b{name}, |, {name}\b", '', s)
open(p, 'w').write(s); print(s[-160:])
