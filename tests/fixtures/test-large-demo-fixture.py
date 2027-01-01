"""Create sparse size-stress fixtures from a complete, user/approved DEM.
No new match events are generated: padding goes after the last section's
terminator and the directory/section length are updated consistently.
"""
import argparse
import os
import struct
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--size-mib", type=int, default=1024)
args = parser.parse_args()
size = args.size_mib * 1024 * 1024
if not 1 <= args.size_mib <= 1024:
    parser.error("Choose 1–1024 MiB")
b = args.source.read_bytes()
assert b[:6] == b"HLDEMO" and 544 <= len(b) < size
directory = struct.unpack_from("<i", b, 540)[0]
assert 544 <= directory <= len(b)-4
count = struct.unpack_from("<i", b, directory)[0]
assert 1 <= count <= 1024
entries = bytearray(b[directory:])
assert len(entries) >= 4 + 92 * count
last = max(range(count), key=lambda i: sum(struct.unpack_from("<ii", entries, 4 + 92*i + 84)))
offset, length = struct.unpack_from("<ii", entries, 4 + 92*last + 84)
assert offset + length == directory
# Source fixtures must end with the actual 9-byte end-of-section record.
assert b[directory-9] == 5, "Last section has no terminal record at its end"
padding = size - len(b)
prefix = bytearray(b[:directory])
struct.pack_into("<i", prefix, 540, directory + padding)
struct.pack_into("<i", entries, 4 + 92*last + 88, length + padding)
with args.output.open("xb") as f:
    f.write(prefix)
    f.seek(padding, os.SEEK_CUR)
    f.write(entries)
assert args.output.stat().st_size == size
print(f"Created {args.output.name}: {size} bytes, unchanged match records")
