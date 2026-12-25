# All walks in four processes; the full list goes to out/stairs.txt.
mkdir -p out; for k in 1 2 3 4; do node tests/city/stairs.mjs $k/4 > out/stairs$k.txt 2>&1 & done; wait; cat out/stairs?.txt > out/stairs.txt; rm out/stairs?.txt; grep '^{"streets' out/stairs.txt; grep -v '^{"streets' out/stairs.txt | cut -c1-230
