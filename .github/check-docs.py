"""Check Markdown headings, fences and relative links in tracked documentation."""
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit

failed = False
for filename in subprocess.check_output(["git", "ls-files", "*.md"], text=True).splitlines():
    path = Path(filename)
    if "testdata" in path.parts:
        continue
    fence = None
    for number, line in enumerate(path.read_text().splitlines(), 1):
        marker = re.match(r"^ {0,3}(`{3,}|~{3,})", line)
        if marker:
            if fence is None:
                fence = marker[1]
            elif marker[1].startswith(fence):
                fence = None
            continue
        if fence:
            continue
        if re.match(r"^#{1,6} +$", line):
            print(f"{path}:{number}: empty heading")
            failed = True
        for link in re.findall(r"\]\(([^()\s]+)\)", re.sub(r"`[^`]*`", "", line)):
            url = urlsplit(link)
            if url.scheme or url.netloc or not url.path or url.path.startswith("/"):
                continue
            if not (path.parent / unquote(url.path)).exists():
                print(f"{path}:{number}: missing target {link}")
                failed = True
    if fence:
        print(f"{path}: unclosed code fence")
        failed = True
sys.exit(int(failed))
